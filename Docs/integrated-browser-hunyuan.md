# Hunyuan integrated browser proof

## Live status

On 14 December 2026, Hunyuan 0.5.1 opened the real Studio URL in a visible Electron tab with the existing Navoke browser partition. The inspection workflow completed (project run 1040). Workflow Lab observed a redirect to Tencent's login page. The feature consolidation notice was dismissed. Account authentication is pending. No live upload, generation, retopology, texture job or export has been submitted. A successful inspection run is not evidence of a signed-in Studio or a successful generation.

## Running with the existing plugin

1. Open a Navoke project. Choose the Hunyuan Studio inspection workflow and select **Use the integrated browser**. Complete any login or verification yourself in Browser. Confirm Studio shows the geometry controls. Close the inspection session through Workflow Lab before starting a generation.
2. Select the image-to-model workflow, enable the same checkbox, provide the matching front and rear PNGs and choose topology. The CLI equivalent is a normal image-to-model input with `"profileName": "navoke-integrated"` and `"headless": false`. This reserved profile name lets existing version 1 plugins opt in. SDK callers may instead explicitly pass `backend: "integrated"` to `sdk.browser.acquireManagedPage`.
3. A new tab labelled with the run ID opens. Existing interactive tabs are left alone. Use the run's Lab session ID for inspection. Pause before changing anything. If the run asks for manual intervention, resolve it in the same tab and resume the existing run. Avoid clicking Generate yourself.
4. Check the checkpoint, Lab captures, registered model and model manifest. An interrupted or ambiguous submission must be reconciled with Studio history before starting another run. There is no automatic resubmission or switch to another browser. A normal profile name or explicit `backend: "playwright"` retains the standalone implementation for a separately requested run.
5. Verify the exported GLB has embedded images and geometry. Model Renderer 0.1.0 accepts OBJ, FBX or ZIP. Preserve the GLB and use a derived ZIP containing OBJ, MTL and referenced textures for the plugin's render check. Inspect both the PNG and metadata.

## Implementation and limits

Each workflow owns a sandboxed WebContentsView with the shared persistent browser partition. A per-tab Electron debugger transport supplies a Playwright Page without opening a debugging port, launching Chromium or copying cookies. The adapter uses Playwright 1.59.1's private in-process transport hook. Run the Electron integration tests before upgrading Playwright. Only the single-page operations needed by this workflow are covered. Browser-wide commands and additional windows are unsupported.

The adapter maps downloads from that tab alone into Playwright's temporary download directory and completion events. The plugin saves the file to its run directory, verifies it, and registers the artifact. Interactive tabs retain their normal download prompts. The plugin owns selectors, phase order, checkpoints and manual recovery. The integrated path uses Lab snapshots and plugin screenshots, without the standalone browser's context-wide tracing. A lost tab ends the operation without replaying clicks.

## Evidence before live authentication

- The Electron SDK fixture exercised session reuse, manual takeover and resume, Workflow Lab inspection, file input, hover, click, download, artifact registration and tab cleanup. Run it with `npm run build` then `npx playwright test integrated-browser`.
- A separate disposable offline test ran the unchanged Hunyuan plugin against simulated Studio controls. The Lab log recorded exactly three submission actions across the three phases. An existing 31,582,408-byte watchtower GLB was returned by the fixture. The registered file matched the source SHA-256. This verified transport and plugin behavior only.
- Blender imported that prior GLB with three embedded images. The existing Model Renderer produced a textured PNG from the converted OBJ package. On this Wayland host the headless renderer needed the stale X11 DISPLAY variable unset and the local Playwright Chromium headless shell build 1217. This was a conversion preflight using a prior asset.
