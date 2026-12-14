# Hunyuan integrated browser proof

## Live result on 14 December 2026

**Completed with checkpoint recovery across two runs.** The watchtower was generated and exported from Tencent HY 3D Global using only integrated Chromium tabs. No Chrome extension commands or standalone generation profiles were used. The plugin used the same signed-in partition for each new tab.

| Run | Observed result |
| --- | --- |
| 1040–1041 | The Lab tab showed a verification-code restriction. The user signed in manually in a regular Navoke browser tab. A fresh integrated inspection tab then loaded authenticated Studio. The reason for the original restriction remains unknown. |
| 1042 | The plugin read the multiview upload slots before they were visible. No job was submitted. Hunyuan 0.5.2 added a bounded wait for the expected label and visibility. |
| 1046 | Front and back watchtower references were accepted. Geometry completed with 50,000 faces and 24,950 vertices. A diagnostic screenshot timed out after the completion checkpoint. Navoke marked this run failed. |
| 1048 | Hunyuan 0.5.3 restored the saved asset, checked its geometry measurements, completed low-density triangle retopology, uploaded both views for texturing, and downloaded and registered the textured GLB. |

The two Lab action logs show one submission per phase. Studio's displayed allowance changed from 100 to 97. No geometry request was repeated. The standalone plugin correction also allows a screenshot timeout to fall back to text diagnostics while the page remains available.

### Export and validation

- Run `e53f7e1d-43ea-4f25-b146-a711d7561583`, model artifact `4a5fa0a1-4318-47a5-8d62-ba3dcb389473`, file `artifacts/prop.glb`.
- The file is 32,219,416 bytes. SHA-256 is `211b675f9cac7e7c1d7ee2089e565de193d6545d3263f1f34ebcf5b97f440dfc`.
- The exported GLB has one mesh, one material, 7,475 indexed vertices, 7,664 triangles and three embedded images. Direct inspection verified UV coordinates and the material's embedded base-color map.
- Blender imported the GLB and exported an OBJ, MTL and texture ZIP. Model Renderer 0.1.0 rendered the package in an isolated validation project. The resulting 1024 × 1024 PNG showed a textured timber tower with a blue roof. Its 22,992 expanded OBJ vertices correspond to 7,664 triangles. The PNG and metadata are copied to the run's `agent-validation/` directory. The GLB is the original Studio download.

## Release verification on 15 December 2026

The Navoke and Hunyuan feature branches ship separately. Install the updated desktop application first, then install Hunyuan 0.5.4 from its own repository. Finish existing runs before updating. Local updates activate a single version and retain the previous version for rollback. Use the reviewed GitHub flow for GitHub installations. Existing pinned run configurations may require the matching plugin version.

The Linux unpacked application reopened the existing browser session and reached Studio generation controls without prompting for sign-in. The desktop tests separately verify persisted cookies, local storage and clearing. The 0.5.4 offline Studio fixture exercised the complete workflow in source and packaged builds using the watchtower references and the original GLB. The result matched the SHA-256 above. The fixture intercepted HTTPS, registered one model and recorded one submission per stage. No new remote job was submitted. The live run above remains the evidence for provider processing.

The release workflow runs the integrated browser suite against the installed Windows executable. Windows execution still requires that runner. Linux testing used the local Electron distribution and cached Playwright binaries with an unpacked build. Linux installer production belongs to the separate installer branch.

## Running with the updated plugin

