import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "playwright-core";
export async function startTrace(context: BrowserContext, artifactDir: string): Promise<string> {
  const tracePath = path.join(artifactDir, "trace.zip");
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  return tracePath;
}

export async function stopTrace(context: BrowserContext, tracePath: string): Promise<void> {
  await context.tracing.stop({ path: tracePath });
}

export async function saveScreenshot(page: Page, artifactDir: string, name: string): Promise<string> {
  const screenshotPath = path.join(artifactDir, name);
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
  await page.screenshot({ path: screenshotPath, fullPage: true });
  return screenshotPath;
}

export function timeoutMinutes(minutes: number): number {
  return Math.max(1, minutes) * 60_000;
}
