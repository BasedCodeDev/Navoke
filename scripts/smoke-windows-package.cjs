const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { extractFile } = require("@electron/asar");

async function main() {
  if (process.platform !== "win32") throw new Error("The packaged-app smoke test requires Windows.");
  const executablePath = path.resolve(process.argv[2] || "");
  if (!executablePath || !fs.existsSync(executablePath)) {
    throw new Error(`Packaged Navoke executable not found: ${executablePath || "<missing>"}`);
  }
  assertManagedBrowserSdk(executablePath);
  if (fs.existsSync(path.join(path.dirname(executablePath), "resources", "plugins"))) {
    throw new Error("The installer should not bundle workflow plugins.");
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "navoke-package-smoke-"));
  const userDataDir = path.join(tempRoot, "user-data");
  const projectDir = path.join(tempRoot, "project");
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(userDataDir, "settings.json"),
    `${JSON.stringify({ lastProjectDir: projectDir, recentProjectDirs: [projectDir] }, null, 2)}\n`,
    "utf8"
  );

  const output = [];
  const child = spawn(executablePath, ["--disable-gpu"], {
    env: { ...process.env, NAVOKE_USER_DATA_DIR: userDataDir },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.on("data", (chunk) => output.push(String(chunk)));
  child.stderr.on("data", (chunk) => output.push(String(chunk)));

  let sessionId;
  try {
    const pointerPath = path.join(projectDir, ".navoke", "runtime.json");
    const pointer = await waitForJsonFile(pointerPath, child, output, 60_000);
    if (typeof pointer.apiBaseUrl !== "string") throw new Error(`Invalid runtime pointer: ${JSON.stringify(pointer)}`);
    const apiBaseUrl = pointer.apiBaseUrl;

    const health = await waitForHealth(`${apiBaseUrl}/api/health`, child, output, 15_000);
    if (health.ok !== true) throw new Error(`Unexpected health response: ${JSON.stringify(health)}`);

    const pluginResult = await fetchJson(`${apiBaseUrl}/api/plugins`);
    assertEqual(pluginResult.plugins, [], "fresh plugins");
    assertEqual(await fetchJson(`${apiBaseUrl}/api/workflows`), [], "fresh workflows");

    // Exercise the packaged SDK with an explicitly installed local plugin.
    const source = path.resolve(__dirname, "../plugins/navoke-model-renderer");
    const { plugin } = await fetchJson(`${apiBaseUrl}/api/plugins/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: source })
    });
    if (plugin.status !== "loaded") throw new Error(plugin.error || "Model renderer failed to load.");
    const workflows = await fetchJson(`${apiBaseUrl}/api/workflows`);
    const workflowIds = workflows.map((workflow) => workflow.manifest.id).sort();
    assertEqual(workflowIds, [...plugin.workflows].sort(), "workflows");

    const boundsWorkflowId = workflowIds.find((workflowId) => workflowId.endsWith(".geometry-bounds"));
    if (!boundsWorkflowId) throw new Error("The installed geometry-bounds workflow was not registered.");
    const modelPath = path.join(tempRoot, "smoke-triangle.obj");
    fs.writeFileSync(modelPath, "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n", "utf8");
    const modelRun = await fetchJson(`${apiBaseUrl}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workflowId: boundsWorkflowId,
        name: "Packaged headless browser smoke",
        input: { modelFile: modelPath },
        origin: { source: "ui" }
      })
    });
    const completedModelRun = await waitForRun(apiBaseUrl, modelRun.id, 60_000);
    if (completedModelRun.run.status !== "completed") {
      throw new Error(`Packaged geometry workflow failed: ${JSON.stringify(completedModelRun)}`);
    }

    const session = await fetchJson(`${apiBaseUrl}/api/lab/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "playwright", targetUrl: "about:blank", profileName: "release-smoke" })
    });
    sessionId = session.id;
    if (!sessionId || session.mode !== "playwright" || session.url !== "about:blank") {
      throw new Error(`Unexpected Workflow Lab session: ${JSON.stringify(session)}`);
    }
    await fetchJson(`${apiBaseUrl}/api/lab/sessions/${sessionId}`, { method: "DELETE" });
    sessionId = undefined;

    process.stdout.write(
      `${JSON.stringify({ executablePath, plugin: plugin.pluginId, workflows: workflowIds.length, headless: "ok", playwright: "ok" })}\n`
    );
  } finally {
    terminateProcessTree(child);
    await wait(500);
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch (error) {
      process.stderr.write(`Could not remove smoke-test directory ${tempRoot}: ${formatError(error)}\n`);
    }
  }
}

function assertManagedBrowserSdk(executablePath) {
  const asarPath = path.join(path.dirname(executablePath), "resources", "app.asar");
  const sdkPath = path.join("dist", "main", "workflowSdk", "index.js");
  const sdk = extractFile(asarPath, sdkPath).toString("utf8");
  if (!sdk.includes("acquireManagedPage:") || !sdk.includes("lab: { forProject:")) {
    throw new Error("Packaged Navoke is missing the managed browser SDK required by browser plugins.");
  }
}

async function waitForRun(apiBaseUrl, runId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const detail = await fetchJson(`${apiBaseUrl}/api/runs/${runId}`);
    if (["completed", "failed", "cancelled"].includes(detail.run.status)) return detail;
    await wait(250);
  }
  throw new Error(`Timed out waiting for packaged workflow run ${runId}.`);
}

async function fetchJson(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${init?.method || "GET"} ${url} failed (${response.status}): ${text}`);
  return text ? JSON.parse(text) : null;
}

async function waitForHealth(url, child, output, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await fetchJson(url);
    } catch (error) {
      lastError = error;
      if (child.exitCode !== null) break;
      await wait(250);
    }
  }
  throw new Error(`Packaged Navoke API did not become ready: ${formatError(lastError)}\n${output.join("")}`);
}

async function waitForJsonFile(filePath, child, output, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (child.exitCode !== null) {
      throw new Error(`Navoke exited before startup completed (${child.exitCode}).\n${output.join("")}`);
    }
    await wait(250);
  }
  throw new Error(`Timed out waiting for ${filePath}.\n${output.join("")}`);
}

function assertEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected ${label}. Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}.`);
  }
}

function terminateProcessTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exitCode = 1;
});
