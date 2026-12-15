import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserContext } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManagedBrowserManager, type ManagedPageOptions } from "../../src/main/automation/managedBrowser";
import { createRuntimePaths } from "../../src/main/runtime/paths";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup(); });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "managed-browser-"));
  const contexts: ReturnType<typeof context>[] = [];
  const launch = vi.fn(async () => { const next = context(); contexts.push(next); return next as unknown as BrowserContext; });
  const manager = new ManagedBrowserManager(launch);
  const paths = createRuntimePaths(directory);
  const options: ManagedPageOptions = { paths, workflowId: "example.plugin", profileName: "default", headless: true, url: "https://example.test/" };
  cleanups.push(async () => { await manager.closeProject(paths.projectDir); fs.rmSync(directory, { recursive: true, force: true }); });
  return { manager, options, contexts, launch, directory };
}
function context() {
  const pages: ReturnType<typeof page>[] = [];
  return {
    pages: () => pages,
    newPage: vi.fn(async () => { const next = page(); pages.push(next); return next; }),
    close: vi.fn(async () => { for (const item of pages) await item.close(); }),
    tracing: { start: vi.fn(), startChunk: vi.fn(), stopChunk: vi.fn(async ({ path: file }: { path: string }) => fs.writeFileSync(file, "trace")) }
  };
}
function page() {
  let url = "about:blank";
  let closed = false;
  return {
    url: () => url, goto: vi.fn(async (next: string) => { url = next; }),
    close: vi.fn(async () => { closed = true; }), isClosed: () => closed,
    setDefaultTimeout: vi.fn(), evaluate: vi.fn(async () => ({ selected: "asset-1" })),
    addInitScript: vi.fn(), bringToFront: vi.fn()
  };
}

describe("managed persistent browsers", () => {
  it("never launches a standalone browser when integrated acquisition is unavailable", async () => {
    const f = fixture();
    const input = { ...f.options, profileName: "navoke-integrated" };
    await expect(f.manager.acquire(input)).rejects.toThrow("desktop browser");
    await expect(f.manager.acquire({ ...f.options, backend: "integrated" })).rejects.toThrow("desktop browser");
    expect(f.launch).not.toHaveBeenCalled();
    await f.manager.acquire({ ...input, backend: "playwright" });
    expect(f.launch).toHaveBeenCalledOnce();
  });
  it("shares one context across three pages, isolates other profiles, and cancels only the owned page", async () => {
    const f = fixture(); const cancel = new AbortController();
    const [a, b, c] = await Promise.all([f.manager.acquire({ ...f.options, signal: cancel.signal }), f.manager.acquire(f.options), f.manager.acquire(f.options)]);
    expect(f.launch).toHaveBeenCalledTimes(1);
    expect(new Set([a.page, b.page, c.page]).size).toBe(3);
    const other = await f.manager.acquire({ ...f.options, profileName: "other" });
    expect(f.launch).toHaveBeenCalledTimes(2);
    cancel.abort(); await a.close();
    expect(a.page.isClosed()).toBe(true); expect(b.page.isClosed()).toBe(false);
    expect(f.contexts[0].close).not.toHaveBeenCalled();
    await b.close(); await c.close();
    expect(f.contexts[0].close).toHaveBeenCalledOnce();
    expect(other.page.isClosed()).toBe(false);
  });
  it("coalesces visible recovery, blocks all page operations, and returns an unused cohort to headless", async () => {
    const f = fixture(); const manual = deferred(); const entered = deferred();
    const restored = vi.fn();
    const a = await f.manager.acquire({ ...f.options, afterRestart: restored });
    const b = await f.manager.acquire({ ...f.options, afterRestart: restored });
    const recover = a.recoverVisible(async () => { entered.resolve(); await manual.promise; });
    const duplicate = b.recoverVisible(async () => { throw new Error("Must not prompt twice"); });
    await entered.promise;
    expect(a.headless).toBe(false); expect(b.paused).toBe(true);
    const operation = vi.fn(async () => undefined); const pending = b.execute(operation);
    expect(operation).not.toHaveBeenCalled();
    manual.resolve(); await Promise.all([recover, duplicate, pending]);
    expect(restored).toHaveBeenCalledTimes(2); expect(a.headless).toBe(true);
    expect(f.launch.mock.calls.map(call => (call as unknown as [ManagedPageOptions])[0].headless)).toEqual([true, false, true]);
    expect(f.contexts[1].pages()[0].addInitScript).toHaveBeenCalled();
  });
  it("keeps an active cohort visible and queues new headless runs until it finishes", async () => {
    const f = fixture(); const a = await f.manager.acquire({ ...f.options, hasWork: () => true });
    await a.recoverVisible(async () => undefined);
    expect(a.headless).toBe(false);
    const cancel = new AbortController();
    const pending = f.manager.acquire({ ...f.options, signal: cancel.signal });
    const rejected = expect(pending).rejects.toThrow(); cancel.abort(); await rejected;
    await a.close();
    const next = await f.manager.acquire(f.options);
    expect(next.headless).toBe(true);
  });
  it("stops the cohort after failed model restoration without executing queued actions", async () => {
    const f = fixture();
    const a = await f.manager.acquire({ ...f.options, hasWork: () => true, afterRestart: async () => { throw new Error("Model not restored"); } });
    const b = await f.manager.acquire(f.options);
    await expect(a.recoverVisible(async () => undefined)).rejects.toThrow("Model not restored");
    const operation = vi.fn(); await expect(b.execute(operation)).rejects.toThrow("Model not restored");
    expect(operation).not.toHaveBeenCalled();
  });
  it("delivers shared trace segments to each run and releases the context even if artifact registration fails", async () => {
    const f = fixture(); const onTrace = vi.fn();
    const a = await f.manager.acquire({ ...f.options, artifactDir: path.join(f.directory, "a"), onTrace });
    const b = await f.manager.acquire({ ...f.options, artifactDir: path.join(f.directory, "b"), onTrace });
    await a.close();
    expect(fs.readdirSync(path.join(f.directory, "b"))).toHaveLength(1);
    onTrace.mockRejectedValueOnce(new Error("Store unavailable"));
    await expect(b.close()).rejects.toThrow("Store unavailable");
    expect(f.contexts[0].close).toHaveBeenCalledOnce();
    expect(() => f.manager.get(b.id)).toThrow();
    await f.manager.acquire(f.options);
    expect(f.launch).toHaveBeenCalledTimes(2);
  });
  it("closes an empty context after page creation fails", async () => {
    const f = fixture();
    f.launch.mockImplementationOnce(async () => {
      const broken = context(); broken.newPage.mockRejectedValueOnce(new Error("Page failed"));
      f.contexts.push(broken); return broken as unknown as BrowserContext;
    });
    await expect(f.manager.acquire(f.options)).rejects.toThrow("Page failed");
    expect(f.contexts[0].close).toHaveBeenCalledOnce();
    await f.manager.acquire(f.options); expect(f.launch).toHaveBeenCalledTimes(2);
  });
});
