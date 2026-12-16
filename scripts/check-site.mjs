import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview } from "vite";

const server = await preview({
  configFile: "website/vite.config.ts",
  preview: { host: "127.0.0.1", port: 0 }
});
const url = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({ channel: "chromium" });
  for (const width of [1440, 375]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      isMobile: width === 375,
      hasTouch: width === 375,
      reducedMotion: "reduce"
    });
    page.setDefaultTimeout(8000);
    await page.goto(url);
    const releases = "https://github.com/BasedCodeDev/Navoke/releases";
    const notes = await page.locator('#top a[href*="/releases/tag/"]').getAttribute("href");
    const version = notes.split("/v").pop();
    assert.match(version, /^\d+\.\d+\.\d+$/);
    const base = `${releases}/download/v${version}/Navoke-Setup-${version}`;
    const installers = [`${base}-linux-x64.run`, `${base}-x64.exe`];

    for (const section of ["#top", "#download"]) {
      if (section === "#download") {
        await page.locator('header a[href="#download"]').click();
        await page.waitForURL(url + "#download");
      }
      const links = page.locator(`${section} a[href*="/releases/download/"]`);
      const targets = await links.evaluateAll(anchors => anchors.map(a => a.href));
      assert.deepEqual(targets.sort(), [...installers, ...installers.map(href => href + ".sha256")].sort());
      for (const link of await links.all()) {
        // Check hit testing without downloading assets or requiring a public release.
        await link.click({ trial: true });
      }
    }

    await page.locator("header .plugins-link").click();
    await page.waitForURL(url + "plugins/");
    assert.equal(await page.locator(".plugin-actions").count(), 3);
    await page.locator('header a[href="../#download"]').click();
    await page.waitForURL(url + "#download");
    await page.close();
    console.log(`Download links and plugin navigation passed at ${width}px`);
  }
} finally {
  await browser?.close();
  await server.close();
}
