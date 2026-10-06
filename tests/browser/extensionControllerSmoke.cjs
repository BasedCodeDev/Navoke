// Isolated MV3 lifecycle smoke: no user profile, running Navoke API, or Hunyuan assets.
// Run: node tests/browser/extensionControllerSmoke.cjs
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const assert = require("node:assert/strict");
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve(__dirname, "../../.playwright-browsers");
const { chromium } = require("playwright");

async function until(check, timeout = 15_000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error("Timed out waiting for controller smoke condition");
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

(async () => {
  const root = path.resolve(__dirname, "../..");
  await fs.mkdir(path.join(root, "tmp"), { recursive: true });
  const dir = await fs.mkdtemp(path.join(root, "tmp/controller-smoke-"));
  let context;
  let stall = false;
  let heartbeats = [];
  let pageHeartbeats = [];
  let pending = null;
  const completed = new Map();
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/extension/controller/heartbeat") {
      if (stall) return; // Simulate a local server accepting a request but never responding.
      heartbeats.push(Date.now());
      res.end(JSON.stringify({ ok: true, compatible: true, requiredProtocolVersion: 7 }));
    } else if (req.url.startsWith("/api/extension/controller/commands/next")) {
      const command = pending;
      pending = null;
      res.statusCode = command ? 200 : 204;
      res.end(command ? JSON.stringify(command) : "");
    } else if (/\/controller\/commands\/[^/]+\/(complete|fail)$/.test(req.url)) {
      completed.set(req.url.split("/").at(-2), JSON.parse(body));
      res.end('{"ok":true}');
    } else if (req.url === "/api/extension/heartbeat") {
      pageHeartbeats.push(JSON.parse(body));
      res.end('{"ok":true}');
    } else if (req.url.startsWith("/api/extension/")) {
      res.statusCode = 204;
      res.end();
    } else {
      res.setHeader("Content-Type", "text/html");
      res.end("<html><title>Isolated controller fixture</title><body>Ready</body></html>");
    }
  });
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const api = `http://127.0.0.1:${server.address().port}`;
    const extensionDir = path.join(dir, "extension");
    await fs.cp(path.join(root, "extension"), extensionDir, { recursive: true });
    for (const file of ["background.js", "content.js"]) {
      const location = path.join(extensionDir, file);
      await fs.writeFile(location, (await fs.readFile(location, "utf8")).replaceAll("http://127.0.0.1:39201", api));
    }
    context = await chromium.launchPersistentContext(path.join(dir, "profile"), {
      executablePath: chromium.executablePath(),
      headless: true,
      args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`]
    });
    await until(() => heartbeats.length > 0);
    console.log("Controller connected with no HTTP page/content script.");
    // Do not inspect the worker: a debugger attachment changes its lifecycle.
    const idleStart = Date.now();
    const idleDuration = Number(process.env.NAVOKE_SMOKE_IDLE_MS || 70_000);
    await until(() => Date.now() - idleStart >= idleDuration, idleDuration + 5_000);
    assert(Date.now() - heartbeats.at(-1) < 40_000, "worker must keep waking with no content scripts");
    console.log(`Controller survived ${idleDuration}ms idle, without a worker debugger.`);
    stall = true;
    await new Promise(resolve => setTimeout(resolve, 12_000));
    stall = false;
    const recoveredAfter = Date.now();
    await until(() => heartbeats.at(-1) > recoveredAfter, 40_000);
    pending = { id: "open", kind: "controller-command", protocolVersion: 7, command: { kind: "open-tab", url: `${api}/fixture`, active: true } };
    await until(() => completed.has("open"), 40_000);
    assert.equal(completed.get("open").result.ok, true);
    await until(() => pageHeartbeats.length > 0);
    assert(pageHeartbeats.at(-1).contextId, "page heartbeat must identify its content context");
    pending = { id: "close", kind: "controller-command", protocolVersion: 7, command: { kind: "close-tab", tabId: completed.get("open").result.tabId } };
    await until(() => completed.has("close"));
    assert.equal(completed.get("close").result.ok, true);
    console.log("Recovered from stalled API; opened, connected, and closed a fixture tab without reload.");
  } finally {
    await context?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    // dir is created by mkdtemp under this repository's tmp directory.
    assert(dir.startsWith(path.join(root, "tmp") + path.sep));
    await fs.rm(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
