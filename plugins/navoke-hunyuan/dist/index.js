"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.profileField = exports.STUDIO_SELECTORS = exports.HUNYUAN_GLOBAL_TARGET_URL = exports.HUNYUAN_GLOBAL_WORKFLOW_ID = void 0;
exports.createWorkflows = createWorkflows;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const studioHelpers_1 = require("./studioHelpers");
const inspection_1 = require("./inspection");
exports.HUNYUAN_GLOBAL_WORKFLOW_ID = "navoke.hunyuan.global.image-to-model";
exports.HUNYUAN_GLOBAL_TARGET_URL = "https://hy3d.tencent.ai/studio/creation/prop/geo";
exports.STUDIO_SELECTORS = {
    multiView: "text=/^Multi-View$/", addViews: "text=/^Add Multi-View \\(Min2, Max8\\)$/",
    viewCard: (n) => `[class*="h-[730px]"] > div:nth-child(${n})`,
    faceCount: "text=/^50k$/", generate: "text=/^Generate Now$/",
    retopology: 'a[href="/studio/creation/prop/poly"]', topology: (value) => `text=/^${value}$/`,
    medium: "text=/^Medium$/", texture: 'a[href="/studio/creation/prop/texture"]', imageToTexture: "text=/^Image-to-Texture/",
    download: 'button:has-text("Download")', exportHover: "*:has(> button.toolbar-button-TCrII)", glb: "text=/^glb$/"
};
exports.profileField = {
    name: "profileName", label: "Browser profile", type: "text", defaultValue: "default",
    help: "Dedicated Hunyuan identity. Sign-in is visible; the profile is saved for future runs."
};
function createWorkflows(sdk) {
    const { z } = sdk.schema;
    const inputSchema = z.object({
        frontImage: z.string().trim().min(1), backImage: z.string().trim().min(1),
        leftImage: z.string().trim().min(1).optional(), rightImage: z.string().trim().min(1).optional(), topImage: z.string().trim().min(1).optional(),
        topology: z.enum(["Quads", "Triangles", "Original"]).default("Quads"),
        profileName: z.string().trim().regex(/^[\w.-]+$/).default("default"), headless: z.boolean().default(true)
    }).strict();
    const outputSchema = z.object({ artifactIds: z.array(z.string()), summary: z.string(), checkpoint: z.unknown().optional() });
    const workflow = {
        manifest: {
            id: exports.HUNYUAN_GLOBAL_WORKFLOW_ID, title: "Hunyuan Global Studio Image to 3D Model",
            aliases: ["notmonsters.hunyuan-studio.image-to-model"],
            description: "Generate a textured GLB from front, rear and optional left, right and top references in a dedicated browser profile.",
            category: "hunyuan", version: "0.4.0", concurrency: 3, requiresBrowser: true,
            targetUrl: exports.HUNYUAN_GLOBAL_TARGET_URL, outputKinds: ["model", "json"], uiCapabilities: ["browser.profile"],
            inputFields: [
                ...["front", "back", "left", "right", "top"].map((view) => ({
                    name: `${view}Image`, label: `${view[0].toUpperCase()}${view.slice(1)} reference${["front", "back"].includes(view) ? "" : " (optional)"}`,
                    type: "fileList", fileValue: "single", maxFiles: 1, required: ["front", "back"].includes(view),
                    fileFilters: [{ name: "PNG images", extensions: ["png"] }]
                })),
                { name: "topology", label: "Topology", type: "select", defaultValue: "Quads", options: ["Quads", "Triangles", "Original"].map(value => ({ label: value, value })), help: "Original preserves 50k geometry. Quads and Triangles use Medium retopology." },
                exports.profileField,
                { name: "headless", label: "Run headlessly", type: "checkbox", defaultValue: true, help: "Clear to troubleshoot in a visible browser. Sign-in and verification are always visible." }
            ]
        },
        inputSchema, outputSchema,
        async run(input, ctx) {
            if (!sdk.browser?.acquireManagedPage || !sdk.lab)
                throw new Error("Update and restart Navoke before running Hunyuan 0.4.0; the managed browser SDK is required.");
            const views = (0, studioHelpers_1.referenceViews)(input);
            for (const view of views)
                if (!node_fs_1.default.statSync(view.file).isFile())
                    throw new Error(`Reference is not a file: ${view.file}`);
            const lab = sdk.lab.forProject(ctx.paths.projectDir);
            const artifactIds = [];
            let browser;
            let startedWork = false;
            let manualPaused = false;
            let boundaryPaused = false;
            let pausedMs = 0;
            const checkpoint = { phase: "starting", submission: "none", completedPhases: [], referenceUrls: [], modelText: "", url: exports.HUNYUAN_GLOBAL_TARGET_URL };
            const saveJson = async (name, value) => {
                const file = node_path_1.default.join(ctx.artifactDir, name);
                node_fs_1.default.writeFileSync(file, JSON.stringify(value, null, 2));
                artifactIds.push((await ctx.addArtifact({ kind: "json", name, path: file, mimeType: "application/json" })).id);
            };
            const persist = () => ctx.updateOutput({ artifactIds: [...artifactIds], summary: `Hunyuan ${checkpoint.phase}`, checkpoint: { ...checkpoint, profileName: input.profileName, sessionId: browser?.id } });
            async function manual(message, page) {
                ctx.signal.throwIfAborted();
                manualPaused = true;
                const start = Date.now();
                try {
                    await page.bringToFront();
                    await ctx.waitForManualAction(message, { sessionId: browser?.id, profileName: input.profileName, url: page.url(), checkpoint });
                    ctx.signal.throwIfAborted();
                }
                finally {
                    pausedMs += Date.now() - start;
                    manualPaused = false;
                }
            }
            async function recover(page) {
                if (!startedWork)
                    return;
                // Stage URLs are shared by all assets; a human must restore the actual run's model.
                await manual(`Restore this run's Hunyuan model and ${checkpoint.phase} stage in this tab, then Resume. Do not click Generate Now. Compare the saved references and model evidence in the checkpoint.`, page);
                const body = await page.locator("body").innerText();
                if ((0, studioHelpers_1.manualActionReason)(body, page.url()))
                    throw new Error("Hunyuan still requires sign-in or verification.");
                if (checkpoint.submission === "submitting")
                    throw new Error("Generation submission was interrupted and its outcome is uncertain. Inspect the existing model before starting another run; no generation was repeated.");
                if (checkpoint.submission !== "none" && !(0, studioHelpers_1.isModelReady)(body) && !(0, studioHelpers_1.isModelRunning)(body))
                    throw new Error("The restored page does not show the expected model. No generation was repeated.");
                const retained = await page.locator("img").evaluateAll(images => images.map(image => ({ src: image.currentSrc || image.src })));
                if (checkpoint.referenceUrls.length && input.topology === "Original")
                    (0, studioHelpers_1.verifyRetainedReferences)(checkpoint.referenceUrls, retained, views.length);
                await ctx.event("browser.recovered", "User restored the model and the workflow verified its phase", { checkpoint, sessionId: browser?.id });
            }
            async function text() {
                for (;;) {
                    ctx.signal.throwIfAborted();
                    if (ctx.isPauseRequested()) {
                        const pauseStart = Date.now();
                        boundaryPaused = true;
                        try {
                            await ctx.pauseIfRequested("Hunyuan paused at a browser action boundary", { sessionId: browser.id });
                        }
                        finally {
                            boundaryPaused = false;
                            pausedMs += Date.now() - pauseStart;
                        }
                    }
                    const body = await browser.execute(page => page.locator("body").innerText());
                    const reason = (0, studioHelpers_1.manualActionReason)(body, browser.page.url());
                    if (!reason)
                        return body;
                    const start = Date.now();
                    const beforePaused = pausedMs;
                    await browser.recoverVisible(async (page) => {
                        do {
                            await manual(reason, page);
                        } while ((0, studioHelpers_1.manualActionReason)(await page.locator("body").innerText(), page.url()));
                    });
                    // Include profile-wide waits, including those initiated by another job.
                    pausedMs = beforePaused + Math.max(0, Date.now() - start);
                }
            }
            async function capture(label) {
                await saveJson(`lab-${label}.json`, await browser.execute(() => lab.inspect(browser.id)));
                const file = node_path_1.default.join(ctx.artifactDir, `${label}.png`);
                await browser.execute(page => page.screenshot({ path: file, fullPage: true }));
                artifactIds.push((await ctx.addArtifact({ kind: "screenshot", name: node_path_1.default.basename(file), path: file, mimeType: "image/png" })).id);
            }
            async function waitFor(check, label, timeoutMs = 180_000) {
                const start = Date.now();
                const initialPaused = pausedMs;
                while (Date.now() - start - (pausedMs - initialPaused) < timeoutMs) {
                    ctx.signal.throwIfAborted();
                    const recoveryStart = Date.now();
                    if (browser.paused) {
                        await browser.execute(async () => undefined);
                        pausedMs += Date.now() - recoveryStart;
                    }
                    if (await check())
                        return;
                    await (0, studioHelpers_1.abortableDelay)(2_000, ctx.signal);
                }
                throw new Error(`Timed out: ${label}`);
            }
            const state = (selector) => browser.execute(async (page) => {
                const matches = page.locator(selector);
                const count = await matches.count();
                const visible = matches.filter({ visible: true });
                return { count, visible: await visible.count() > 0, text: count ? await (await visible.count() ? visible.first() : matches.first()).innerText() : "" };
            });
            const images = () => browser.execute(page => page.locator("img").evaluateAll(elements => elements.map(image => ({ src: image.currentSrc || image.src }))));
            async function click(selector) {
                await text();
                await browser.execute(page => page.locator(selector).filter({ visible: true }).click());
                lab.recordAction(browser.id, `Clicked ${selector}`, { kind: "click", selector });
            }
            async function uploadViews() {
                startedWork = true;
                await persist();
                await click(exports.STUDIO_SELECTORS.multiView);
                await click(exports.STUDIO_SELECTORS.addViews);
                for (const view of views) {
                    const selector = exports.STUDIO_SELECTORS.viewCard(view.slot);
                    const card = await state(selector);
                    if (card.count !== 1 || !card.text.includes(view.label))
                        throw new Error(`Unexpected multiview slot layout for ${view.label}.`);
                    await text();
                    await browser.execute(page => page.locator(`${selector} input[type=file]`).setInputFiles(view.file));
                    lab.recordAction(browser.id, `Attached ${view.label}`, { kind: "attach-file", selector, filePaths: [view.file] });
                    await waitFor(async () => {
                        await text();
                        const result = await state(selector);
                        if (/failed|unsupported/i.test(result.text))
                            throw new Error(`Reference rejected: ${view.label}; ${result.text}`);
                        return result.count === 1 && !result.text.includes(view.label) && !/Uploading|Loading|Detecting/i.test(result.text);
                    }, `accept ${view.label}`);
                }
            }
            async function generate(label, phase, progress) {
                checkpoint.phase = phase;
                checkpoint.submission = "none";
                await ctx.step(label, progress);
                await capture(`before-${progress}`);
                await text();
                checkpoint.url = browser.page.url();
                checkpoint.submission = "submitting";
                await persist();
                // Do not retry this click: the server may have accepted it even if the browser disconnects.
                await browser.execute(page => page.locator(exports.STUDIO_SELECTORS.generate).filter({ visible: true }).click());
                lab.recordAction(browser.id, "Submitted generation", { phase });
                checkpoint.submission = "submitted";
                await persist();
                await waitFor(async () => {
                    const body = await text();
                    const failure = (0, studioHelpers_1.modelFailure)(body);
                    if (failure)
                        throw new Error(`${label} reported: ${failure}`);
                    return (0, studioHelpers_1.isModelRunning)(body);
                }, `${label} start`, 60_000);
                await capture(`running-${progress}`);
                await waitFor(async () => {
                    const body = await text();
                    const failure = (0, studioHelpers_1.modelFailure)(body);
                    if (failure)
                        throw new Error(`${label} reported: ${failure}`);
                    checkpoint.modelText = (0, studioHelpers_1.currentModelText)(body).slice(0, 8000);
                    return (0, studioHelpers_1.isModelReady)(body) && (await state(exports.STUDIO_SELECTORS.download)).visible;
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
                    url: exports.HUNYUAN_GLOBAL_TARGET_URL, signal: ctx.signal, artifactDir: ctx.artifactDir, runId: ctx.runId,
                    isPaused: () => manualPaused || boundaryPaused, hasWork: () => startedWork,
                    beforeRestart: async () => { await persist(); await saveJson("browser-recovery.json", checkpoint); },
                    afterRestart: recover,
                    onTrace: async (file) => { artifactIds.push((await ctx.addArtifact({ kind: "trace", name: node_path_1.default.basename(file), path: file, mimeType: "application/zip", metadata: { sharedProfile: input.profileName } })).id); }
                });
                lab.attachManagedPage(browser);
                await ctx.event("lab.session", "Hunyuan page is available in Workflow Lab", { sessionId: browser.id, profileName: input.profileName, headless: browser.headless });
                await waitFor(async () => /Image to Geometry/.test(await text()), "Studio ready");
                await capture("studio-ready");
                checkpoint.phase = "upload-geometry";
                await ctx.step("Uploading reference views", 10);
                await uploadViews();
                checkpoint.referenceUrls = (0, studioHelpers_1.referenceUrls)(await images());
                if (input.topology === "Original" && checkpoint.referenceUrls.length !== views.length)
                    throw new Error("Expected all uploaded reference URLs before preserving geometry.");
                await click(exports.STUDIO_SELECTORS.faceCount);
                await generate("Generating 50k prop geometry", "geometry", 25);
                if (input.topology !== "Original") {
                    checkpoint.phase = "prepare-retopology";
                    checkpoint.submission = "none";
                    await persist();
                    await click(exports.STUDIO_SELECTORS.retopology);
                    await click(exports.STUDIO_SELECTORS.topology(input.topology));
                    await click(exports.STUDIO_SELECTORS.medium);
                    await generate(`Generating ${input.topology.toLowerCase()} retopology`, "retopology", 50);
                }
                else
                    await ctx.event("geometry.preserved", "Preserving original 50k geometry for texture painting");
                checkpoint.phase = "prepare-texture";
                checkpoint.submission = "none";
                await persist();
                await click(exports.STUDIO_SELECTORS.texture);
                await click(exports.STUDIO_SELECTORS.imageToTexture);
                if (input.topology === "Original") {
                    await click(exports.STUDIO_SELECTORS.multiView);
                    (0, studioHelpers_1.verifyRetainedReferences)(checkpoint.referenceUrls, await images(), views.length);
                    await ctx.event("references.reused", "Texture painting reuses all verified geometry references", { referenceUrls: checkpoint.referenceUrls });
                }
                else {
                    checkpoint.phase = "upload-texture";
                    checkpoint.submission = "none";
                    await uploadViews();
                }
                await generate("Painting reference textures", "texture", 75);
                checkpoint.phase = "export";
                await persist();
                await ctx.step("Downloading textured GLB", 95);
                await text();
                await browser.execute(page => page.locator(exports.STUDIO_SELECTORS.exportHover).filter({ visible: true }).hover());
                await capture("export-menu");
                const modelPath = node_path_1.default.join(ctx.artifactDir, "prop.glb");
                await browser.execute(async (page) => {
                    const [download] = await Promise.all([
                        page.waitForEvent("download", { timeout: 180_000 }),
                        page.locator(exports.STUDIO_SELECTORS.glb).filter({ visible: true }).click()
                    ]);
                    await download.saveAs(modelPath);
                });
                const metadata = (0, studioHelpers_1.modelMetadata)(input, node_fs_1.default.readFileSync(modelPath));
                artifactIds.push((await ctx.addArtifact({ kind: "model", name: "prop.glb", path: modelPath, mimeType: "model/gltf-binary", metadata })).id);
                await saveJson("model-manifest.json", metadata);
                checkpoint.phase = "complete";
            }
            catch (error) {
                if (browser && !browser.page.isClosed()) {
                    await saveJson("last-ui-state.json", await lab.inspect(browser.id).catch(() => ({ checkpoint }))).catch(() => undefined);
                    const file = node_path_1.default.join(ctx.artifactDir, "failure.png");
                    await browser.page.screenshot({ path: file, fullPage: true, timeout: 10_000 }).then(async () => {
                        artifactIds.push((await ctx.addArtifact({ kind: "screenshot", name: "failure.png", path: file, mimeType: "image/png" })).id);
                    }).catch(() => undefined);
                }
                else
                    await saveJson("last-ui-state.json", { checkpoint, error: String(error) }).catch(() => undefined);
                await persist().catch(() => undefined);
                throw error;
            }
            finally {
                if (browser) {
                    try {
                        await saveJson("workflow-lab-session.json", lab.getSession(browser.id));
                    }
                    catch { /* Attachment may have failed. */ }
                    try {
                        await browser.close();
                    }
                    finally {
                        try {
                            lab.detachManagedPage(browser.id);
                        }
                        catch { /* Attachment may have failed. */ }
                    }
                }
            }
            await ctx.step("Hunyuan Global Studio completed", 100);
            return { artifactIds, summary: "Textured GLB generated in a managed Hunyuan browser profile.", checkpoint };
        }
    };
    return [workflow, (0, inspection_1.createInspectionWorkflow)(sdk)];
}
