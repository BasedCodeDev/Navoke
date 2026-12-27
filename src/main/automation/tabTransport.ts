import { randomUUID } from "node:crypto";
import path from "node:path";
import type { DownloadItem, WebContents } from "electron";
import type { Browser } from "playwright-core";

interface Command {
  id: number;
  method: string;
  params?: Record<string, unknown>;
  sessionId?: string;
}

// Playwright expects a browser-level transport. Electron gives us a debugger for
// exactly one page. Expose that page as the sole target, without a debugging port.
class TabTransport {
  onmessage?: (message: object) => void;
  onclose?: () => void;
  private readonly sessionId = randomUUID();
  private downloadPath?: string;
  private readonly downloads = new Set<DownloadItem>();
  private closed = false;

  constructor(private readonly page: WebContents, private readonly targetId: string, private readonly expected: () => boolean,
    private readonly maxBytes: number, private readonly session = page.session) {
    page.debugger.on("message", this.message);
    page.debugger.once("detach", this.close);
    page.session.on("will-download", this.download);
  }

  private message = (_: Electron.Event, method: string, params: object, sessionId?: string) => {
    this.onmessage?.({ method, params, sessionId: sessionId || this.sessionId });
  };

  // Browser.setDownloadBehavior would otherwise change the shared partition.
  // Use the per-connection temporary directory Playwright supplied for saveAs.
  private download = (event: Electron.Event, item: DownloadItem, source: WebContents) => {
    if (source !== this.page) return;
    if (!this.downloadPath || !this.expected() || this.downloads.size || item.getTotalBytes() > this.maxBytes) { event.preventDefault(); return; }
    const guid = randomUUID();
    item.setSavePath(path.join(this.downloadPath, guid));
    this.downloads.add(item);
    item.on("updated", () => {
      if (item.getReceivedBytes() > this.maxBytes) item.cancel();
    });
    // A waitForEvent deadline ends at the first byte. Bound stalled transfers too.
    const deadline = setTimeout(() => item.cancel(), 10 * 60_000);
    item.once("done", (_, state) => {
      clearTimeout(deadline);
      this.downloads.delete(item);
      this.onmessage?.({ method: "Browser.downloadProgress", params: {
        guid, state: state === "completed" ? "completed" : "canceled"
      } });
    });
    this.onmessage?.({ method: "Browser.downloadWillBegin", params: {
      guid, frameId: this.targetId, url: item.getURL(), suggestedFilename: path.basename(item.getFilename())
    } });
  };

  send(command: Command): void {
    const { id, sessionId } = command;
    this.dispatch(command).then(
      result => this.onmessage?.({ id, sessionId, result }),
      error => this.onmessage?.({ id, sessionId, error: { message: String(error) } })
    );
  }

  private async dispatch({ method, params, sessionId }: Command): Promise<unknown> {
    if (sessionId) {
      return this.page.debugger.sendCommand(method, params ?? {}, sessionId === this.sessionId ? undefined : sessionId);
    }
    switch (method) {
      case "Browser.getVersion":
      case "Target.getTargetInfo":
        return this.page.debugger.sendCommand(method);
      case "Target.setAutoAttach": {
        const { targetInfo } = await this.page.debugger.sendCommand("Target.getTargetInfo");
        this.onmessage?.({ method: "Target.attachedToTarget", params: {
          sessionId: this.sessionId, waitingForDebugger: false,
          targetInfo: { ...targetInfo, type: "page", browserContextId: this.sessionId }
        } });
        return {};
      }
      case "Browser.setDownloadBehavior":
        if (params?.behavior === "allowAndName" && typeof params.downloadPath === "string") {
          this.downloadPath = params.downloadPath;
        }
        return {};
      default: throw new Error("Unsupported integrated browser command " + method);
    }
  }

  close = () => {
    if (this.closed) return;
    this.closed = true;
    for (const item of this.downloads) item.cancel();
    this.session.off("will-download", this.download);
    if (!this.page.isDestroyed()) {
      this.page.debugger.off("message", this.message);
      this.page.debugger.off("detach", this.close);
      if (this.page.debugger.isAttached()) this.page.debugger.detach();
    }
    this.onclose?.();
  };
}

export async function connectTab(page: WebContents, maxBytes = Infinity): Promise<Browser> {
  // Private hook isolated here and exercised against the lockfile by Electron E2E.
  const { chromium } = await import("playwright-core");
  const adapter = chromium as typeof chromium & {
    _connectOverCDPTransport?(transport: TabTransport): Promise<Browser>;
  };
  if (!adapter._connectOverCDPTransport) throw new Error("This Playwright version lacks in-process CDP transport.");
  page.debugger.attach("1.3");
  try {
    const { targetInfo } = await page.debugger.sendCommand("Target.getTargetInfo");
    let browser: Browser | undefined;
    // waitForEvent installs a listener before the export click. Playwright's
    // public Page type omits the underlying EventEmitter introspection methods.
    const transport = new TabTransport(page, targetInfo.targetId, () => {
      const target = browser?.contexts()[0]?.pages()[0] as { listenerCount?(event: string): number } | undefined;
      return Boolean(target?.listenerCount?.("download"));
    }, maxBytes);
    try {
      browser = await adapter._connectOverCDPTransport(transport);
      // Electron's private listener answers immediately with disableDialogs,
      // racing Page.handleJavaScriptDialog. With dialogs enabled it instead
      // opens an OS modal. Give Playwright sole control on this dedicated
      // tab before navigation. It dismisses dialogs without a plugin listener.
      const event = "-run-dialog";
      if (page.listenerCount(event) !== 1) {
        throw new Error("Unexpected Electron dialog handler on the integrated tab.");
      }
      page.removeAllListeners(event);
      return browser;
    } catch (error) { transport.close(); throw error; }
  } catch (error) {
    if (!page.isDestroyed() && page.debugger.isAttached()) page.debugger.detach();
    throw error;
  }
}
