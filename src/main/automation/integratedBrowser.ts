import { randomUUID } from "node:crypto";
import path from "node:path";
import { INTEGRATED_PROFILE, managedBrowsers, type ManagedPage, type ManagedPageOptions } from "./managedBrowser";
import { connectTab } from "./tabTransport";
import { dialog, session, WebContentsView, type BrowserWindow, type Session } from "electron";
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
  runId?: string;
  workflowId?: string;
  runStatus?: string;
  manualMessage?: string;
  materials?: BrowserState["materials"];
  release?: () => void;
}

export function installIntegratedBrowser(window: BrowserWindow, onRunLost: (id: string) => void) {
  const host = window.webContents;
  const tabs = new Map<number, Tab>();
  let active = 0;
  let clearing = false;
  let bounds: Electron.Rectangle | null = null;
  let attached: WebContentsView | undefined;
  // A transparent native sibling absorbs pointer and touch input without
  // cancelling Playwright's debugger-generated events inside the page.
  let shield: WebContentsView | undefined;
  let shielded = false;

  function layout(): void {
    if (window.isDestroyed()) return;
    const next = bounds ? tabs.get(active)?.view : undefined;
    if (attached !== next) {
      if (attached) {
        const previous = Array.from(tabs.values()).find(item => item.view === attached);
        // Detaching a workflow view suspends animation frames on Linux, which
        // stalls Playwright actionability checks. Keep it clipped off-screen.
        if (previous?.owner) {
          const { width, height } = attached.getBounds();
          attached.setBounds({ x: -width - 1, y: 0, width, height });
        } else window.contentView.removeChildView(attached);
      }
      if (next) window.contentView.addChildView(next);
      attached = next;
    }
    if (next && bounds) next.setBounds(bounds);
    const tab = tabs.get(active);
    if (next && bounds && tab?.runId && tab.runStatus !== "waiting_manual") {
      if (!shield) {
        shield = new WebContentsView({ webPreferences: { sandbox: true, nodeIntegration: false } });
        shield.setBackgroundColor("#00000000");
      }
      if (next.webContents.isFocused()) host.focus();
      window.contentView.addChildView(shield);
      shield.setBounds(bounds);
      shielded = true;
    } else if (shielded && shield) {
      window.contentView.removeChildView(shield);
      shielded = false;
    }
  }

  function publish(): void {
    if (host.isDestroyed()) return;
    const tab = tabs.get(active);
    const page = tab?.view.webContents;
    const state: BrowserState = {
      tabs: Array.from(tabs, ([id, entry]) => ({
        id, owner: entry.owner, title: entry.view.webContents.getTitle() || entry.address || "New tab"
      })),
      runId: tab?.runId, runStatus: tab?.runStatus, manualMessage: tab?.manualMessage,
      materials: tab?.runStatus === "waiting_manual" ? tab.materials : undefined,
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
    if (!window.isDestroyed() && tab.view !== attached) window.contentView.removeChildView(tab.view);
    tabs.delete(id);
    if (active === id) active = [...tabs.keys()].at(-1) ?? 0;
    layout();
    const contents = tab.view.webContents;
    if (contents && !contents.isDestroyed()) contents.close({ waitForBeforeUnload: false });
  }

  function create(): Tab {
    const view = new WebContentsView({ webPreferences: {
      // A hidden offscreen host also needs its guest frames for Lab screenshots.
      offscreen: host.isOffscreen(),
      session: browserSession(), nodeIntegration: false, contextIsolation: true,
      sandbox: true, webSecurity: true, disableDialogs: true, navigateOnDragDrop: false
    } });
    const page = view.webContents;
    const tab: Tab = { view, address: "", message: "" };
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
    page.on("render-process-gone", () => {
      if (tab.release) tab.release();
      else warn("This tab stopped responding. Reload to retry.");
    });
    page.on("did-start-loading", publish);
    page.on("did-stop-loading", publish);
    page.on("did-navigate", publish);
    page.on("did-navigate-in-page", publish);
    page.on("page-title-updated", publish);
    page.on("will-prevent-unload", event => event.preventDefault());
    layout();
    return tab;
  }

  function ownTab(options: Pick<ManagedPageOptions, "url" | "signal" | "workflowId" | "runId" | "exclusiveIntegrated">) {
    options.signal?.throwIfAborted();
    if (clearing || !allowedBrowserUrl(options.url)) throw new Error("Integrated tabs require an available session and an HTTPS URL.");
    if (options.runId && options.exclusiveIntegrated && Array.from(tabs.values()).some(tab =>
      tab.runId && tab.workflowId === options.workflowId)) {
      throw new Error("This workflow already has an active run in the shared browser. Wait for it to finish.");
    }
    const tab = create();
    tab.workflowId = options.workflowId;
    const contents = tab.view.webContents;
    const id = contents.id;
    tab.owner = options.runId ? "Run " + options.runId.slice(0, 8) : "Lab";
    tab.address = options.url;
    if (!bounds) {
      window.contentView.addChildView(tab.view);
      tab.view.setBounds({ x: -1281, y: 0, width: 1280, height: 800 });
    }
    tab.runId = options.runId;
    if (options.runId) {
      tab.runStatus = "running";
      contents.on("focus", () => {
        if (tab.runStatus !== "waiting_manual" && !host.isDestroyed()) host.focus();
      });
    }
    contents.setBackgroundThrottling(false);
    function show() {
      if (!tabs.has(id)) return;
      active = id;
      layout();
      publish();
      host.send("browser:show");
    }
    show();
    let disconnect: (() => Promise<void>) | undefined;
    let closed = false;
    const release = async () => {
      if (closed) return;
      closed = true;
      options.signal?.removeEventListener("abort", cancel);
      close(id);
      publish();
      await disconnect?.().catch(() => undefined);
    };
    const cancel = () => { void release(); };
    const lost = () => {
      if (closed) return;
      cancel();
      if (options.runId) onRunLost(options.runId);
    };
    tab.release = lost;
    contents.once("destroyed", lost);
    options.signal?.addEventListener("abort", cancel, { once: true });
    return { contents, tab, show, release, lost, get closed() { return closed; },
      onRelease(callback: () => Promise<void>) { disconnect = callback; }
    };
  }

  // Manual sessions use ordinary browser downloads. Only the user can select
  // an output file. No debugger or DOM access is needed for this path.
  managedBrowsers.manual = async options => {
    const owner = ownTab(options);
    try {
      await owner.contents.loadURL(options.url);
      options.signal.throwIfAborted();
      return {
        show(materials) {
          owner.tab.materials = materials;
          owner.show();
        },
        close: owner.release,
        async chooseImage() {
          options.signal.throwIfAborted();
          if (owner.closed) throw new Error("Workflow tab closed");
          const result = await dialog.showOpenDialog(window, {
            title: "Import the saved image for this workflow",
            properties: ["openFile"],
            filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }]
          });
          options.signal.throwIfAborted();
          return result.canceled ? undefined : result.filePaths[0];
        }
      };
    } catch (error) {
      await owner.release();
      throw error;
    }
  };

  managedBrowsers.integrated = async options => {
    const owner = ownTab(options);
    const { contents, tab, show, release, lost } = owner;
    try {
      await contents.loadURL("about:blank");
      const connection = await connectTab(contents, options.maxDownloadBytes);
      if (owner.closed) {
        await connection.close();
        throw new Error("Tab closed during attachment");
      }
      owner.onRelease(() => connection.close());
      connection.once("disconnected", lost);
      const page = connection.contexts()[0]?.pages()[0];
      if (!page) throw new Error("Could not attach to the integrated tab.");
      page.once("close", lost);
      page.setDefaultTimeout(30_000);
      await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
      options.signal?.throwIfAborted();
      const handle: ManagedPage = {
        backend: "integrated", id: randomUUID(), page, profileName: INTEGRATED_PROFILE, workflowId: options.workflowId,
        runId: options.runId, projectDir: path.resolve(options.paths.projectDir), headless: false,
        get closed() { return owner.closed || page.isClosed(); },
        get paused() { return tab.runStatus === "waiting_manual"; },
        async execute(operation) {
          options.signal?.throwIfAborted();
          if (this.closed) throw new Error("Integrated workflow tab closed. Check the saved phase before retrying.");
          return operation(page);
        },
        async recoverVisible(manual) {
          options.signal?.throwIfAborted();
          await options.beforeRestart?.();
          show();
          await manual(page);
          await options.afterRestart?.(page);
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
    managedBrowsers.manual = undefined;
    managedBrowsers.integrated = undefined;
    shield?.webContents?.close();
    bounds = null;
    for (const [id, tab] of tabs) {
      if (tab.release) tab.release();
      else close(id);
    }
  });
  return (runId: string, status: string, message?: string | null) => {
    for (const tab of tabs.values()) {
      if (tab.runId !== runId || tab.runStatus === status) continue;
      if (tab.runStatus === "waiting_manual") tab.materials = undefined;
      tab.runStatus = status;
      tab.manualMessage = status === "waiting_manual" ? message ?? undefined : undefined;
      layout();
      publish();
    }
  };
}
