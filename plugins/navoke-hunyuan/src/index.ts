import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import type { ManagedPage, WorkflowContext, WorkflowDefinition, WorkflowField, WorkflowSdk } from "./sdkTypes";
import { abortableDelay, currentModelText, isModelReady, isModelRunning, manualActionReason, modelFailure, modelMetadata, referenceUrls, referenceViews, verifyRetainedReferences } from "./studioHelpers";
import { createInspectionWorkflow } from "./inspection";

export const HUNYUAN_GLOBAL_WORKFLOW_ID = "navoke.hunyuan.global.image-to-model";
export const HUNYUAN_GLOBAL_TARGET_URL = "https://hy3d.tencent.ai/studio/creation/prop/geo";
export const STUDIO_SELECTORS = {
  multiView: "text=/^Multi-View$/", addViews: "text=/^Add Multi-View \\(Min2, Max8\\)$/",
  viewCard: (n: number) => `[class*="h-[730px]"] > div:nth-child(${n})`,
  faceCount: "text=/^50k$/", generate: "text=/^Generate Now$/",
  retopology: 'a[href="/studio/creation/prop/poly"]', topology: (value: string) => `text=/^${value}$/`,
  medium: "text=/^Medium$/", texture: 'a[href="/studio/creation/prop/texture"]', imageToTexture: "text=/^Image-to-Texture/",
  download: 'button:has-text("Download")', exportHover: "*:has(> button.toolbar-button-TCrII)", glb: "text=/^glb$/"
};

export interface PipelineCheckpoint {
  phase: string;
  submission: "none" | "submitting" | "submitted" | "complete";
  completedPhases: string[];
  referenceUrls: string[];
  modelText: string;
  url: string;
}

export const profileField: WorkflowField = {
  name: "profileName", label: "Browser profile", type: "text", defaultValue: "default",
  help: "Dedicated Hunyuan identity. Sign-in is visible; the profile is saved for future runs."
};

