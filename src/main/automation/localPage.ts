import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isRealPathWithin } from "../runtime/projectFilePaths";
import { inferMimeType } from "../utils/files";

export interface LocalPageOptions {
  html: string;
  roots: Record<string, string>;
  width: number;
  height: number;
  signal: AbortSignal;
}

// A local document has no access to the user's web session, external network,
// app preload, or any file outside the explicitly mounted directories.
export async function evaluateLocalPage<A, R>(
  options: LocalPageOptions, evaluate: (input: A) => Promise<R>, input: A
): Promise<R> {
  const { signal, width, height } = options;
  if (![width, height].every(value => Number.isSafeInteger(value) && value > 0 && value <= 16384)) {
    throw new Error("Invalid local page dimensions");
  }
  signal.throwIfAborted();
  const { session, WebContentsView } = await import("electron");
  const origin = "https://local.navoke.invalid";
  const isolated = session.fromPartition("local-" + randomUUID(), { cache: false });
  const roots = new Map(Object.entries(options.roots));
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_page, _permission, callback) => callback(false));
  const denyDownload = (event: Electron.Event) => event.preventDefault();
  isolated.on("will-download", denyDownload);
  isolated.webRequest.onBeforeRequest(({ url }, respond) => {
    respond({ cancel: !url.startsWith(origin + "/") && !/^(blob:|data:)/.test(url) });
  });
  isolated.protocol.handle("https", async request => {
    const url = new URL(request.url);
    if (url.origin !== origin || request.method !== "GET") return new Response(null, { status: 403 });
    if (url.pathname === "/") {
      return new Response(options.html, { headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; worker-src 'none'; base-uri 'none'; form-action 'none'"
      } });
    }
    const [, mount, ...segments] = url.pathname.split("/");
    const root = roots.get(mount);
    if (root) {
      try {
        const file = path.resolve(root, decodeURIComponent(segments.join("/")));
        if (isRealPathWithin(root, file) && fs.statSync(file).isFile()) {
          const type = file.endsWith(".js") ? "text/javascript" : inferMimeType(file);
          return new Response(await fs.promises.readFile(file), {
            headers: { "Content-Type": type ?? "application/octet-stream" }
          });
        }
      } catch { /* Hide filesystem details from the document. */ }
    }
    return new Response(null, { status: 404 });
  });

  const view = new WebContentsView({ webPreferences: {
    session: isolated, nodeIntegration: false, sandbox: true, contextIsolation: true,
    webSecurity: true, disableDialogs: true, backgroundThrottling: false, offscreen: true
  } });
  const page = view.webContents;
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("will-navigate", event => event.preventDefault());
  let timer: NodeJS.Timeout | undefined;
  let abort: () => void = () => {};
  try {
    signal.throwIfAborted();
    view.setBounds({ x: 0, y: 0, width, height });
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(new Error("Local page timed out")), 120_000);
      page.once("render-process-gone", () => reject(new Error("Local page stopped unexpectedly")));
    });
    await Promise.race([stopped, page.loadURL(origin + "/")]);
    const code = "(" + evaluate.toString() + ")(JSON.parse(" + JSON.stringify(JSON.stringify(input)) + "))";
    return await Promise.race([stopped, page.executeJavaScript(code)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false });
    isolated.removeListener("will-download", denyDownload);
    isolated.setPermissionRequestHandler(null);
    isolated.setPermissionCheckHandler(null);
    isolated.protocol.unhandle("https");
    isolated.webRequest.onBeforeRequest(null);
    await isolated.clearData();
  }
}
