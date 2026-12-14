import { randomUUID } from "node:crypto";
import path from "node:path";
import { managedBrowsers, type ManagedPage } from "./managedBrowser";
import { connectTab } from "./tabTransport";
import { session, WebContentsView, type BrowserWindow, type Session } from "electron";
import type { BrowserCommand, BrowserState } from "../../shared/browser";
import { allowedBrowserUrl, browserAddress } from "./browserPolicy";

let guestSession: Session | undefined;
function browserSession(): Session {
  if (guestSession) return guestSession;
  const guest = session.fromPartition("persist:navoke-browser");
  guest.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  guest.setPermissionCheckHandler(() => false);
  guest.webRequest.onBeforeRequest(({ url, resourceType }, respond) => {
    respond({ cancel: !allowedBrowserUrl(url, resourceType === "webSocket") &&
      !url.startsWith("blob:") && !url.startsWith("data:") && url !== "about:blank" });
  });
  // Leave the save path unset so Electron prompts for each file.
  guest.on("will-download", (_event, item) => {
    item.setSaveDialogOptions({ title: "Save browser download" });
  });
  guestSession = guest;
  return guest;
}

interface Tab {
  view: WebContentsView;
  message: string;
  address: string;
  owner?: string;
}

export function installIntegratedBrowser(window: BrowserWindow): void {
  const host = window.webContents;
  const tabs = new Map<number, Tab>();
  let active = 0;
  let clearing = false;
  let bounds: Electron.Rectangle | null = null;
  let attached: WebContentsView | undefined;

  function layout(): void {
    const next = bounds ? tabs.get(active)?.view : undefined;
    if (attached !== next) {
      if (attached && !window.isDestroyed()) window.contentView.removeChildView(attached);
      if (next) window.contentView.addChildView(next);
      attached = next;
    }
    if (next && bounds) next.setBounds(bounds);
  }

  function publish(): void {
    if (host.isDestroyed()) return;
    const tab = tabs.get(active);
    const page = tab?.view.webContents;
    const state: BrowserState = {
      tabs: Array.from(tabs, ([id, entry]) => ({
        id, owner: entry.owner, title: entry.view.webContents.getTitle() || entry.address || "New tab"
      })),
      active, url: (page?.getURL() === "about:blank" ? "" : page?.getURL()) || tab?.address || "",
      back: page?.navigationHistory.canGoBack() ?? false,
      forward: page?.navigationHistory.canGoForward() ?? false,
      loading: page?.isLoading() ?? false,
      message: tab?.message ?? "", clearing
    };
    host.send("browser:state", state);
  }

  function close(id: number): void {
    const tab = tabs.get(id);
    if (!tab) return;
    tabs.delete(id);
    if (active === id) active = [...tabs.keys()].at(-1) ?? 0;
    layout();
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false });
  }

  function create(): Tab {
    const view = new WebContentsView({ webPreferences: {
      session: browserSession(), nodeIntegration: false, contextIsolation: true,
      sandbox: true, webSecurity: true, disableDialogs: true, navigateOnDragDrop: false
    } });
    const page = view.webContents;
    const tab = { view, address: "", message: "" };
    active = page.id;
    tabs.set(active, tab);
    const warn = (message: string) => {
      tab.message = message;
      publish();
    };
    page.setWindowOpenHandler(() => {
      warn("Pop-up blocked. This preview supports sign-in within the current tab.");
      return { action: "deny" };
    });
    const guard = (event: Electron.Event & { url: string }) => {
      if (!allowedBrowserUrl(event.url)) {
        event.preventDefault();
        warn("Blocked navigation outside public HTTPS sites.");
      }
    };
    page.on("will-navigate", guard);
    page.on("will-redirect", event => { if (event.isMainFrame) guard(event); });
    page.on("did-start-navigation", event => {
      if (event.isMainFrame) tab.message = "";
    });
    page.on("did-fail-load", (_event, code, description, _url, main) => {
      if (main && code !== -3) warn("Could not load page. " + description);
    });
    page.on("render-process-gone", () => warn("This tab stopped responding. Reload to retry."));
    page.on("did-start-loading", publish);
    page.on("did-stop-loading", publish);
    page.on("did-navigate", publish);
    page.on("did-navigate-in-page", publish);
    page.on("page-title-updated", publish);
    page.on("will-prevent-unload", event => event.preventDefault());
    layout();
    return tab;
  }

  managedBrowsers.integrated = async options => {
    options.signal?.throwIfAborted();
    if (clearing || !allowedBrowserUrl(options.url)) throw new Error("Integrated tabs require an available session and an HTTPS URL.");
    const tab = create();
    const contents = tab.view.webContents;
    const id = contents.id;
    tab.owner = options.runId ? "Run " + options.runId.slice(0, 8) : "Lab";
    tab.address = options.url;
    contents.setBackgroundThrottling(false);
    function show() {
      if (!tabs.has(id)) return;
      active = id;
      layout();
      publish();
      host.send("browser:show");
      if (window.isMinimized()) window.restore();
      window.show();
    }
    show();
    let connection: Awaited<ReturnType<typeof connectTab>> | undefined;
    let closed = false;
    let interactive = false;
    const release = async () => {
      if (closed) return;
      closed = true;
      options.signal?.removeEventListener("abort", cancel);
      close(id);
      publish();
      await connection?.close().catch(() => undefined);
    };
    const cancel = () => { void release(); };
    options.signal?.addEventListener("abort", cancel, { once: true });
    try {
      await contents.loadURL("about:blank");
      connection = await connectTab(contents);
      const page = connection.contexts()[0]?.pages()[0];
      if (!page) throw new Error("Could not attach to the integrated tab.");
      page.once("close", cancel);
      page.setDefaultTimeout(30_000);
      await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
      options.signal?.throwIfAborted();
      const handle: ManagedPage = {
        id: randomUUID(), page, profileName: options.profileName, workflowId: options.workflowId,
        runId: options.runId, projectDir: path.resolve(options.paths.projectDir), headless: false,
        get closed() { return closed || page.isClosed(); },
        get paused() { return interactive || Boolean(options.isPaused?.()); },
        async execute(operation) {
          options.signal?.throwIfAborted();
          if (this.closed) throw new Error("Integrated workflow tab closed. Check the saved phase before retrying.");
          return operation(page);
        },
        async recoverVisible(manual) {
          options.signal?.throwIfAborted();
          await options.beforeRestart?.();
          interactive = true;
          try {
            show();
            await manual(page);
            await options.afterRestart?.(page);
          } finally { interactive = false; }
        },
        close: release
      };
      return handle;
    } catch (error) {
      await release();
      throw error;
    }
  };

  // Scope commands to the trusted shell's main frame. Guests never get a preload.
  host.ipc.handle("browser:command", async (event, command: BrowserCommand) => {
    if (event.senderFrame !== host.mainFrame) throw new Error("Invalid browser caller");
    const page = tabs.get(active)?.view.webContents;
    if (command.type === "layout") {
      const rect = command.bounds;
      const zoom = host.getZoomFactor();
      bounds = rect && {
        x: Math.round(rect.x * zoom), y: Math.round(rect.y * zoom),
        width: Math.round(rect.width * zoom), height: Math.round(rect.height * zoom)
      };
      layout();
      return;
    }
    const target = command.type === "close" ? command.id : active;
    if (tabs.get(target)?.owner && ["close", "navigate", "back", "forward", "reload", "stop"].includes(command.type)) {
      throw new Error("Use the owning run or Workflow Lab to control this tab.");
    }
    if (!clearing) switch (command.type) {
      case "state": break;
      case "new": create(); break;
      case "activate":
        if (tabs.has(command.id)) active = command.id;
        layout();
        break;
      case "close": close(command.id); break;
      case "back": page?.navigationHistory.goBack(); break;
      case "forward": page?.navigationHistory.goForward(); break;
      case "reload": page?.reload(); break;
      case "stop": page?.stop(); break;
      case "navigate": {
        const address = browserAddress(command.address);
        if (!address) throw new Error("Enter a public HTTPS address using the standard port.");
        const tab = tabs.get(active) ?? create();
        tab.address = address;
        tab.message = "";
        // Navigation failures are reported by did-fail-load, including redirects.
        void tab.view.webContents.loadURL(address).catch(() => {});
        break;
      }
      case "clear":
        if ([...tabs.values()].some(tab => tab.owner)) throw new Error("Finish workflow and Lab sessions before clearing.");
        clearing = true;
        for (const id of tabs.keys()) close(id);
        publish();
        try {
          const guest = browserSession();
          await guest.closeAllConnections();
          await guest.clearAuthCache();
          await guest.clearData();
        } finally {
          clearing = false;
          publish();
        }
        return;
    }
    publish();
  });
  host.on("did-start-navigation", event => {
    if (event.isMainFrame && !event.isSameDocument) {
      bounds = null;
      layout();
    }
  });
  window.on("closed", () => {
    managedBrowsers.integrated = undefined;
    for (const id of tabs.keys()) close(id);
  });
}
