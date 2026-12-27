const path = require("node:path");
module.exports.createWorkflows = sdk => {
  const z = sdk.schema.z;
  return [{
    manifest: {
      id: "navoke.test.integrated", title: "Integrated browser fixture",
      description: "Exercise a run-owned page.", category: "utility", version: "0.1.0",
      concurrency: 2, requiresBrowser: true, outputKinds: ["download"],
      uiCapabilities: ["browser.profile", "browser.integrated"],
      inputFields: [
        { name: "profileName", label: "Browser profile", type: "text" },
        { name: "headless", label: "Run headlessly", type: "checkbox" }
      ]
    },
    inputSchema: z.object({
      file: z.string(), local: z.boolean().optional(),
      profileName: z.string().default("default"), headless: z.boolean().default(true)
    }).strict(),
    outputSchema: z.object({ artifactIds: z.array(z.string()), summary: z.string() }),
    async run({ file, local, profileName, headless }, ctx) {
      if (profileName !== "navoke-integrated" || headless) throw Error("Expected integrated defaults");
      if (local) {
        const options = {
          roots: { files: path.dirname(file) }, html: "<title>Local fixture</title>",
          width: 320, height: 240, signal: ctx.signal
        };
        const probe = async name => {
          if (window.require || window.navoke || localStorage.getItem("owner")) throw Error("Shared context");
          localStorage.setItem("owner", name);
          const text = await (await fetch("/files/" + name)).text();
          if (text !== "workflow transfer") throw Error("Mount unavailable");
          const outside = await fetch("/files/..%2fsecret.txt");
          if (outside.ok) throw Error("Mount escape");
          if (await fetch("https://external.invalid/").then(() => true, () => false)) throw Error("External access");
          return localStorage.getItem("owner");
        };
        const name = path.basename(file);
        const results = await Promise.all([1, 2].map(() => sdk.browser.evaluateLocalPage(options, probe, name)));
        if (!results.every(result => result === name)) throw Error("Concurrent contexts collided");
        const controller = new AbortController();
        const waiting = sdk.browser.evaluateLocalPage({ ...options, signal: controller.signal },
          async () => new Promise(() => {}), null);
        setTimeout(() => controller.abort(new Error("fixture stop")), 200);
        await waiting.then(() => { throw Error("Expected cancellation"); }, error => {
          if (error.message !== "fixture stop") throw error;
        });
        return { artifactIds: [], summary: "Isolated" };
      }
      const lab = sdk.lab.forProject(ctx.paths.projectDir);
      const tab = await sdk.browser.acquireManagedPage({
        paths: ctx.paths, workflowId: "test", profileName, exclusiveIntegrated: true, headless,
        url: "https://fixture.example/studio", signal: ctx.signal, runId: ctx.runId
      });
      lab.attachManagedPage(tab);
      try {
        await tab.recoverVisible(async page => {
          await page.bringToFront();
          await ctx.waitForManualAction("Confirm tab", { sessionId: tab.id });
        });
        return await tab.execute(async page => {
          if (tab.headless || await page.evaluate(() => localStorage.getItem("fixture")) !== "ready") {
            throw new Error("Expected a visible page in the preview session");
          }
          // Keep the tab active until the test has switched to the Runs screen.
          await page.waitForFunction(() => document.body.dataset.ready === "yes", undefined, { timeout: 5000 });
          await page.locator("input").setInputFiles(file);
          await page.locator("button").hover();
          page.once("dialog", async dialog => {
            if (dialog.type() !== "confirm" || dialog.message() !== "Export fixture.txt?") {
              await dialog.dismiss();
              return;
            }
            await dialog.accept();
          });
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 5000 }),
            page.locator("text=/^Export$/").filter({ visible: true }).click()
          ]);
          const destination = path.join(ctx.artifactDir, "output.txt");
          await download.saveAs(destination);
          const artifact = await ctx.addArtifact({ name: "output.txt", path: destination, kind: "download", mimeType: "text/plain" });
          return { artifactIds: [artifact.id], summary: "Transferred" };
        });
      } finally {
        await tab.close();
        lab.detachManagedPage(tab.id);
      }
    }
  }];
};
