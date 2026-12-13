import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import { archive } from "../helpers/githubArchive";

const repoRoot = path.resolve(__dirname, "../..");
const fixture = path.join(__dirname, "fixtures", "cli-visible-plugin");
const manifest = JSON.parse(fs.readFileSync(path.join(fixture, "plugin.json"), "utf8"));
const entrypoint = fs.readFileSync(path.join(fixture, manifest.entrypoint), "utf8");

// Replace only the remote service. Navoke still downloads and validates a real ZIP.
async function publish(app: ElectronApplication, version: string, sha: string) {
  const zip = archive([
    ["plugin.json", JSON.stringify({ ...manifest, version })],
    [manifest.entrypoint, entrypoint.replace(manifest.version, version)]
  ]).toString("base64");
  await app.evaluate((_, { sha, zip }) => {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url === "https://api.github.com/repos/example/tool/git/ref/heads/main") {
        return Response.json({ object: { sha } });
      }
      if (url === "https://codeload.github.com/example/tool/zip/" + sha) {
        return new Response(Buffer.from(zip, "base64"));
      }
      return original(input, init);
    };
  }, { sha, zip });
}

test("GitHub review pins the approved plugin and supports updates and rollback", async ({ request }, testInfo) => {
  const project = testInfo.outputPath("project");
  fs.mkdirSync(project, { recursive: true });
  const app = await electron.launch({
    args: [path.join(repoRoot, "dist/main/main.js")],
    cwd: repoRoot,
    env: { ...process.env, NAVOKE_USER_DATA_DIR: testInfo.outputPath("profile") }
  });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    const { apiBaseUrl } = await page.evaluate(async (dir) => {
      await window.navoke.dismissFirstRunAgentSetup();
      await window.navoke.dismissFirstRunBrowserExtensionSetup();
      return window.navoke.openProject(dir);
    }, project);
    await page.reload();
    const workflows = async () => (await request.get(apiBaseUrl + "/api/workflows")).json();
    const url = "https://github.com/example/tool";
    await publish(app, "0.1.0", "a".repeat(40));
    for (const origin of ["https://example.org", "null"]) {
      const response = await request.post(apiBaseUrl + "/api/plugins/github/preview", {
        headers: { Origin: origin }, data: { url }
      });
      expect(response.status()).toBe(403);
    }
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("Plugins");
    await page.getByLabel("GitHub repository URL or local plugin folder").fill(url);
    await click("Review plugin");
    const review = page.getByRole("dialog", { name: "Review GitHub plugin" });
    await expect(review).toContainText("a".repeat(40));
    await click("Cancel");
    expect(await workflows()).toEqual([]);

    await click("Review plugin");
    await expect(review).toContainText("0.1.0");
    await publish(app, "0.1.1", "b".repeat(40));
    await click("Install plugin");
    const assertVersion = async (version: string) => {
      await expect.poll(workflows).toMatchObject([{ plugin: { id: manifest.id, version } }]);
    };
    await assertVersion("0.1.0");
    await click("Check for updates");
    await expect(review).toContainText("0.1.1");
    await click("Replace plugin");
    await assertVersion("0.1.1");
    await click("Roll back to 0.1.0");
    await assertVersion("0.1.0");
  } finally {
    await app.close();
  }
});
