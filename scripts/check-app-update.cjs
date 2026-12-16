// Run against a disposable installed copy. Only the old app is instrumented:
// a lower version, a fixture release transport and an ephemeral verification key.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const asar = require("@electron/asar");
const { _electron } = require("playwright");
const { electronTestEnv } = require("../tests/helpers/electronEnv.cjs");

const windows = process.platform === "win32";
const version = require("../package.json").version;
const name = `Navoke-Setup-${version}-${windows ? "x64.exe" : "linux-x64.run"}`;
const installer = path.resolve("release", name);
const temp = fs.realpathSync(fs.mkdtempSync(path.join(require("node:os").tmpdir(), "update-")));
const project = path.join(temp, "test project");
const profile = path.join(temp, "profile");
const root = windows ? path.join(temp, "Navoke") : path.join(temp, ".local/opt/navoke");
const executablePath = path.join(root, windows ? "Navoke.exe" : "navoke");
const archive = path.join(root, "resources/app.asar");
const env = electronTestEnv(profile);
if (!windows) Object.assign(env, { HOME: temp, XDG_DATA_HOME: path.join(temp, ".local/share") });

async function seed() {
  if (windows) {
    assert.equal(process.env.GITHUB_ACTIONS, "true", "NSIS smoke tests require a disposable CI runner");
    execFileSync(installer, ["/S", "/D=" + root]);
  } else execFileSync("bash", [installer], { env });

  const source = path.join(temp, "source");
  asar.extractAll(archive, source);
  asar.uncacheAll();
  const manifest = require(path.join(source, "package.json"));
  manifest.version = "0.0.1";
  fs.writeFileSync(path.join(source, "package.json"), JSON.stringify(manifest));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  fs.writeFileSync(path.join(source, "dist/main/updates/public.pem"), publicKey.export({ format: "pem", type: "spki" }));
  const checksum = fs.readFileSync(installer + ".sha256");
  const signature = crypto.sign(null, checksum, privateKey);
  const metadata = {
    tag_name: "v" + version, body: "Fixture release notes", draft: false, prerelease: false,
    assets: [{ name, size: fs.statSync(installer).size }, { name: name + ".sha256", size: checksum.length },
      { name: name + ".sha256.sig", size: signature.length }]
  };
  const main = path.join(source, manifest.main);
  fs.writeFileSync(main, `
    global.fetch = async url => {
      const file = String(url).split("/").pop();
      if (file === "latest") return Response.json(${JSON.stringify(metadata)});
      if (file === "${name}.sha256") return new Response(Buffer.from("${checksum.toString("base64")}", "base64"));
      if (file === "${name}.sha256.sig") return new Response(Buffer.from("${signature.toString("base64")}", "base64"));
      if (file === "${name}") return new Response(require("fs").createReadStream(${JSON.stringify(installer)}));
      throw Error("Unexpected request " + url);
    };
    if (process.env.BREAK_TRIAL && !process.env.NAVOKE_UPDATE_DIR) require("electron").app.on("will-quit", () => {
      const fs = require("fs"), path = require("path");
      const parent = path.dirname(path.dirname(process.execPath));
      const dir = fs.readdirSync(parent).find(file => file.startsWith(".navoke-update-"));
      fs.unlinkSync(path.join(parent, dir, "new", path.basename(process.execPath)));
    });
  ` + fs.readFileSync(main, "utf8"));
  await asar.createPackage(source, archive);
  fs.mkdirSync(profile);
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(profile, "settings.json"), JSON.stringify({
    lastProjectDir: project, recentProjectDirs: [project], agentSetup: { firstRunSeen: true, targets: [] }
  }));
}

async function until(condition, label, timeout = 150000) {
  const deadline = Date.now() + timeout;
  while (!await condition()) {
    if (Date.now() >= deadline) throw Error("Timed out waiting for " + label);
    await wait(250);
  }
}

