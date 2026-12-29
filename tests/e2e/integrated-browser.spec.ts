import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { electronTestEnv } from "../helpers/electronEnv.cjs";

const launchOptions = process.env.NAVOKE_TEST_EXECUTABLE
  ? { executablePath: path.resolve(process.env.NAVOKE_TEST_EXECUTABLE), args: [] as string[] }
  : { args: [path.resolve("dist/main/main.js")] };

test("integrated browser isolates guests, transfers files and reuses only uncleared site data", async ({}, info) => {
  const project = info.outputPath("project");
  const upload = info.outputPath("input.txt");
  const download = info.outputPath("result.txt");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(upload, "test upload");
  let app!: ElectronApplication;
  async function launch() {
    app = await electron.launch({
      ...launchOptions, args: [...launchOptions.args, "--no-workflow-plugins"],
      env: electronTestEnv(info.outputPath("profile"))
    });
    const page = await app.firstWindow();
    await page.evaluate(async dir => {
      await window.navoke.dismissFirstRunAgentSetup();
      if (!(await window.navoke.getConfig()).projectDir) await window.navoke.openProject(dir);
    }, project);
    await page.reload();
    return page;
  }
  async function setup() {
    const page = await launch();
    await app.evaluate(({ session }, file) => {
      const guest = session.fromPartition("persist:navoke-browser");
      guest.protocol.handle("https", () => new Response(`
        <title>Fixture</title><input type="file">
        <button onclick="localStorage.setItem('connected', 'yes'); document.cookie='fixture=ok; Secure; Max-Age=3600'">Connect</button>
        <a download="result.txt">Export</a>
        <script>document.querySelector('a').href = URL.createObjectURL(new Blob(['test download']))</script>
      `, { headers: { "Content-Type": "text/html" } }));
      guest.on("will-download", (_, item) => item.setSavePath(file));
    }, download);
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("Browser");
    const navigate = async () => {
      const input = page.getByLabel("Website address");
      await expect(input).toHaveValue("");
      await expect(input).toBeEnabled();
      await input.fill("fixture.example");
      await input.press("Enter");
      await expect(page.getByRole("button", { name: "Fixture", exact: true, pressed: true })).toBeVisible();
    };
    await navigate();
    return { click, navigate };
  }
  const attached = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length);
  const connected = () => app.evaluate(({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children[0] as Electron.WebContentsView;
    return view?.webContents.executeJavaScript("[localStorage.getItem('connected'), document.cookie]");
  });
  try {
    const { click, navigate } = await setup();
    await expect.poll(attached).toBe(1);
    const result = await app.evaluate(async ({ BrowserWindow }, file) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children[0] as Electron.WebContentsView;
      const guest = view.webContents;
      guest.debugger.attach();
      try {
        const { root } = await guest.debugger.sendCommand("DOM.getDocument");
        const { nodeId } = await guest.debugger.sendCommand("DOM.querySelector", { nodeId: root.nodeId, selector: "input" });
        await guest.debugger.sendCommand("DOM.setFileInputFiles", { nodeId, files: [file] });
      } finally { guest.debugger.detach(); }
      return guest.executeJavaScript(`
        document.querySelector('button').click();
        document.querySelector('a').click();
        [typeof window.navoke, typeof window.require, document.querySelector('input').files[0].name]
      `, true);
    }, upload);
    expect(result).toEqual(["undefined", "undefined", "input.txt"]);
    await expect.poll(() => fs.existsSync(download) && fs.readFileSync(download, "utf8")).toBe("test download");
    await click("Runs");
    await expect.poll(attached).toBe(0);
    await click("Browser");
    await expect.poll(attached).toBe(1);
    await click("New tab");
    await expect.poll(attached).toBe(0);
    await navigate();
    await expect.poll(connected).toEqual(["yes", "fixture=ok"]);
    await app.close();
    const second = await setup();
    await expect.poll(connected).toEqual(["yes", "fixture=ok"]);
    await second.click("Clear session");
    await second.click("Close tabs and clear");
    await expect.poll(attached).toBe(0);
    await second.navigate();
    await expect.poll(connected).toEqual([null, ""]);
  } finally {
    await app?.close();
  }
});