export function createWorkflows(sdk: WorkflowSdk): WorkflowDefinition[] {
  const { z } = sdk.schema;
  const inputSchema = z.object({
    frontImage: z.string().trim().min(1), backImage: z.string().trim().min(1),
    leftImage: z.string().trim().min(1).optional(), rightImage: z.string().trim().min(1).optional(), topImage: z.string().trim().min(1).optional(),
    topology: z.enum(["Quads", "Triangles", "Original"]).default("Quads"),
    profileName: z.string().trim().regex(/^[\w.-]+$/).default("default"), headless: z.boolean().default(true)
  }).strict();
  const outputSchema = z.object({ artifactIds: z.array(z.string()), summary: z.string(), checkpoint: z.unknown().optional() });
  const workflow: WorkflowDefinition<ReturnType<typeof inputSchema.parse>, ReturnType<typeof outputSchema.parse>> = {
    manifest: {
      id: HUNYUAN_GLOBAL_WORKFLOW_ID, title: "Hunyuan Global Studio Image to 3D Model",
      aliases: ["notmonsters.hunyuan-studio.image-to-model"],
      description: "Generate a textured GLB from front, rear and optional left, right and top references in a dedicated browser profile.",
      category: "hunyuan", version: "0.4.0", concurrency: 3, requiresBrowser: true,
      targetUrl: HUNYUAN_GLOBAL_TARGET_URL, outputKinds: ["model", "json"], uiCapabilities: ["browser.profile"],
      inputFields: [
        ...["front", "back", "left", "right", "top"].map((view): WorkflowField => ({
          name: `${view}Image`, label: `${view[0].toUpperCase()}${view.slice(1)} reference${["front", "back"].includes(view) ? "" : " (optional)"}`,
          type: "fileList", fileValue: "single", maxFiles: 1, required: ["front", "back"].includes(view),
          fileFilters: [{ name: "PNG images", extensions: ["png"] }]
        })),
        { name: "topology", label: "Topology", type: "select", defaultValue: "Quads", options: ["Quads", "Triangles", "Original"].map(value => ({ label: value, value })), help: "Original preserves 50k geometry. Quads and Triangles use Medium retopology." },
        profileField,
        { name: "headless", label: "Run headlessly", type: "checkbox", defaultValue: true, help: "Clear to troubleshoot in a visible browser. Sign-in and verification are always visible." }
      ]
    },
    inputSchema, outputSchema,
    async run(input, ctx) {
      if (!sdk.browser?.acquireManagedPage || !sdk.lab) throw new Error("Update and restart Navoke before running Hunyuan 0.4.0; the managed browser SDK is required.");
      const views = referenceViews(input);
      for (const view of views) if (!fs.statSync(view.file).isFile()) throw new Error(`Reference is not a file: ${view.file}`);
      const lab = sdk.lab.forProject(ctx.paths.projectDir);
      const artifactIds: string[] = [];
      let browser: ManagedPage | undefined;
      let startedWork = false;
      let manualPaused = false;
      let boundaryPaused = false;
      let pausedMs = 0;
      const checkpoint: PipelineCheckpoint = { phase: "starting", submission: "none", completedPhases: [], referenceUrls: [], modelText: "", url: HUNYUAN_GLOBAL_TARGET_URL };
      const saveJson = async (name: string, value: unknown) => {
        const file = path.join(ctx.artifactDir, name);
        fs.writeFileSync(file, JSON.stringify(value, null, 2));
        artifactIds.push((await ctx.addArtifact({ kind: "json", name, path: file, mimeType: "application/json" })).id);
      };
      const persist = () => ctx.updateOutput({ artifactIds: [...artifactIds], summary: `Hunyuan ${checkpoint.phase}`, checkpoint: { ...checkpoint, profileName: input.profileName, sessionId: browser?.id } });
      async function manual(message: string, page: Page): Promise<void> {
        ctx.signal.throwIfAborted();
        manualPaused = true;
        const start = Date.now();
        try {
          await page.bringToFront();
          await ctx.waitForManualAction(message, { sessionId: browser?.id, profileName: input.profileName, url: page.url(), checkpoint });
          ctx.signal.throwIfAborted();
        } finally { pausedMs += Date.now() - start; manualPaused = false; }
      }
      async function recover(page: Page): Promise<void> {
        if (!startedWork) return;
        // Stage URLs are shared by all assets; a human must restore the actual run's model.
        await manual(`Restore this run's Hunyuan model and ${checkpoint.phase} stage in this tab, then Resume. Do not click Generate Now. Compare the saved references and model evidence in the checkpoint.`, page);
        const body = await page.locator("body").innerText();
        if (manualActionReason(body, page.url())) throw new Error("Hunyuan still requires sign-in or verification.");
        if (checkpoint.submission === "submitting") throw new Error("Generation submission was interrupted and its outcome is uncertain. Inspect the existing model before starting another run; no generation was repeated.");
        if (checkpoint.submission !== "none" && !isModelReady(body) && !isModelRunning(body)) throw new Error("The restored page does not show the expected model. No generation was repeated.");
        const retained = await page.locator("img").evaluateAll(images => images.map(image => ({ src: (image as HTMLImageElement).currentSrc || (image as HTMLImageElement).src })));
        if (checkpoint.referenceUrls.length && input.topology === "Original") verifyRetainedReferences(checkpoint.referenceUrls, retained, views.length);
        await ctx.event("browser.recovered", "User restored the model and the workflow verified its phase", { checkpoint, sessionId: browser?.id });
      }
      async function text(): Promise<string> {
        for (;;) {
          ctx.signal.throwIfAborted();
          if (ctx.isPauseRequested()) {
            const pauseStart = Date.now();
            boundaryPaused = true;
            try { await ctx.pauseIfRequested("Hunyuan paused at a browser action boundary", { sessionId: browser!.id }); }
            finally { boundaryPaused = false; pausedMs += Date.now() - pauseStart; }
          }
          const body = await browser!.execute(page => page.locator("body").innerText());
          const reason = manualActionReason(body, browser!.page.url());
          if (!reason) return body;
          const start = Date.now();
          const beforePaused = pausedMs;
          await browser!.recoverVisible(async page => {
            do {
              await manual(reason, page);
            } while (manualActionReason(await page.locator("body").innerText(), page.url()));
          });
          // Include profile-wide waits, including those initiated by another job.
          pausedMs = beforePaused + Math.max(0, Date.now() - start);
        }
      }
      async function capture(label: string): Promise<void> {
        await saveJson(`lab-${label}.json`, await browser!.execute(() => lab.inspect(browser!.id)));
        const file = path.join(ctx.artifactDir, `${label}.png`);
        await browser!.execute(page => page.screenshot({ path: file, fullPage: true }));
        artifactIds.push((await ctx.addArtifact({ kind: "screenshot", name: path.basename(file), path: file, mimeType: "image/png" })).id);
      }
      async function waitFor(check: () => Promise<boolean>, label: string, timeoutMs = 180_000): Promise<void> {
        const start = Date.now();
        const initialPaused = pausedMs;
        while (Date.now() - start - (pausedMs - initialPaused) < timeoutMs) {
          ctx.signal.throwIfAborted();
          const recoveryStart = Date.now();
          if (browser!.paused) { await browser!.execute(async () => undefined); pausedMs += Date.now() - recoveryStart; }
          if (await check()) return;
          await abortableDelay(2_000, ctx.signal);
        }
        throw new Error(`Timed out: ${label}`);
      }
      const state = (selector: string) => browser!.execute(async page => {
        const matches = page.locator(selector);
        const count = await matches.count();
        const visible = matches.filter({ visible: true });
        return { count, visible: await visible.count() > 0, text: count ? await (await visible.count() ? visible.first() : matches.first()).innerText() : "" };
      });
      const images = () => browser!.execute(page => page.locator("img").evaluateAll(elements => elements.map(image => ({ src: (image as HTMLImageElement).currentSrc || (image as HTMLImageElement).src }))));
      async function click(selector: string): Promise<void> {
        await text();
        await browser!.execute(page => page.locator(selector).filter({ visible: true }).click());
        lab.recordAction(browser!.id, `Clicked ${selector}`, { kind: "click", selector });
      }
      async function uploadViews(): Promise<void> {
        startedWork = true;
        await persist();
        await click(STUDIO_SELECTORS.multiView);
        await click(STUDIO_SELECTORS.addViews);
        for (const view of views) {
          const selector = STUDIO_SELECTORS.viewCard(view.slot);
          const card = await state(selector);
          if (card.count !== 1 || !card.text.includes(view.label)) throw new Error(`Unexpected multiview slot layout for ${view.label}.`);
          await text();
          await browser!.execute(page => page.locator(`${selector} input[type=file]`).setInputFiles(view.file));
          lab.recordAction(browser!.id, `Attached ${view.label}`, { kind: "attach-file", selector, filePaths: [view.file] });
          await waitFor(async () => {
            await text();
            const result = await state(selector);
            if (/failed|unsupported/i.test(result.text)) throw new Error(`Reference rejected: ${view.label}; ${result.text}`);
            return result.count === 1 && !result.text.includes(view.label) && !/Uploading|Loading|Detecting/i.test(result.text);
          }, `accept ${view.label}`);
        }
      }
      async function generate(label: string, phase: string, progress: number): Promise<void> {
        checkpoint.phase = phase;
        checkpoint.submission = "none";
        await ctx.step(label, progress);
        await capture(`before-${progress}`);
        await text();
        checkpoint.url = browser!.page.url();
        checkpoint.submission = "submitting";
        await persist();
        // Do not retry this click: the server may have accepted it even if the browser disconnects.
        await browser!.execute(page => page.locator(STUDIO_SELECTORS.generate).filter({ visible: true }).click());
        lab.recordAction(browser!.id, "Submitted generation", { phase });
        checkpoint.submission = "submitted";
        await persist();
        await waitFor(async () => {
          const body = await text(); const failure = modelFailure(body);
          if (failure) throw new Error(`${label} reported: ${failure}`);
          return isModelRunning(body);
        }, `${label} start`, 60_000);
        await capture(`running-${progress}`);
        await waitFor(async () => {
          const body = await text(); const failure = modelFailure(body);
          if (failure) throw new Error(`${label} reported: ${failure}`);
          checkpoint.modelText = currentModelText(body).slice(0, 8000);
          return isModelReady(body) && (await state(STUDIO_SELECTORS.download)).visible;
        }, `${label} completion`, 1_800_000);
        checkpoint.submission = "complete";
        checkpoint.completedPhases.push(phase);
        await persist();
        await capture(`complete-${progress}`);
      }
      try {
        await ctx.step("Opening Hunyuan browser profile", 1, { profileName: input.profileName, headless: input.headless });
        browser = await sdk.browser.acquireManagedPage({
          paths: ctx.paths, workflowId: "navoke.hunyuan", profileName: input.profileName, headless: input.headless,
          url: HUNYUAN_GLOBAL_TARGET_URL, signal: ctx.signal, artifactDir: ctx.artifactDir, runId: ctx.runId,
          isPaused: () => manualPaused || boundaryPaused, hasWork: () => startedWork,
          beforeRestart: async () => { await persist(); await saveJson("browser-recovery.json", checkpoint); },
          afterRestart: recover,
          onTrace: async file => { artifactIds.push((await ctx.addArtifact({ kind: "trace", name: path.basename(file), path: file, mimeType: "application/zip", metadata: { sharedProfile: input.profileName } })).id); }
        });
        lab.attachManagedPage(browser);
        await ctx.event("lab.session", "Hunyuan page is available in Workflow Lab", { sessionId: browser.id, profileName: input.profileName, headless: browser.headless });
        await waitFor(async () => /Image to Geometry/.test(await text()), "Studio ready");
        await capture("studio-ready");
        checkpoint.phase = "upload-geometry";
        await ctx.step("Uploading reference views", 10);
        await uploadViews();
        checkpoint.referenceUrls = referenceUrls(await images());
        if (input.topology === "Original" && checkpoint.referenceUrls.length !== views.length) throw new Error("Expected all uploaded reference URLs before preserving geometry.");
        await click(STUDIO_SELECTORS.faceCount);
        await generate("Generating 50k prop geometry", "geometry", 25);
        if (input.topology !== "Original") {
          checkpoint.phase = "prepare-retopology";
          checkpoint.submission = "none";
          await persist();
          await click(STUDIO_SELECTORS.retopology);
          await click(STUDIO_SELECTORS.topology(input.topology));
          await click(STUDIO_SELECTORS.medium);
          await generate(`Generating ${input.topology.toLowerCase()} retopology`, "retopology", 50);
        } else await ctx.event("geometry.preserved", "Preserving original 50k geometry for texture painting");
        checkpoint.phase = "prepare-texture";
        checkpoint.submission = "none";
        await persist();
        await click(STUDIO_SELECTORS.texture);
        await click(STUDIO_SELECTORS.imageToTexture);
        if (input.topology === "Original") {
          await click(STUDIO_SELECTORS.multiView);
          verifyRetainedReferences(checkpoint.referenceUrls, await images(), views.length);
          await ctx.event("references.reused", "Texture painting reuses all verified geometry references", { referenceUrls: checkpoint.referenceUrls });
        } else {
          checkpoint.phase = "upload-texture";
          checkpoint.submission = "none";
          await uploadViews();
        }
        await generate("Painting reference textures", "texture", 75);
        checkpoint.phase = "export";
        await persist();
        await ctx.step("Downloading textured GLB", 95);
        await text();
        await browser.execute(page => page.locator(STUDIO_SELECTORS.exportHover).filter({ visible: true }).hover());
        await capture("export-menu");
        const modelPath = path.join(ctx.artifactDir, "prop.glb");
        await browser.execute(async page => {
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 180_000 }),
            page.locator(STUDIO_SELECTORS.glb).filter({ visible: true }).click()
          ]);
          await download.saveAs(modelPath);
        });
        const metadata = modelMetadata(input, fs.readFileSync(modelPath));
        artifactIds.push((await ctx.addArtifact({ kind: "model", name: "prop.glb", path: modelPath, mimeType: "model/gltf-binary", metadata })).id);
        await saveJson("model-manifest.json", metadata);
        checkpoint.phase = "complete";
      } catch (error) {
        if (browser && !browser.page.isClosed()) {
          await saveJson("last-ui-state.json", await lab.inspect(browser.id).catch(() => ({ checkpoint }))).catch(() => undefined);
          const file = path.join(ctx.artifactDir, "failure.png");
          await browser.page.screenshot({ path: file, fullPage: true, timeout: 10_000 }).then(async () => {
            artifactIds.push((await ctx.addArtifact({ kind: "screenshot", name: "failure.png", path: file, mimeType: "image/png" })).id);
          }).catch(() => undefined);
        } else await saveJson("last-ui-state.json", { checkpoint, error: String(error) }).catch(() => undefined);
        await persist().catch(() => undefined);
        throw error;
      } finally {
        if (browser) {
          try { await saveJson("workflow-lab-session.json", lab.getSession(browser.id)); } catch { /* Attachment may have failed. */ }
          try { await browser.close(); }
          finally { try { lab.detachManagedPage(browser.id); } catch { /* Attachment may have failed. */ } }
        }
      }
      await ctx.step("Hunyuan Global Studio completed", 100);
      return { artifactIds, summary: "Textured GLB generated in a managed Hunyuan browser profile.", checkpoint };
    }
  };
  return [workflow as WorkflowDefinition, createInspectionWorkflow(sdk)];
}
