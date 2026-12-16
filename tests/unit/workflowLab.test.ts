import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import type { Page } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { managedBrowsers } from "../../src/main/automation/managedBrowser";
import { WorkflowLab } from "../../src/main/lab/workflowLab";
import { createRuntimePaths } from "../../src/main/runtime/paths";

const targetUrl = "https://fixture.example/studio";
let project: string;
let lab: WorkflowLab;

beforeEach(() => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), "workflow-lab-"));
  lab = new WorkflowLab(createRuntimePaths(project));
  managedBrowsers.integrated = async ({ workflowId, url }) => {
    const page = Object.assign(new EventEmitter(), { url: () => url, title: async () => "Studio" }) as unknown as Page;
    return {
      id: "lab", page, workflowId, projectDir: project, backend: "integrated", profileName: "navoke-integrated",
      closed: false, paused: false, headless: false, close: vi.fn(),
      execute: operation => operation(page), recoverVisible: manual => manual(page)
    };
  };
});

afterEach(async () => {
  await lab.closeAll();
  managedBrowsers.integrated = undefined;
  fs.rmSync(project, { recursive: true, force: true });
});

describe("integrated Workflow Lab", () => {
  it("opens an integrated session by default and notices when its tab closes", async () => {
    const session = await lab.createSession({ targetUrl });
    expect(session).toMatchObject({ mode: "integrated", title: "Studio", profileName: "navoke-integrated" });
    const { page } = lab.managedPage(session.id);
    (page as unknown as EventEmitter).emit("close");
    expect(lab.getSession(session.id).status).toBe("closed");
  });

  it("recognizes the integrated session requested by older inspection plugins", async () => {
    const session = await lab.createSession({
      mode: "playwright", profileName: "navoke-integrated", profileWorkflowId: "vendor.example", headless: false, targetUrl
    });
    expect(session).toMatchObject({ mode: "integrated", profileWorkflowId: "vendor.example" });
    expect((await lab.closeSession(session.id)).status).toBe("closed");
  });

  it("rejects standalone mode, named accounts, headless sessions and invalid owners", async () => {
    await expect(lab.createSession({ mode: "playwright", targetUrl })).rejects.toThrow("integrated mode");
    await expect(lab.createSession({ profileName: "account", targetUrl })).rejects.toThrow("shared sign-in");
    await expect(lab.createSession({ headless: true, targetUrl })).rejects.toThrow("shared sign-in");
    await expect(lab.createSession({ profileWorkflowId: "../other", targetUrl })).rejects.toThrow("workflow ID");
    await expect(lab.createSession({})).rejects.toThrow("target URL");
    expect(lab.listSessions()).toEqual([]);
  });
});
