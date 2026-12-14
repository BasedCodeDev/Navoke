const path = require("node:path");
module.exports.createWorkflows = sdk => {
  const z = sdk.schema.z;
  return [{
    manifest: {
      id: "navoke.test.integrated", title: "Integrated browser fixture",
      description: "Exercise a run-owned page.", category: "utility", version: "0.1.0",
      concurrency: 2, requiresBrowser: true, outputKinds: ["download"], inputFields: []
    },
    inputSchema: z.object({ file: z.string() }),
    outputSchema: z.object({ artifactIds: z.array(z.string()), summary: z.string() }),
    async run({ file }, ctx) {
      const lab = sdk.lab.forProject(ctx.paths.projectDir);
      const tab = await sdk.browser.acquireManagedPage({
        paths: ctx.paths, workflowId: "test", profileName: "navoke-integrated", exclusiveIntegrated: true, headless: true,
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