test("SDK run owns one visible tab and saves its download without a separate browser", async ({ request }, info) => {
  const project = info.outputPath("project");
  const file = info.outputPath("mounted", "reference.txt");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(info.outputPath("secret.txt"), "outside");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(file, "workflow transfer");
  const app = await electron.launch({
    ...launchOptions,
    env: electronTestEnv(info.outputPath("profile"))
  });
  try {
    const page = await app.firstWindow();
    const notifications = await app.evaluateHandle(({ Notification }) => {
      const calls = { count: 0 };
      Notification.isSupported = () => true;
      Notification.prototype.show = () => { calls.count++; };
      return calls;
    });
    const { apiBaseUrl } = await page.evaluate(async dir => {
      await window.navoke.dismissFirstRunAgentSetup();
      return window.navoke.openProject(dir);
    }, project);
    await page.reload();
    await app.evaluate(({ session }) => {
      session.fromPartition("persist:navoke-browser").protocol.handle("https", req => new Response(
        req.url.endsWith("/studio") ? `
          <title>Studio</title><input type="file"><button>Export</button>
          <script>document.querySelector('button').onclick = () => {
            if (!confirm('Export fixture.txt?')) return;
            alert('Export started');
            if (confirm('Export another file?')) return;
            const anchor = document.createElement('a');
            anchor.href = URL.createObjectURL(document.querySelector('input').files[0]);
            anchor.download = 'fixture.txt';
            anchor.click();
          }</script>` : "<title>Account</title><script>localStorage.setItem('fixture','ready')</script>",
        { headers: { "Content-Type": "text/html" } }));
    });
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("Browser");
    const address = page.getByLabel("Website address");
    await address.fill("fixture.example");
    await address.press("Enter");
    await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();
    await click("Runs");
    const post = async (url: string, data = {}) => {
      const response = await request.post(apiBaseUrl + "/api/" + url, { data });
      expect(response.ok(), await response.text()).toBeTruthy();
      return response.json();
    };
    for (const route of ["lab/sessions", "runs", "library/entry/runs"]) {
      const denied = await request.post(apiBaseUrl + "/api/" + route, {
        headers: { Origin: "https://fixture.example" }, data: {}
      });
      expect(denied.status()).toBe(403);
    }
    for (const route of ["runs", "lab/sessions", "events", "artifacts/unknown/file", "system"]) {
      const origins: Record<string, string>[] = [{ Origin: "https://fixture.example" }, { Origin: "null" }, { "Sec-Fetch-Site": "cross-site" }];
      for (const headers of origins) {
        expect((await request.get(apiBaseUrl + "/api/" + route, { headers })).status()).toBe(403);
      }
    }
    expect(await page.evaluate(async url => (await fetch(url + "/api/runs")).status, apiBaseUrl)).toBe(200);
    expect(await page.evaluate(() => Object.keys(window.navoke).some(name => /extension/i.test(name)))).toBe(false);
    expect(await (await request.get(apiBaseUrl + "/api/system")).json()).not.toHaveProperty("extension");
    expect((await request.get(apiBaseUrl + "/api/extension/status")).status()).toBe(404);
    expect((await request.post(apiBaseUrl + "/api/extension/heartbeat", { data: {} })).status()).toBe(404);
    await post("plugins/install", { path: path.resolve("tests/e2e/fixtures/integrated-plugin") });
    const [workflow] = await (await request.get(apiBaseUrl + "/api/workflows")).json();
    expect(workflow.manifest.uiCapabilities).toEqual(["browser.integrated"]);
    expect(workflow.manifest.inputFields).toEqual([]);
    for (const legacy of [{ profileName: "other-account" }, { headless: true }]) {
      const rejected = await request.post(apiBaseUrl + "/api/runs", {
        data: { workflowId: "navoke.test.integrated", input: { file, ...legacy } }
      });
      expect(rejected.ok()).toBe(false);
      expect(await rejected.text()).toContain("shared sign-in");
    }
    const local = await post("runs", { workflowId: "navoke.test.integrated", input: { file, local: true } });
    await expect.poll(async () => {
      const { run } = await (await request.get(apiBaseUrl + "/api/runs/" + local.id)).json();
      return run.error || run.status;
    }, { timeout: 10000 }).toBe("completed");
    await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents()
      .filter(page => page.getURL().includes("local.navoke.invalid")).length)).toBe(0);
    const run = await post("runs", { workflowId: "navoke.test.integrated", input: { file } });
    const details = async () => (await request.get(apiBaseUrl + "/api/runs/" + run.id)).json();
    const status = async () => {
      const { run } = await details();
      return run.error || run.status;
    };
    await expect.poll(status, { timeout: 10000 }).toBe("waiting_manual");
    const visible = process.env.NAVOKE_TEST_WINDOW === "visible";
    expect(await notifications.evaluate(calls => calls.count)).toBe(visible ? 1 : 0);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(visible);
    await expect(address).toHaveValue("https://fixture.example/studio");
    await expect(address).toBeDisabled();
    const competing = await post("runs", { workflowId: "navoke.test.integrated", input: { file } });
    await expect.poll(async () => (await (await request.get(apiBaseUrl + "/api/runs/" + competing.id)).json()).run.error)
      .toContain("already has an active run");
    const sessions = await (await request.get(apiBaseUrl + "/api/lab/sessions")).json();
    expect(sessions).toHaveLength(1);
    const inspect = "lab/sessions/" + sessions[0].id + "/inspect";
    expect(sessions[0].mode).toBe("integrated");
    const inspection = await post(inspect);
    const guestScript = (script: string) => app.evaluate(async ({ webContents }, source) => {
      const studio = webContents.getAllWebContents().find(item => item.getURL().startsWith("https://fixture.example/studio"))!;
      return studio.executeJavaScript(source);
    }, script);
    await guestScript("document.querySelector('input').type='password'");
    const deniedInspection = await request.post(apiBaseUrl + "/api/" + inspect, { data: {} });
    expect(deniedInspection.ok()).toBe(false);
    expect((await (await request.get(apiBaseUrl + "/api/lab/sessions/" + sessions[0].id)).json()).artifacts)
      .toEqual(inspection.session.artifacts);
    await guestScript("document.querySelector('input').type='file'");
    const views = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length);
    await expect.poll(views).toBe(1);
    await click("Resume workflow");
    await expect(page.getByText("Workflow running · View only")).toBeVisible();
    await expect.poll(views).toBe(2);
    await click("Runs");
    await expect.poll(views).toBe(1);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0].getBounds().x)).toBeLessThan(0);
    // The outer Playwright test driver also sees guest dialogs. Prevent its
    // auto-dismiss from racing the workflow’s own Playwright connection.
    app.context().on("dialog", () => {});
    const nativeBoxes = await app.evaluateHandle(({ dialog }) => {
      const calls = { count: 0 };
      dialog.showMessageBox = async () => {
        calls.count++;
        return { response: 1, checkboxChecked: false };
      };
      return calls;
    });
    await guestScript("document.body.dataset.ready = 'yes'");
    await expect.poll(status, { timeout: 12000 }).toBe("completed");
    expect(await nativeBoxes.evaluate(calls => calls.count)).toBe(0);
    const { artifacts } = await details();
    expect(fs.readFileSync(artifacts.find((item: { kind: string }) => item.kind === "download").path, "utf8")).toBe("workflow transfer");
    await click("Browser");
    await expect(address).toHaveValue("https://fixture.example/");
    const next = await post("runs", { workflowId: "navoke.test.integrated", input: { file } });
    const nextStatus = async () => (await (await request.get(apiBaseUrl + "/api/runs/" + next.id)).json()).run.status;
    await expect.poll(nextStatus).toBe("waiting_manual");
    await post("runs/" + next.id + "/cancel");
    await expect.poll(nextStatus).toBe("cancelled");
    await expect(address).toHaveValue("https://fixture.example/");
    const crashed = await post("runs", { workflowId: "navoke.test.integrated", input: { file } });
    const crashStatus = async () => (await (await request.get(apiBaseUrl + "/api/runs/" + crashed.id)).json()).run.status;
    await expect.poll(crashStatus).toBe("waiting_manual");
    await app.evaluate(({ webContents }) => {
      webContents.getAllWebContents().find(item => item.getURL() === "https://fixture.example/studio")!.close();
    });
    await expect.poll(crashStatus).toBe("cancelled");
    await expect(address).toHaveValue("https://fixture.example/");

    await click("Workflow Lab");
    await expect(page.getByLabel("Browser", { exact: true })).toHaveCount(0);
    await page.getByLabel("Target URL in the integrated browser").fill("https://fixture.example/studio");
    const created = page.waitForResponse(response =>
      response.url() === apiBaseUrl + "/api/lab/sessions" && response.request().method() === "POST");
    await click("Start");
    const lab = await (await created).json();
    expect(lab.mode).toBe("integrated");
    const route = "lab/sessions/" + lab.id;
    await post(route + "/actions", { action: { kind: "hover", selector: "button" } });
    await post(route + "/actions", { action: { kind: "attach-file", selector: "input", filePaths: [file] } });
    expect(await guestScript("document.querySelector('input').files[0].name")).toBe("reference.txt");
    expect((await post(route + "/wait", { condition: { kind: "document-ready" } })).satisfied).toBe(true);
    expect((await post(route + "/inspect")).screenshotBase64).toBeTruthy();
    expect((await request.delete(apiBaseUrl + "/api/" + route)).ok()).toBeTruthy();
    await expect(address).toHaveValue("https://fixture.example/");
  } finally {
    await app.close();
  }
});
