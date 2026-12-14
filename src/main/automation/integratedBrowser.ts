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
        id, title: entry.view.webContents.getTitle() || entry.address || "New tab"
      })),
      active, url: page?.getURL() || tab?.address || "",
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
    tab.view.webContents.close({ waitForBeforeUnload: false });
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
    for (const id of tabs.keys()) close(id);
  });
}
