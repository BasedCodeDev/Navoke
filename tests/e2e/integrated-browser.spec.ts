import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";

test("integrated browser isolates guests, transfers files and reuses only uncleared site data", async ({}, info) => {
  const project = info.outputPath("project");
  const upload = info.outputPath("input.txt");
  const download = info.outputPath("result.txt");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(upload, "test upload");
  let app!: ElectronApplication;
  async function launch() {
    app = await electron.launch({
      args: [path.resolve("dist/main/main.js"), "--no-workflow-plugins"],
      env: { ...process.env, NAVOKE_USER_DATA_DIR: info.outputPath("profile") }
    });
    const page = await app.firstWindow();
    await page.evaluate(async dir => {
      await window.navoke.dismissFirstRunAgentSetup();
      await window.navoke.dismissFirstRunBrowserExtensionSetup();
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
  const file = info.outputPath("reference.txt");
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(file, "workflow transfer");
  const app = await electron.launch({
    args: [path.resolve("dist/main/main.js")],
    env: { ...process.env, NAVOKE_USER_DATA_DIR: info.outputPath("profile") }
  });
  try {
    const page = await app.firstWindow();
    const { apiBaseUrl } = await page.evaluate(async dir => {
      await window.navoke.dismissFirstRunAgentSetup();
      await window.navoke.dismissFirstRunBrowserExtensionSetup();
      return window.navoke.openProject(dir);
    }, project);
    await page.reload();
    await app.evaluate(({ session }) => {
      session.fromPartition("persist:navoke-browser").protocol.handle("https", req => new Response(
        req.url.endsWith("/studio") ? `
          <title>Studio</title><input type="file"><button>Export</button>
          <script>document.querySelector('button').onclick = () => {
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
    await post("plugins/install", { path: path.resolve("tests/e2e/fixtures/integrated-plugin") });
    const run = await post("runs", { workflowId: "navoke.test.integrated", input: { file } });
    const details = async () => (await request.get(apiBaseUrl + "/api/runs/" + run.id)).json();
    const status = async () => {
      const { run } = await details();
      return run.error || run.status;
    };
    await expect.poll(status, { timeout: 10000 }).toBe("waiting_manual");
    await expect(address).toHaveValue("https://fixture.example/studio");
    await expect(address).toBeDisabled();
    const sessions = await (await request.get(apiBaseUrl + "/api/lab/sessions")).json();
    expect(sessions).toHaveLength(1);
    await post("lab/sessions/" + sessions[0].id + "/inspect");
    await post("runs/" + run.id + "/resume");
    await expect.poll(status, { timeout: 12000 }).toBe("completed");
    const { artifacts } = await details();
    expect(fs.readFileSync(artifacts.find((item: { kind: string }) => item.kind === "download").path, "utf8")).toBe("workflow transfer");
    await expect(address).toHaveValue("https://fixture.example/");
  } finally {
    await app.close();
  }
});
