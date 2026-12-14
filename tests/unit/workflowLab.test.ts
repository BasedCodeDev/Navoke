import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { launchPersistentProfile } from "../../src/main/automation/browserHarness";
import { WorkflowLab } from "../../src/main/lab/workflowLab";
import { createRuntimePaths } from "../../src/main/runtime/paths";

vi.mock("../../src/main/automation/browserHarness", () => ({
  launchPersistentProfile: vi.fn()
}));

let tempDir = "";

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "workflow-lab-test-"));
  vi.mocked(launchPersistentProfile).mockReset();
});

afterEach(() => {
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("WorkflowLab", () => {
  it("uses the default Workflow Lab owner profile for Playwright sessions", async () => {
    vi.mocked(launchPersistentProfile).mockResolvedValue(createMockContext() as any);
    const paths = createRuntimePaths(path.join(tempDir, "app-data"));
    const lab = new WorkflowLab(paths);

    const session = await lab.createSession({ mode: "playwright", targetUrl: "https://example.test/" });

    expect(launchPersistentProfile).toHaveBeenCalledWith(expect.objectContaining({
      paths,
      workflowId: "workflow-lab",
      profileName: "lab"
    }));
    expect(session).toMatchObject({
      mode: "playwright",
      profileWorkflowId: "workflow-lab",
      profileName: "lab",
      targetUrl: "https://example.test/"
    });
  });

  it("can share a custom owner profile for Playwright calibration", async () => {
    vi.mocked(launchPersistentProfile).mockResolvedValue(createMockContext() as any);
    const paths = createRuntimePaths(path.join(tempDir, "app-data"));
    const lab = new WorkflowLab(paths);

    const session = await lab.createSession({
      mode: "playwright",
      targetUrl: "https://example.test/",
      profileWorkflowId: "custom-plugin"
    });

    expect(launchPersistentProfile).toHaveBeenCalledWith(expect.objectContaining({
      paths,
      workflowId: "custom-plugin",
      profileName: "default"
    }));
    expect(session).toMatchObject({
      mode: "playwright",
      profileWorkflowId: "custom-plugin",
      profileName: "default"
    });
  });

});

function createMockContext() {
  const page = {
    goto: vi.fn(async () => undefined),
    url: vi.fn(() => "https://example.test/"),
    title: vi.fn(async () => "Example"),
    setDefaultTimeout: vi.fn(), close: vi.fn(async () => undefined)
  };
  return {
    tracing: { start: vi.fn(), startChunk: vi.fn() }, close: vi.fn(async () => undefined),
    pages: vi.fn(() => [page]),
    newPage: vi.fn(async () => page)
  };
}
