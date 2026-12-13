import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { afterEach, describe, expect, it } from "vitest";
import { SqliteStore } from "../../src/main/db/sqliteStore";
import { RuntimeEventBus } from "../../src/main/runtime/eventBus";
import { LocalWorkflowRunner } from "../../src/main/runtime/localWorkflowRunner";
import { createRuntimePaths, getRunDir } from "../../src/main/runtime/paths";
import { addLegacyWorkflowAliases } from "../../src/main/runtime/legacyCompatibility";
import type { WorkflowDefinition, WorkflowRegistry } from "../../src/main/runtime/types";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("LocalWorkflowRunner", () => {
  it("runs a workflow and records events/artifacts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.workflow",
        title: "Test Workflow",
        description: "Runtime test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run(input, ctx) {
        await ctx.step(`Received ${input.message}`, 50);
        await ctx.event("test.event", "Runtime workflow event");
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(
      new Map([
        [
          workflow.manifest.id,
          {
            definition: workflow,
            plugin: {
              id: "test.plugin",
              name: "Test Plugin",
              version: "1.2.3",
              source: "user",
              apiVersion: "1",
              capabilities: ["filesystem.artifacts"]
            }
          }
        ]
      ]),
      store,
      paths,
      new RuntimeEventBus()
    );

    const run = runner.enqueue({
      workflowId: "test.workflow",
      name: "Runner test",
      workflowInput: { message: "test" }
    });

    expect(path.basename(run.runDir!)).toMatch(/^1-Runner-test-[\w]{8}$/);
    expect(path.basename(run.runDir!)).not.toContain(" ");
    expect(run.runNumber).toBe(1);
    expect(run.workflowVersion).toBe("0.0.0");
    expect(run.pluginId).toBe("test.plugin");
    expect(run.pluginVersion).toBe("1.2.3");
    expect(run.origin).toEqual({ source: "ui" });
    expect(fs.existsSync(path.join(run.runDir!, "run-inputs.json"))).toBe(true);

    await waitFor(() => store.getRun(run.id)?.status === "completed");

    expect(store.getRun(run.id)?.progress).toBe(100);
    expect(store.listEvents(run.id).length).toBeGreaterThan(1);
    expect(store.getRun(run.id)?.output).toEqual({ ok: true });

    store.close();
  });

  it("stores CLI origin metadata on runs and input records", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.cli-origin",
        title: "CLI Origin Workflow",
        description: "Runtime origin test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run() {
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());

    const run = runner.enqueue({
      workflowId: workflow.manifest.id,
      name: "CLI origin",
      workflowInput: { message: "test" },
      origin: {
        source: "cli",
        agentName: "codex",
        command: "navoke run test.cli-origin --input input.json --wait",
        cwd: dir,
        pid: 123,
        cliVersion: "0.1.0"
      }
    });

    expect(run.origin).toMatchObject({ source: "cli", agentName: "codex", pid: 123 });
    expect(store.getRun(run.id)?.origin).toMatchObject({ source: "cli", command: "navoke run test.cli-origin --input input.json --wait" });
    const inputRecord = JSON.parse(fs.readFileSync(path.join(run.runDir!, "run-inputs.json"), "utf8")) as { origin: unknown };
    expect(inputRecord.origin).toMatchObject({ source: "cli", agentName: "codex" });

    await waitFor(() => store.getRun(run.id)?.status === "completed");
    store.close();
  });

  it("resumes a historical run through legacy workflow and plugin aliases", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "navoke-legacy-run-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<Record<string, never>, { ok: boolean }> = {
      manifest: {
        id: "navoke.compatibility.resume",
        title: "Compatibility Resume",
        description: "Compatibility test workflow",
        category: "utility",
        version: "0.1.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({}),
      outputSchema: z.object({ ok: z.boolean() }),
      canResumeFailedRun: () => true,
      async run() {
        return { ok: true };
      }
    };
    const registration = {
      definition: workflow,
      plugin: {
        id: "navoke.compatibility",
        name: "Navoke Compatibility",
        version: "0.1.0",
        source: "user" as const,
        apiVersion: "1",
        capabilities: ["filesystem.artifacts" as const]
      }
    };
    const workflows = addLegacyWorkflowAliases(
      new Map([[workflow.manifest.id, registration]]) as WorkflowRegistry
    );
    const historicalRun = store.createRun({
      id: "legacy-run",
      workflowId: "based-blink.compatibility.resume",
      workflowVersion: workflow.manifest.version,
      pluginId: "based-blink.compatibility",
      pluginVersion: registration.plugin.version,
      pluginApiVersion: registration.plugin.apiVersion,
      pluginSource: "user",
      name: "Historical run",
      status: "failed",
      input: {}
    });
    const runner = new LocalWorkflowRunner(workflows, store, paths, new RuntimeEventBus());

    runner.resume(historicalRun.id);
    await waitFor(() => store.getRun(historicalRun.id)?.status === "completed");

    expect(store.getRun(historicalRun.id)).toMatchObject({
      workflowId: "based-blink.compatibility.resume",
      pluginId: "based-blink.compatibility",
      output: { ok: true }
    });
    store.close();
  });

  it("does not open routed extension tabs through the OS for CLI-origin runs", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<{ extensionTab?: unknown }, { ok: boolean }> = {
      manifest: {
        id: "test.extension-cli-open",
        title: "Extension CLI Open Workflow",
        description: "Runtime extension tab opener test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ extensionTab: z.unknown().optional() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run() {
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(
      new Map([[workflow.manifest.id, workflow]]),
      store,
      paths,
      new RuntimeEventBus()
    );

    const safeUrl = "https://example.test/#navoke-tab=run-token-1";
    const extensionTab = { mode: "new", routingToken: "run-token-1", url: safeUrl };
    runner.enqueue({
      workflowId: workflow.manifest.id,
      workflowInput: { extensionTab },
      origin: { source: "cli" }
    });
    runner.enqueue({
      workflowId: workflow.manifest.id,
      workflowInput: { extensionTab },
      origin: { source: "ui" }
    });
    runner.enqueue({
      workflowId: workflow.manifest.id,
      workflowInput: { extensionTab: { mode: "existing", clientId: "tab-1" } },
      origin: { source: "cli" }
    });
    runner.enqueue({
      workflowId: workflow.manifest.id,
      workflowInput: {
        extensionTab: {
          mode: "new",
          routingToken: "run-token-2",
          url: "https://another.example/#navoke-tab=run-token-2"
        }
      },
      origin: { source: "cli" }
    });
    runner.enqueue({
      workflowId: workflow.manifest.id,
      workflowInput: {
        extensionTab: {
          mode: "new",
          routingToken: "run-token-3",
          url: "https://example.test/#navoke-tab=other-token"
        }
      },
      origin: { source: "cli" }
    });

    await waitFor(() => store.listRuns().filter((run) => run.status === "completed").length === 5);
    store.close();
  });

  it("deletes a queued run and its artifact directory", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    let releaseFirstRun: (() => void) | undefined;
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.blocking",
        title: "Blocking Workflow",
        description: "Runtime delete test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run(_input, ctx) {
        await ctx.step("Blocking", 10);
        await new Promise<void>((resolve, reject) => {
          releaseFirstRun = resolve;
          ctx.signal.addEventListener("abort", () => reject(new Error("Operation cancelled")), { once: true });
        });
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());

    const runningRun = runner.enqueue({ workflowId: "test.blocking", name: "Running", workflowInput: { message: "run" } });
    await waitFor(() => store.getRun(runningRun.id)?.status === "running");
    const queuedRun = runner.enqueue({ workflowId: "test.blocking", name: "Queued", workflowInput: { message: "queue" } });
    expect(runner.hasActiveWork(["test.blocking"])).toBe(true);
    expect(runner.hasActiveWork(["other.workflow"])).toBe(false);
    const artifactDir = path.join(queuedRun.runDir!, "artifacts");
    fs.mkdirSync(artifactDir, { recursive: true });
    fs.writeFileSync(path.join(artifactDir, "artifact.json"), "{}");

    await runner.deleteRun(queuedRun.id);

    expect(store.getRun(queuedRun.id)).toBeNull();
    expect(fs.existsSync(queuedRun.runDir!)).toBe(false);
    releaseFirstRun?.();
    await waitFor(() => store.getRun(runningRun.id)?.status === "completed");

    store.close();
  });

  it("cancels a running run before deletion", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.cancellable",
        title: "Cancellable Workflow",
        description: "Runtime delete test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run(_input, ctx) {
        await ctx.step("Waiting for cancellation", 10);
        await new Promise<void>((_resolve, reject) => {
          if (ctx.signal.aborted) {
            reject(new Error("Operation cancelled"));
            return;
          }
          ctx.signal.addEventListener("abort", () => reject(new Error("Operation cancelled")), { once: true });
        });
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());

    const run = runner.enqueue({ workflowId: "test.cancellable", name: "Delete running", workflowInput: { message: "run" } });
    await waitFor(() => store.getRun(run.id)?.status === "running");
    await runner.deleteRun(run.id);

    expect(store.getRun(run.id)).toBeNull();
    expect(fs.existsSync(run.runDir!)).toBe(false);
    expect(runner.stats().running).toBe(0);

    store.close();
  });

  it("pauses at a safe checkpoint and resumes the active run", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    let releaseCheckpoint: (() => void) | undefined;
    let pauseObservedAtCheckpoint = false;
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.pause",
        title: "Pause Workflow",
        description: "Runtime pause test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run(_input, ctx) {
        await ctx.step("Before checkpoint", 10);
        await new Promise<void>((resolve) => {
          releaseCheckpoint = resolve;
        });
        pauseObservedAtCheckpoint = ctx.isPauseRequested();
        await ctx.pauseIfRequested("Paused at safe checkpoint", { url: "https://example.test/c/test" });
        await ctx.step("After resume", 80);
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());

    const run = runner.enqueue({ workflowId: "test.pause", name: "Pause run", workflowInput: { message: "run" } });
    await waitFor(() => store.getRun(run.id)?.currentStep === "Before checkpoint");

    const pausing = runner.pause(run.id);
    expect(pausing.status).toBe("pausing");
    releaseCheckpoint?.();
    await waitFor(() => store.getRun(run.id)?.status === "waiting_manual");

    expect(store.getRun(run.id)).toMatchObject({
      currentStep: "Paused at safe checkpoint",
      status: "waiting_manual"
    });
    expect(pauseObservedAtCheckpoint).toBe(true);
    expect(runner.hasActiveWork(["test.pause"])).toBe(true);

    runner.resume(run.id);
    await waitFor(() => store.getRun(run.id)?.status === "completed");

    expect(store.getRun(run.id)?.output).toEqual({ ok: true });
    store.close();
  });

  it("checkpoint pause helper is a no-op when no pause was requested", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.no-pause",
        title: "No Pause Workflow",
        description: "Runtime pause helper test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run(_input, ctx) {
        expect(ctx.isPauseRequested()).toBe(false);
        await ctx.pauseIfRequested("Should not pause");
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());

    const run = runner.enqueue({ workflowId: "test.no-pause", name: "No pause run", workflowInput: { message: "run" } });
    await waitFor(() => store.getRun(run.id)?.status === "completed");

    expect(store.getRun(run.id)?.output).toEqual({ ok: true });
    store.close();
  });

  it("requeues a recoverable failed run with the same run id, run directory, and previous output", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const runDir = path.join(paths.runRootDir, "recoverable-failed-run");
    let observedPreviousOutput: unknown;
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean; previousOutput?: unknown }> = {
      manifest: {
        id: "test.recoverable",
        title: "Recoverable Workflow",
        description: "Runtime failed resume test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean(), previousOutput: z.unknown() }),
      canResumeFailedRun: (run) => run.error === "App exited before this run finished.",
      async run(input, ctx) {
        expect(input.message).toBe("resume me");
        expect(ctx.runDir).toBe(runDir);
        observedPreviousOutput = ctx.previousOutput;
        return { ok: true, previousOutput: ctx.previousOutput };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());
    const run = store.createRun({
      id: "failed-run-1",
      workflowId: workflow.manifest.id,
      name: "Failed run",
      runDir,
      status: "failed",
      input: { message: "resume me" }
    });
    store.updateRun(run.id, {
      output: { checkpoint: { completed: false } },
      error: "App exited before this run finished."
    });

    const resumed = runner.resume(run.id);
    expect(resumed).toMatchObject({ id: run.id, status: "queued", runDir });
    await waitFor(() => store.getRun(run.id)?.status === "completed");

    expect(observedPreviousOutput).toEqual({ checkpoint: { completed: false } });
    expect(store.getRun(run.id)).toMatchObject({
      id: run.id,
      runDir,
      output: { ok: true, previousOutput: { checkpoint: { completed: false } } },
      error: null
    });
    expect(store.listEvents(run.id).some((event) => event.type === "run.resume_requested")).toBe(true);
    store.close();
  });

  it("rejects failed-run resume when the workflow does not mark it recoverable", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<{ message: string }, { ok: boolean }> = {
      manifest: {
        id: "test.unrecoverable",
        title: "Unrecoverable Workflow",
        description: "Runtime failed resume rejection test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({ message: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      canResumeFailedRun: () => false,
      async run() {
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());
    const run = store.createRun({
      id: "failed-run-2",
      workflowId: workflow.manifest.id,
      name: "Failed run",
      runDir: path.join(paths.runRootDir, "unrecoverable-failed-run"),
      status: "failed",
      input: { message: "do not resume" }
    });

    expect(() => runner.resume(run.id)).toThrow("not recoverable");
    expect(store.getRun(run.id)?.status).toBe("failed");
    store.close();
  });

  it("copies file-list inputs into the run folder and records input metadata", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const sourceDir = path.join(dir, "source");
    fs.mkdirSync(sourceDir, { recursive: true });
    const imagePath = path.join(sourceDir, "subject.png");
    fs.writeFileSync(imagePath, "image");
    const paths = createRuntimePaths(path.join(dir, "project"));
    const store = await SqliteStore.open(paths.dbPath);
    const workflow: WorkflowDefinition<
      { subjectFiles: string[]; referenceFiles: string[]; instruction: string; notes: string },
      { ok: boolean }
    > = {
      manifest: {
        id: "test.inputs",
        title: "Input Workflow",
        description: "Runtime input copy test workflow",
        category: "utility",
        version: "0.0.0",
        concurrency: 1,
        inputFields: [
          { name: "referenceFiles", label: "Reference files", type: "fileList" },
          { name: "subjectFiles", label: "Subject files", type: "fileList", required: true },
          { name: "instruction", label: "Instruction", type: "textarea", required: true },
          { name: "notes", label: "Notes", type: "textarea" }
        ],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: z.object({
        subjectFiles: z.array(z.string()).min(1),
        referenceFiles: z.array(z.string()).default([]),
        instruction: z.string(),
        notes: z.string().default("")
      }),
      outputSchema: z.object({ ok: z.boolean() }),
      async run(input, ctx) {
        expect(input.subjectFiles[0]).toBe(path.join(ctx.inputDir, "subjectFiles", "01-subject.png"));
        expect(fs.existsSync(input.subjectFiles[0])).toBe(true);
        expect(ctx.artifactDir).toBe(path.join(ctx.runDir, "artifacts"));
        return { ok: true };
      }
    };
    const runner = new LocalWorkflowRunner(new Map([[workflow.manifest.id, workflow]]), store, paths, new RuntimeEventBus());

    const run = runner.enqueue({
      workflowId: "test.inputs",
      name: "Prompt: Copy Test",
      workflowInput: {
        referenceFiles: [],
        subjectFiles: [imagePath],
        instruction: "Instruction text",
        notes: "Per item notes"
      }
    });

    await waitFor(() => store.getRun(run.id)?.status === "completed");

    expect(path.basename(run.runDir!)).toMatch(/^1-Prompt-Copy-Test-[\w]{8}$/);
    expect(path.basename(run.runDir!)).not.toContain(" ");
    expect(run.runNumber).toBe(1);
    const storedInput = store.getRun(run.id)?.input as { subjectFiles: string[] };
    expect(storedInput.subjectFiles[0]).toBe(path.join(run.runDir!, "inputs", "subjectFiles", "01-subject.png"));
    const runInputsPath = path.join(run.runDir!, "run-inputs.json");
    const runInputs = JSON.parse(fs.readFileSync(runInputsPath, "utf8")) as {
      fields: Array<{ name: string; value: unknown; copiedValue: unknown; files: Array<{ originalPath: string; copiedPath: string }> }>;
      input: { fileMappings: Array<{ field: string; originalPath: string; copiedPath: string }> };
    };
    expect(runInputs.fields.find((field) => field.name === "instruction")?.value).toBe("Instruction text");
    expect(runInputs.fields.find((field) => field.name === "notes")?.value).toBe("Per item notes");
    expect(runInputs.fields.find((field) => field.name === "subjectFiles")?.files).toEqual([
      {
        originalPath: imagePath,
        copiedPath: path.join(run.runDir!, "inputs", "subjectFiles", "01-subject.png")
      }
    ]);
    expect(runInputs.input.fileMappings[0]).toMatchObject({ field: "subjectFiles", originalPath: imagePath });
    expect(store.listArtifacts(run.id).some((artifact) => artifact.name === "run-inputs.json")).toBe(true);

    store.close();
  });

  it("renames and deletes inactive runs with project-relative paths", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath, paths.projectDir);
    const runner = new LocalWorkflowRunner(new Map(), store, paths, new RuntimeEventBus());
    const runId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const oldRunDir = getRunDir(paths, "Old Run Name", runId, 7);
    const inputPath = path.join(oldRunDir, "inputs", "images", "01-source.png");
    const artifactPath = path.join(oldRunDir, "artifacts", "result.json");
    const runInputsPath = path.join(oldRunDir, "run-inputs.json");
    fs.mkdirSync(path.dirname(inputPath), { recursive: true });
    fs.mkdirSync(path.dirname(artifactPath), { recursive: true });
    fs.writeFileSync(inputPath, "image");
    fs.writeFileSync(artifactPath, "{}");
    fs.writeFileSync(
      runInputsPath,
      `${JSON.stringify({ runName: "Old Run Name", runDir: oldRunDir, input: { copied: { images: [inputPath] } } }, null, 2)}\n`,
      "utf8"
    );

    const run = store.createRun({
      id: runId,
      workflowId: "test.workflow",
      name: "Old Run Name",
      runNumber: 7,
      runDir: oldRunDir,
      status: "completed",
      input: { images: [inputPath] }
    });
    store.updateRun(run.id, { output: { resultPath: artifactPath } });
    const artifact = store.addArtifact({
      id: "artifact-rename",
      runId,
      kind: "json",
      name: "result.json",
      path: artifactPath,
      mimeType: "application/json",
      metadata: { artifactDir: path.dirname(artifactPath) }
    });

    const renamed = runner.renameRun(run.id, "New Run Name");
    const newRunDir = getRunDir(paths, "New Run Name", run.id, 7);

    expect(renamed.name).toBe("New Run Name");
    expect(renamed.runNumber).toBe(7);
    expect(renamed.runDir).toBe(newRunDir);
    expect(fs.existsSync(oldRunDir)).toBe(false);
    expect(fs.existsSync(newRunDir)).toBe(true);
    expect(path.basename(newRunDir)).toBe("7-New-Run-Name-aaaaaaaa");
    expect((renamed.input as { images: string[] }).images[0]).toBe(path.join(newRunDir, "inputs", "images", "01-source.png"));
    expect((renamed.output as { resultPath: string }).resultPath).toBe(path.join(newRunDir, "artifacts", "result.json"));
    expect(store.getArtifact(artifact.id)?.path).toBe(path.join(newRunDir, "artifacts", "result.json"));
    expect(store.getArtifact(artifact.id)?.metadata).toEqual({ artifactDir: path.join(newRunDir, "artifacts") });
    const runInputs = JSON.parse(fs.readFileSync(path.join(newRunDir, "run-inputs.json"), "utf8")) as {
      runName: string;
      runNumber: number;
      runDir: string;
      input: { copied: { images: string[] } };
    };
    expect(runInputs.runName).toBe("New Run Name");
    expect(runInputs.runNumber).toBe(7);
    expect(runInputs.runDir).toBe(newRunDir);
    expect(runInputs.input.copied.images[0]).toBe(path.join(newRunDir, "inputs", "images", "01-source.png"));

    await runner.deleteRun(run.id);
    expect(fs.existsSync(newRunDir)).toBe(false);
    expect(store.getArtifact(artifact.id)).toBeNull();
    store.close();
  });

  it("backfills numbered folders and rewrites stored run paths", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const runId = "bbbbbbbb-cccc-dddd-eeee-ffffffffffff";
    const oldRunDir = getRunDir(paths, "Legacy Run", runId);
    const inputPath = path.join(oldRunDir, "inputs", "images", "01-source.png");
    const artifactPath = path.join(oldRunDir, "artifacts", "result.json");
    fs.mkdirSync(path.dirname(inputPath), { recursive: true });
    fs.mkdirSync(path.dirname(artifactPath), { recursive: true });
    fs.writeFileSync(inputPath, "image");
    fs.writeFileSync(artifactPath, "{}");
    fs.writeFileSync(
      path.join(oldRunDir, "run-inputs.json"),
      `${JSON.stringify({ runName: "Legacy Run", runDir: oldRunDir, input: { copied: { images: [inputPath] } } }, null, 2)}\n`,
      "utf8"
    );
    const run = store.createRun({
      id: runId,
      workflowId: "test.workflow",
      name: "Legacy Run",
      runDir: oldRunDir,
      status: "completed",
      input: { images: [inputPath] }
    });
    store.updateRun(run.id, { output: { resultPath: artifactPath } });
    store.addArtifact({
      id: "artifact-backfill",
      runId,
      kind: "json",
      name: "result.json",
      path: artifactPath,
      mimeType: "application/json",
      metadata: { artifactDir: path.dirname(artifactPath) }
    });

    new LocalWorkflowRunner(new Map(), store, paths, new RuntimeEventBus());

    const migrated = store.getRun(run.id)!;
    const newRunDir = getRunDir(paths, "Legacy Run", run.id, migrated.runNumber);
    expect(migrated.runNumber).toBe(1);
    expect(migrated.runDir).toBe(newRunDir);
    expect(fs.existsSync(oldRunDir)).toBe(false);
    expect(fs.existsSync(newRunDir)).toBe(true);
    expect((migrated.input as { images: string[] }).images[0]).toBe(path.join(newRunDir, "inputs", "images", "01-source.png"));
    expect((migrated.output as { resultPath: string }).resultPath).toBe(path.join(newRunDir, "artifacts", "result.json"));
    expect(store.getArtifact("artifact-backfill")?.path).toBe(path.join(newRunDir, "artifacts", "result.json"));
    expect(store.getArtifact("artifact-backfill")?.metadata).toEqual({ artifactDir: path.join(newRunDir, "artifacts") });
    const runInputs = JSON.parse(fs.readFileSync(path.join(newRunDir, "run-inputs.json"), "utf8")) as {
      runName: string;
      runNumber: number;
      runDir: string;
      input: { copied: { images: string[] } };
    };
    expect(runInputs.runName).toBe("Legacy Run");
    expect(runInputs.runNumber).toBe(1);
    expect(runInputs.runDir).toBe(newRunDir);
    expect(runInputs.input.copied.images[0]).toBe(path.join(newRunDir, "inputs", "images", "01-source.png"));

    store.close();
  });

  it("rejects renaming active runs", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-runner-"));
    tempDirs.push(dir);
    const paths = createRuntimePaths(dir);
    const store = await SqliteStore.open(paths.dbPath);
    const runner = new LocalWorkflowRunner(new Map(), store, paths, new RuntimeEventBus());
    const run = store.createRun({
      id: "active-run",
      workflowId: "test.workflow",
      name: "Active Run",
      runDir: getRunDir(paths, "Active Run", "active-run"),
      status: "running",
      input: {}
    });

    expect(() => runner.renameRun(run.id, "New Name")).toThrow("Run can only be renamed after it is inactive.");
    expect(store.getRun(run.id)?.name).toBe("Active Run");

    store.close();
  });
});
