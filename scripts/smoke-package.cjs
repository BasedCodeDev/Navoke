const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const verifyPackage = require("./verify-package.cjs");

async function main() {
  const executablePath = path.resolve(process.argv[2] || "");
  if (!executablePath || !fs.existsSync(executablePath)) {
    throw new Error(`Packaged Navoke executable not found: ${executablePath || "<missing>"}`);
  }
  verifyPackage(executablePath);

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
  // A development browser cache can hide missing binaries in the package.
  const env = { ...process.env, NAVOKE_USER_DATA_DIR: userDataDir };
  delete env.PLAYWRIGHT_BROWSERS_PATH;
  const child = spawn(executablePath, ["--disable-gpu"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.on("data", (chunk) => output.push(String(chunk)));
  child.stderr.on("data", (chunk) => output.push(String(chunk)));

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
    const source = path.resolve(__dirname, "../tests/e2e/fixtures/cli-visible-plugin");
    const { plugin } = await fetchJson(`${apiBaseUrl}/api/plugins/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: source })
    });
    if (plugin.status !== "loaded") throw new Error(plugin.error || "Smoke test plugin failed to load.");
    const workflows = await fetchJson(`${apiBaseUrl}/api/workflows`);
    const workflowIds = workflows.map((workflow) => workflow.manifest.id).sort();
    assertEqual(workflowIds, [...plugin.workflows].sort(), "workflows");

    const run = await fetchJson(`${apiBaseUrl}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workflowId: "navoke.test.cli-visible",
        name: "Packaged plugin smoke",
        input: { delayMs: 100 },
        origin: { source: "ui" }
      })
    });
    const completed = await waitForRun(apiBaseUrl, run.id, 60_000);
    if (completed.run.status !== "completed" || completed.run.pluginId !== plugin.pluginId) {
      throw new Error(`Packaged plugin workflow failed: ${JSON.stringify(completed)}`);
    }

    // Exercise navigation and script execution without external network access.
    const targetUrl = "data:text/html," + encodeURIComponent("<script>document.title = 'Navoke ready'</script>");
    for (const headless of [true, false]) {
      const session = await fetchJson(`${apiBaseUrl}/api/lab/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "playwright", targetUrl, headless, profileName: `release-smoke-${headless}` })
      });
      if (!session.id || session.mode !== "playwright" || session.title !== "Navoke ready") {
        throw new Error(`Unexpected Workflow Lab session: ${JSON.stringify(session)}`);
      }
      await fetchJson(`${apiBaseUrl}/api/lab/sessions/${session.id}`, { method: "DELETE" });
    }

    process.stdout.write(
      `${JSON.stringify({ executablePath, plugin: plugin.pluginId, workflows: workflowIds.length, pluginRun: "ok", playwright: "ok" })}\n`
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
  if (process.platform === "linux") {
    child.kill();
    return;
  }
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
