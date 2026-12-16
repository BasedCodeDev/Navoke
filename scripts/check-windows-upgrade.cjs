const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { _electron } = require("playwright");
const { electronTestEnv } = require("../tests/helpers/electronEnv.cjs");

// Run once on each side of an in-place NSIS upgrade in a disposable CI profile.
async function main() {
  const [, , phase, executablePath, root] = process.argv;
  assert.ok(["seed", "verify"].includes(phase));
  const seed = phase === "seed";
  const project = path.join(root, "project");
  const record = path.join(root, "run.json");
  if (seed) fs.mkdirSync(project, { recursive: true });
  const app = await _electron.launch({
    executablePath,
    env: electronTestEnv(path.join(root, "profile"))
  });
  try {
    const version = await app.evaluate(({ app }) => app.getVersion());
    assert.equal(version, seed ? "0.2.0" : require("../package.json").version);
    const page = await app.firstWindow();
    const config = seed
      ? await page.evaluate(dir => window.navoke.openProject(dir), project)
      : await page.evaluate(() => window.navoke.getConfig());
    assert.equal(config.projectDir, project);
    async function api(route, body) {
      const response = await fetch(config.apiBaseUrl + "/api/" + route, body && {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      assert.ok(response.ok, route + " returned " + response.status);
      return response.json();
    }

    const workflowId = "navoke.test.cli-visible";
    if (seed) {
      await api("plugins/install", { path: path.resolve(__dirname, "../tests/e2e/fixtures/cli-visible-plugin") });
    }
    assert.ok((await api("workflows")).some(item => item.manifest.id === workflowId));
    if (!seed) {
      const previous = JSON.parse(fs.readFileSync(record, "utf8"));
      const { run } = await api("runs/" + previous.id);
      assert.equal(run.status, "completed");
      assert.equal(run.workflowId, workflowId);
      assert.equal(run.id, previous.id);
    }
    const { id } = await api("runs", { workflowId, name: "Upgrade check", input: { delayMs: 100 } });
    const deadline = Date.now() + 60000;
    while (true) {
      const { run } = await api("runs/" + id);
      if (run.status === "completed") break;
      assert.ok(Date.now() < deadline && !["failed", "cancelled"].includes(run.status), JSON.stringify(run));
      await wait(250);
    }
    if (seed) fs.writeFileSync(record, JSON.stringify({ id }));
    console.log(phase, version, "project, API 1 plugin and workflow run verified");
  } finally {
    await app.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
