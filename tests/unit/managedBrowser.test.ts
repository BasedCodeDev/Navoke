import { EventEmitter } from "node:events";
import path from "node:path";
import type { Page } from "playwright-core";
import { describe, expect, it, vi } from "vitest";
import { ManagedBrowserManager, type ManagedPageOptions } from "../../src/main/automation/managedBrowser";
import type { RuntimePaths } from "../../src/main/runtime/types";
import { createWorkflowSdk } from "../../src/main/workflowSdk";

const options: ManagedPageOptions = {
  paths: { projectDir: path.resolve("project") } as RuntimePaths,
  workflowId: "plugin.test", url: "https://fixture.example/"
};

describe("integrated page ownership", () => {
  it("has no independent browser launcher or fallback", async () => {
    expect(createWorkflowSdk().browser).not.toHaveProperty("launchPersistentProfile");
    const manager = new ManagedBrowserManager();
    await expect(manager.acquire(options)).rejects.toThrow("desktop browser");
    await expect(manager.acquire({ ...options, backend: "integrated" })).rejects.toThrow("desktop browser");
  });

  it("does not silently open the shared session for standalone callers", async () => {
    const manager = new ManagedBrowserManager();
    manager.integrated = vi.fn();
    await expect(manager.acquire({ ...options, profileName: "client-a" })).rejects.toThrow("shared sign-in");
    await expect(manager.acquire({ ...options, headless: true })).rejects.toThrow("shared sign-in");
    const legacy = { ...options, backend: "playwright" } as unknown as ManagedPageOptions;
    await expect(manager.acquire(legacy)).rejects.toThrow("shared sign-in");
    await expect(manager.acquire({ ...options, signal: AbortSignal.abort() })).rejects.toThrow();
    expect(manager.integrated).not.toHaveBeenCalled();
  });

  it("forgets released tabs and restricts lookup and teardown to the owning project", async () => {
    const manager = new ManagedBrowserManager();
    manager.integrated = async ({ paths, workflowId }) => {
      const page = new EventEmitter() as unknown as Page;
      return {
        page, id: paths.projectDir, projectDir: paths.projectDir, workflowId, backend: "integrated",
        profileName: "navoke-integrated", closed: false, paused: false, headless: false,
        execute: operation => operation(page), recoverVisible: manual => manual(page), close: vi.fn()
      };
    };
    const first = await manager.acquire(options);
    const second = await manager.acquire({ ...options, paths: { ...options.paths, projectDir: path.resolve("other") } });
    expect(manager.get(first.id, first.projectDir)).toBe(first);
    expect(() => manager.get(first.id, second.projectDir)).toThrow("not available");
    await manager.closeProject(first.projectDir);
    expect(() => manager.get(first.id)).toThrow("not available");
    expect(manager.get(second.id)).toBe(second);
    (second.page as unknown as EventEmitter).emit("close");
    expect(() => manager.get(second.id)).toThrow("not available");
  });
});