async function exercise(fail) {
  const app = await _electron.launch({ executablePath, env: fail ? { ...env, BREAK_TRIAL: "1" } : env });
  const original = app.process();
  const pointer = path.join(project, ".navoke/runtime.json");
  let pid;
  try {
    const page = await app.firstWindow();
    const status = () => page.evaluate(() => window.navoke.updates.status());
    const config = await page.evaluate(() => window.navoke.getConfig());
    assert.equal(config.projectDir, project);
    const api = async (route, body, base = config.apiBaseUrl) => {
      const response = await fetch(base + "/api/" + route, body && {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
      });
      assert.ok(response.ok, route + " failed " + response.status);
      return response.json();
    };
    await page.getByText("Release notes", { exact: true }).click();
    await page.getByText("Fixture release notes").waitFor({ state: "visible" });
    assert.equal((await status()).current, "0.0.1");
    if (fail) {
      const plugin = path.join(temp, "plugin");
      fs.cpSync(path.resolve("tests/e2e/fixtures/cli-visible-plugin"), plugin, { recursive: true });
      const entry = path.join(plugin, "dist/index.js");
      fs.writeFileSync(entry, fs.readFileSync(entry, "utf8").replace("await sdk.sleep(input.delayMs, ctx.signal);",
        'await ctx.waitForManualAction("Resume the update test");'));
      await api("plugins/install", { path: plugin });
      await app.evaluate(async ({ session }) => {
        const cookies = session.fromPartition("persist:navoke-browser").cookies;
        await cookies.set({ url: "https://fixture.example", name: "session", value: "kept", expirationDate: Date.now()/1000 + 3600 });
        await cookies.flushStore();
      });
    }
    const cookie = await app.evaluate(({ session }) =>
      session.fromPartition("persist:navoke-browser").cookies.get({ name: "session" }));
    assert.equal(cookie[0].value, "kept");
    console.log("Downloading signed installer", name);
    await page.getByRole("button", { name: "Download update" }).click();
    await until(async () => ["ready", "error"].includes((await status()).phase), "verified download");
    const ready = await status();
    assert.equal(ready.phase, "ready", JSON.stringify(ready));
    const workflowId = "navoke.test.cli-visible";
    const run = await api("runs", { workflowId, input: {} });
    const queued = await api("runs", { workflowId, input: {} });
    await page.getByRole("button", { name: "Install and restart" }).click();
    await until(async () => ["waiting", "error"].includes((await status()).phase), "installer staging");
    const waiting = await status();
    assert.equal(waiting.phase, "waiting", JSON.stringify(waiting));
    console.log("Restart deferred for active run", run.id);
    assert.equal((await api("runs/" + run.id)).run.status, "waiting_manual");
    await api("runs/" + run.id + "/resume", {});
    await until(async () => (await api("runs/" + queued.id)).run.status === "waiting_manual", "queued workflow");
    assert.equal((await status()).phase, "waiting");
    await api("runs/" + queued.id + "/resume", {});
    await until(() => original.exitCode !== null, "old application exit");
    await until(() => fs.existsSync(pointer) && !fs.readdirSync(path.dirname(root)).some(n => n.startsWith(".navoke-update-")),
      "restart and cleanup");
    const restart = JSON.parse(fs.readFileSync(pointer, "utf8"));
    pid = restart.pid;
    assert.notEqual(pid, original.pid);
    asar.uncacheAll();
    const installed = JSON.parse(asar.extractFile(archive, "package.json")).version;
    assert.equal(installed, fail ? "0.0.1" : version);
    const result = await api("runs/" + run.id, null, restart.apiBaseUrl);
    assert.equal(result.run.status, "completed");
    assert.equal((await api("runs/" + queued.id, null, restart.apiBaseUrl)).run.status, "completed");
    assert.equal((await api("plugins", null, restart.apiBaseUrl)).plugins[0].status, "loaded");
    assert.equal(JSON.parse(fs.readFileSync(path.join(profile, "settings.json"))).agentSetup.firstRunSeen, true);
    console.log(fail ? "Rollback" : "Upgrade", installed, "project, preferences, plugin and completed run verified");
  } finally {
    if (original.exitCode === null) await app.close();
    if (pid) {
      process.kill(pid);
      await wait(1500);
    }
  }
}

(async () => {
  await seed();
  const pending = await _electron.launch({ executablePath, env });
  try {
    const page = await pending.firstWindow();
    await page.getByRole("button", { name: "Download update" }).click();
    await page.getByRole("button", { name: "Install and restart" }).waitFor({ timeout: 60000 });
  } finally {
    await pending.close();
  }
  assert.ok(!fs.readdirSync(path.dirname(root)).some(n => n.startsWith(".navoke-update-")), "Uninstalled download left behind");
  await exercise(true);
  await exercise(false);
  const updated = await _electron.launch({ executablePath, env });
  const finalProcess = updated.process();
  try {
    const page = await updated.firstWindow();
    assert.equal(await updated.evaluate(({ app }) => app.getVersion()), version);
    const cookie = await updated.evaluate(({ session }) =>
      session.fromPartition("persist:navoke-browser").cookies.get({ name: "session" }));
    assert.equal(cookie[0].value, "kept");
    await until(async () => (await page.evaluate(() => window.navoke.updates.status())).phase !== "checking", "startup check");
    await updated.evaluate(({ app }) => {
      global.fetch = async () => Response.json({ tag_name: "v" + app.getVersion(), draft: false, prerelease: false, body: "", assets: [] });
    });
    const current = await page.evaluate(() => window.navoke.updates.status());
    if (current.phase === "available") await page.evaluate(() => window.navoke.updates.check());
    await page.getByTitle("Check for updates", { exact: true }).click();
    await page.getByRole("region", { name: "Navoke update" }).waitFor();
    if (process.env.NAVOKE_REQUIRE_UPDATE_KEY === "true") {
      await until(async () => (await page.evaluate(() => window.navoke.updates.status())).phase === "current",
        "manual check result", 15000);
    }
    console.log("Persistent Chromium session and manual update check verified");
  } finally {
    // The earlier pending-download and restart cases exercise normal quit.
    // Exit this final inspection window without waiting for Playwright's
    // debugger close handshake under Xvfb. Require a clean process exit.
    await updated.evaluate(({ app }) => { setTimeout(() => app.exit(0), 100); });
    await until(() => finalProcess.exitCode !== null || finalProcess.signalCode !== null, "final window exit", 20000);
    assert.equal(finalProcess.exitCode, 0);
  }
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  console.log("Removed the disposable update installation");
})().catch(error => {
  console.error("Fixture retained at", temp, error);
  process.exitCode = 1;
});