1. Open a Navoke project. In **Browser**, open a regular tab at https://hy3d.tencent.ai and complete any login or verification manually. Then choose the Hunyuan Studio inspection workflow and select **Use the integrated browser**. Confirm Studio shows the geometry controls. Close the inspection session through Workflow Lab before starting a generation.
2. Select the image-to-model workflow, enable the same checkbox, provide the matching front and rear PNGs and choose topology. The CLI equivalent is a normal image-to-model input with `"profileName": "navoke-integrated"` and `"headless": false`. This reserved profile name lets existing version 1 plugins opt in. SDK callers may instead explicitly pass `backend: "integrated"` to `sdk.browser.acquireManagedPage`.
3. A new tab labelled with the run ID opens. Existing interactive tabs are left alone. Use the run's Lab session ID for inspection. Use **Pause and interact** and wait for manual control before changing anything. If the run asks for manual intervention, resolve it in the same tab and choose **Resume workflow** in that tab. Avoid clicking Generate yourself.
4. Check the checkpoint, Lab captures, registered model and model manifest. An interrupted or ambiguous submission must be reconciled with Studio history before starting another run. There is no automatic resubmission or switch to another browser. A normal profile name or explicit `backend: "playwright"` retains the standalone implementation for a separately requested run.
5. Verify the exported GLB has embedded images and geometry. Model Renderer 0.1.0 accepts OBJ, FBX or ZIP. Preserve the GLB and use a derived ZIP containing OBJ, MTL and referenced textures for the plugin's render check. Inspect both the PNG and metadata.

## Implementation and limits

Each workflow owns a sandboxed WebContentsView with the shared persistent browser partition. A per-tab Electron debugger transport supplies a Playwright Page without opening a debugging port, launching Chromium or copying cookies. The adapter uses Playwright 1.59.1's private in-process transport hook. Run the Electron integration tests before upgrading Playwright. Only the single-page operations needed by this workflow are covered. Browser-wide commands and additional windows are unsupported.

The adapter maps downloads from that tab alone into Playwright's temporary download directory and completion events. The plugin saves the file to its run directory, verifies it, and registers the artifact. Interactive tabs retain their normal download prompts. The plugin owns selectors, phase order, checkpoints and manual recovery. The integrated path uses Lab snapshots and plugin screenshots, without the standalone browser's context-wide tracing. A lost tab ends the operation without replaying clicks.

### Recovery and data protection

The 0.5.3 recovery input used in the historical proof cannot safely be replayed. Version 0.5.4 accepts a continuation only when a matching one-use record exists in the project, the references and profile match, and the user verifies the original asset and its history. Consult the Hunyuan repository for exact inputs. Resubmitting a run starts at the beginning and may spend credits. Cancellation ends local automation and cannot retract a remote request.

The trusted shell adds a runtime key in the main process to local API requests, including images and event streams. Native CLI clients remain trusted local processes. Extension access is scoped to bridge routes and staged files. Only install trusted plugins. Installed plugins execute locally with privileges and shared browser access. Keep credentials out of workflow inputs and Lab actions. Authentication detection and masking reduce diagnostic exposure but cannot guarantee every site's private content is hidden.

### SDK compatibility

Declare both `browser.profile` and `browser.integrated` for the browser choice in profile-based forms. Check `sdk.browser.supportsIntegratedTabs` before requesting the integrated backend on older installations. Set `exclusiveIntegrated` for workflows that require one run per workflow ID in the shared session. This rejects a second active acquisition. Supply `runId` and the run abort signal for ownership and cleanup. Use the normal workflow manual wait to unlock interaction.

Install the Playwright download listener before clicking export. Each automated tab accepts one expected transfer at a time, with a ten-minute completion deadline and optional `maxDownloadBytes`. Plugins validate and register outputs. Keep the separate Playwright runtime for standalone workflows and versions of Model Renderer before 0.2.0. See [the migration notes](chromium-plugins.md). Existing extension workflows still require the extension.

## Evidence before live authentication

- The Electron SDK fixture exercised session reuse, manual takeover and resume, Workflow Lab inspection, file input, hover, click, download, artifact registration and tab cleanup. Run it with `npm run build` then `npx playwright test integrated-browser`.
- A separate disposable offline test ran the unchanged Hunyuan plugin against simulated Studio controls. The Lab log recorded exactly three submission actions across the three phases. An existing 31,582,408-byte watchtower GLB was returned by the fixture. The registered file matched the source SHA-256. This verified transport and plugin behavior only.
- Blender imported that prior GLB with three embedded images. The existing Model Renderer produced a textured PNG from the converted OBJ package. On this Wayland host the headless renderer needed the stale X11 DISPLAY variable unset and the local Playwright Chromium headless shell build 1217. This was a conversion preflight using a prior asset.
