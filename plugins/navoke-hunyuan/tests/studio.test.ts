import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createWorkflows, STUDIO_SELECTORS } from "../src";
import { inspectGlb, isModelReady, manualActionReason, modelFailure, referenceViews, modelMetadata, requireCompletedPhases, abortableDelay } from "../src/studioHelpers";
import type { WorkflowContext, WorkflowSdk } from "../src/sdkTypes";

const temporary: string[] = [];
afterEach(() => { vi.useRealTimers(); for (const dir of temporary.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function glb(): Buffer {
  const json = JSON.stringify({ asset: { version: "2.0" }, meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ count: 3 }, { count: 3 }], materials: [{}], textures: [{ source: 0 }], images: [{ bufferView: 0 }],
    bufferViews: [{ buffer: 0, byteLength: 4 }], buffers: [{ byteLength: 4 }] });
  const size = Math.ceil(Buffer.byteLength(json) / 4) * 4;
  const buffer = Buffer.alloc(32 + size);
  buffer.write("glTF"); buffer.writeUInt32LE(2, 4); buffer.writeUInt32LE(buffer.length, 8);
  buffer.writeUInt32LE(size, 12); buffer.writeUInt32LE(0x4e4f534a, 16); buffer.fill(32, 20, 20 + size); buffer.write(json, 20);
  buffer.writeUInt32LE(4, 20 + size); buffer.writeUInt32LE(0x004e4942, 24 + size);
  return buffer;
}

function harness(settings: { failStage?: number; login?: boolean; abortStage?: number; invalidDownload?: boolean; interruptedSubmit?: boolean; staleStage?: number; interruptedStage?: number; neverReadyStage?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hunyuan-studio-")); temporary.push(dir);
  const frontImage = path.join(dir, "front.png"); const backImage = path.join(dir, "back.png");
  fs.writeFileSync(frontImage, "png"); fs.writeFileSync(backImage, "png");
  const controller = new AbortController();
  const artifacts: Array<{ id: string; name: string; metadata?: unknown }> = [];
  const actions: Array<{ kind: string; selector: string }> = [];
  const uploaded = new Set<string>();
  let stage = 0; let runningReads = 0; let login = false; let closed = false; let acquireOptions: any;
  const body = () => {
    if (login) return "Session expired. Sign in with Google";
    if (runningReads > 0) { runningReads--; return "Generating... 36% Assets Layer Property Generation Failed"; }
    if (settings.neverReadyStage === stage) return "Generating... 36%";
    if (settings.failStage === stage) return "Server is overloaded";
    return "Image to Geometry Vertex Count 3 Download Assets Layer Property Generation Failed";
  };
  const imageList = () => [...uploaded].map((_value, index) => ({ src: `https://example.com/ref_${String.fromCharCode(97 + index).repeat(32)}.png` }));
  const locator = (selector: string): any => ({
    filter() { return this; }, first() { return this; }, count: async () => 1, isVisible: async () => true,
    innerText: async () => selector === "body" ? body() : uploaded.has(selector) ? "image" : ["Front View", "Back View", "Left View", "Right View", "Top View"][Number(selector.match(/nth-child\((\d+)\)/)?.[1] || 2) - 2],
    evaluateAll: async () => imageList(), hover: async () => { actions.push({ kind: "hover", selector }); },
    click: async () => {
      actions.push({ kind: "click", selector });
      if (selector === STUDIO_SELECTORS.addViews) uploaded.clear();
      if (selector === STUDIO_SELECTORS.generate) {
        stage++; runningReads = settings.staleStage === stage ? 0 : 1;
        if (settings.abortStage === stage) controller.abort(new Error("cancel run"));
        if (settings.interruptedSubmit || settings.interruptedStage === stage) throw new Error("Browser disconnected during submission");
      }
      if (settings.login && selector === STUDIO_SELECTORS.retopology) login = true;
    },
    setInputFiles: async () => { uploaded.add(selector.replace(" input[type=file]", "")); actions.push({ kind: "attach-file", selector }); }
  });
  const page: any = { locator, url: () => "https://hy3d.tencent.ai/studio/creation/prop/geo", isClosed: () => closed,
    bringToFront: vi.fn(async () => undefined), screenshot: async ({ path: file }: any) => { fs.writeFileSync(file, "screenshot"); },
    waitForEvent: async () => ({ saveAs: async (file: string) => fs.writeFileSync(file, settings.invalidDownload ? Buffer.from("invalid") : glb()) }) };
  const browser = { id: "managed-page", page, paused: false, headless: true,
    execute: async (action: any) => { controller.signal.throwIfAborted(); return action(page); },
    recoverVisible: vi.fn(async (manual: any) => { await acquireOptions.beforeRestart(); await manual(page); await acquireOptions.afterRestart(page); }),
    close: vi.fn(async () => { closed = true; }) };
  const lab = { attachManagedPage: vi.fn(), inspect: async () => ({ inspection: { phase: stage } }), recordAction: vi.fn(),
    getSession: () => ({ actionLog: actions }), detachManagedPage: vi.fn() };
  const ctx: WorkflowContext = {
    paths: { projectDir: dir, browserProfilesDir: path.join(dir, "profiles") }, artifactDir: dir, runId: "run", signal: controller.signal,
    step: vi.fn(async () => undefined), event: vi.fn(async () => undefined), updateOutput: vi.fn(async () => undefined),
    isPauseRequested: () => false, pauseIfRequested: vi.fn(async () => undefined),
    addArtifact: vi.fn(async value => { const artifact = { id: `artifact-${artifacts.length}`, ...value }; artifacts.push(artifact); return artifact; }),
    waitForManualAction: vi.fn(async () => { login = false; }) };
  const sdk = { schema: { z }, browser: { acquireManagedPage: vi.fn(async options => { acquireOptions = options; return browser; }) }, lab: { forProject: () => lab } } as unknown as WorkflowSdk;
  return { workflow: createWorkflows(sdk)[0], ctx, browser, sdk, lab, artifacts, actions, input: { frontImage, backImage } };
}

describe("Studio evidence", () => {
  it("ignores sibling failures but rejects the active model's failure", () => {
    expect(modelFailure("Texture Painting 36% Assets Layer Property Generation Failed")).toBeNull();
    expect(modelFailure("Server is overloaded Assets Layer Property")).toMatch(/overloaded/);
    expect(isModelReady("Vertex Count 3 Download Assets Layer Property 99% Generation Failed")).toBe(true);
    expect(isModelReady("Vertex Count 3 Generating 99%")).toBe(false);
    expect(manualActionReason("Sign in with Google")).toMatch(/Sign in/);
    expect(manualActionReason("Welcome to Tencent HY 3D Global Start Using", "https://hy3d.tencent.ai/login?redirect_url=studio")).toMatch(/Sign in/);
    expect(manualActionReason("Image to Geometry", "https://hy3d.tencent.ai/studio/creation/prop/geo")).toBeNull();
    expect(manualActionReason("Verify you are human")).toMatch(/verification/);
  });
  it("validates GLB geometry and rejects corrupt chunks", () => {
    expect(inspectGlb(glb())).toMatchObject({ vertexCount: 3, triangleCount: 1, embeddedImages: 1 });
    expect(() => inspectGlb(Buffer.from("glTF"))).toThrow(/Invalid GLB/);
    const corrupt = glb(); corrupt.writeUInt32LE(0xfffffff0, 12);
    expect(() => inspectGlb(corrupt)).toThrow(/Invalid GLB/);
  });
  it("keeps optional axes in the correct slots", () => {
    expect(referenceViews({ frontImage: "a", backImage: "b", topImage: "t" }).map(view => view.slot)).toEqual([2, 3, 6]);
  });
  it("requires ordered completion evidence before claiming retopology in metadata", () => {
    const input = { frontImage: "front", backImage: "back", topology: "Quads" as const };
    for (const phases of [[], ["geometry", "texture"], ["retopology", "geometry", "texture"], ["geometry", "retopology"]]) {
      expect(() => modelMetadata(input, glb(), phases)).toThrow(/have not completed in order/);
    }
    expect(() => requireCompletedPhases(["geometry"], ["geometry", "retopology"])).toThrow();
    expect(modelMetadata(input, glb(), ["geometry", "retopology", "texture"])).toMatchObject({
      requestedGeometryFaces: 50000, triangleCount: 1, retopology: { type: "Quads", density: "Low", completed: true }
    });
  });
  it("aborts waits promptly", async () => {
    const controller = new AbortController(); const promise = abortableDelay(60_000, controller.signal);
    const rejected = expect(promise).rejects.toThrow("stop"); controller.abort(new Error("stop")); await rejected;
  });
});

describe("managed Studio pipeline", () => {
  it("defaults to headless profiles and validates inputs", () => {
    const { workflow } = harness();
    expect(workflow.inputSchema.parse({ frontImage: "a", backImage: "b" })).toMatchObject({ topology: "Quads", headless: true, profileName: "default" });
    for (const input of [{ frontImage: "a" }, { frontImage: "a", backImage: "b", profileName: "../other" }, { frontImage: "a", backImage: "b", exportFormat: "obj" }]) expect(workflow.inputSchema.safeParse(input).success).toBe(false);
  });
  it("rejects Original before browser acquisition, including direct workflow calls", async () => {
    const h = harness();
    expect(() => h.workflow.inputSchema.parse({ ...h.input, topology: "Original" })).toThrow(/Retopology is required/);
    await expect(h.workflow.run({ ...h.input, topology: "Original" } as any, h.ctx)).rejects.toThrow(/Retopology is required/);
    expect(h.sdk.browser.acquireManagedPage).not.toHaveBeenCalled();
    expect(h.workflow.manifest.inputFields.find(field => field.name === "topology")?.options?.map(option => option.value)).toEqual(["Quads", "Triangles"]);
  });
  it.each(["Quads", "Triangles"] as const)("runs %s with validated artifacts and owned-page cleanup", async topology => {
    const h = harness();
    const result = await h.workflow.run(h.workflow.inputSchema.parse({ ...h.input, topology }), h.ctx) as { artifactIds: string[] };
    expect(h.actions.filter(a => a.selector === STUDIO_SELECTORS.generate)).toHaveLength(3);
    expect(h.actions.filter(a => a.kind === "attach-file")).toHaveLength(4);
    const pipeline = h.actions.filter(a => [STUDIO_SELECTORS.generate, STUDIO_SELECTORS.retopology, STUDIO_SELECTORS.topology(topology), STUDIO_SELECTORS.low, STUDIO_SELECTORS.texture].includes(a.selector));
    expect(STUDIO_SELECTORS.low).toBe("text=/^Low$/");
    expect(pipeline.map(a => a.selector)).toEqual([STUDIO_SELECTORS.generate, STUDIO_SELECTORS.retopology, STUDIO_SELECTORS.topology(topology), STUDIO_SELECTORS.low, STUDIO_SELECTORS.generate, STUDIO_SELECTORS.texture, STUDIO_SELECTORS.generate]);
    expect(result).toMatchObject({ checkpoint: { completedPhases: ["geometry", "retopology", "texture"] } });
    expect(h.sdk.browser.acquireManagedPage).toHaveBeenCalledWith(expect.objectContaining({ workflowId: "navoke.hunyuan", headless: true, profileName: "default" }));
    expect(h.artifacts.find(a => a.name === "prop.glb")?.metadata).toMatchObject({ topology, triangleCount: 1, retopology: { type: topology, density: "Low", completed: true } });
    expect(h.artifacts.map(a => a.name)).toEqual(expect.arrayContaining(["model-manifest.json", "workflow-lab-session.json", "lab-before-25.json", "lab-running-75.json"]));
    expect(result.artifactIds).toEqual(h.artifacts.map(a => a.id));
    expect(h.browser.close).toHaveBeenCalledOnce();
  });
  it("uploads all five views again after retopology", async () => {
    const h = harness();
    await h.workflow.run(h.workflow.inputSchema.parse({ ...h.input, leftImage: h.input.frontImage, rightImage: h.input.frontImage, topImage: h.input.frontImage }), h.ctx);
    expect(h.actions.filter(a => a.kind === "attach-file")).toHaveLength(10);
    expect(h.artifacts.find(a => a.name === "prop.glb")?.metadata).toMatchObject({ leftImage: h.input.frontImage, topImage: h.input.frontImage });
  });
  it.each([{ staleStage: 2 }, { neverReadyStage: 2 }])("does not advance past unconfirmed retopology on %j", async settings => {
    vi.useFakeTimers();
    const h = harness(settings);
    const result = h.workflow.run(h.workflow.inputSchema.parse(h.input), h.ctx);
    const rejected = expect(result).rejects.toThrow(/Timed out.*retopology/);
    await vi.runAllTimersAsync();
    await rejected;
    expect(h.actions.some(action => action.selector === STUDIO_SELECTORS.texture)).toBe(false);
    expect(h.artifacts.some(artifact => artifact.name === "prop.glb")).toBe(false);
    expect(h.actions.filter(action => action.selector === STUDIO_SELECTORS.generate)).toHaveLength(2);
  });
  it("restores visible login between stages without repeating geometry", async () => {
    const h = harness({ login: true });
    await h.workflow.run(h.workflow.inputSchema.parse(h.input), h.ctx);
    expect(h.browser.recoverVisible).toHaveBeenCalledOnce();
    expect(h.ctx.waitForManualAction).toHaveBeenCalledTimes(2);
    expect(h.actions.filter(a => a.selector === STUDIO_SELECTORS.generate)).toHaveLength(3);
  });
  it.each([{ failStage: 2 }, { abortStage: 2 }, { invalidDownload: true }, { interruptedSubmit: true }, { interruptedStage: 2 }])("preserves diagnostics on %j", async settings => {
    const h = harness(settings);
    await expect(h.workflow.run(h.workflow.inputSchema.parse(h.input), h.ctx)).rejects.toThrow();
    expect(h.artifacts.map(a => a.name)).toEqual(expect.arrayContaining(["last-ui-state.json", "workflow-lab-session.json"]));
    expect(h.artifacts.some(a => a.name === "prop.glb")).toBe(false);
    expect(h.browser.close).toHaveBeenCalledOnce();
    if (settings.failStage === 2 || settings.abortStage === 2 || settings.interruptedStage === 2) {
      expect(h.actions.some(action => action.selector === STUDIO_SELECTORS.texture)).toBe(false);
      expect(h.actions.filter(action => action.selector === STUDIO_SELECTORS.generate)).toHaveLength(2);
    }
    if (settings.interruptedSubmit) {
      expect(h.actions.filter(a => a.selector === STUDIO_SELECTORS.generate)).toHaveLength(1);
      expect(h.ctx.updateOutput).toHaveBeenLastCalledWith(expect.objectContaining({ checkpoint: expect.objectContaining({ submission: "submitting" }) }));
    }
  });
});
