# Integrated Chromium plugin migration

Upgrade the desktop app before the plugins. The updated plugins retain their workflow IDs and ship compiled dist files in separate repositories. Finish active jobs before changing versions. Navoke pins failed runs to their original plugin version. Use rollback to resume an older run. A fresh submission can repeat paid work.

| Plugin | Execution | Session and output |
| --- | --- | --- |
| Hunyuan 0.5.4 | Select integrated browser or set `profileName` to `navoke-integrated` | Visible shared-session tab with Playwright attached to that tab. The plugin validates and registers its GLB. Named profiles retain the separate backend. |
| ChatGPT 0.2.0 | Default manual mode for all four workflows | The user signs in, attaches files, sends text and saves results. Resume opens a picker. Navoke imports each selected image and creates the manifest. |
| ChatGPT 0.2.0 | Explicit API mode | Sends prompts and images to the separately billed [Images API](https://developers.openai.com/api/docs/guides/image-generation). No browser or ChatGPT subscription credentials are used. |
| Model Renderer 0.2.0 | Render and geometry analysis | One isolated offscreen page per operation. Three.js loads OBJ or FBX assets from disk, including extracted ZIPs. No login or background server. |

## Browser SDK

- For supported automation use `acquireManagedPage` with the integrated backend, run ID and signal. See [Hunyuan lifecycle and live evidence](integrated-browser-hunyuan.md). Install the download listener before triggering an export. Save under the run artifact directory, validate and register with the workflow context.
- For user interaction use `openManualTab({ url, runId, workflowId, signal })`. Call `show({ text, files })` and then `ctx.waitForManualAction(message)`. The short message can appear in notifications. Text and file paths appear in the tab panel. The user chooses what to copy, attach and save. After resume, `chooseImage()` returns the user-selected path or undefined on dismissal. Close the tab in a finally block. This path attaches no debugger and exposes no website content to the plugin.
- For local rendering use `evaluateLocalPage({ html, roots, width, height, signal }, fn, input)`. The async function runs in the document without Node or a preload. Use JSON inputs and a self-contained function without captured variables. Each root maps a URL prefix to a directory. Supply only the required assets. The handler checks resolved paths and symlinks. External requests, pop-ups, permissions and downloads are denied. A two-minute deadline bounds page execution. Completion, error and cancellation release the page and clear session data.
- Plugins are trusted local code. Review them before installation. Website sandboxing does not sandbox a plugin running in Electron main. An environment API key is visible to trusted code in that process.

The [ChatGPT terms](https://openai.com/policies/terms-of-use/) restrict automated extraction. No website output scraping or extension fallback is used by ChatGPT 0.2.0. API mode uses [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) with OPENAI_API_KEY in the desktop environment. It includes setup instructions with each independent request. It cannot reproduce conversation history. Each sequence step uses its predecessor's saved image. An interrupted registration can reuse the pending file. If an API submission has an unknown outcome, check billing before explicitly authorizing another request. Cancellation cannot recall a remote submission.

## Compatibility and packaging

The current ChatGPT and Model Renderer plugins make no extension or separate browser calls. The browser choice and prompts are capability driven. Retain the extension bridge, setup UI for plugins declaring it, and packaged extension for existing installations and Workflow Lab. Retain the Playwright library for the integrated tab transport and the separately installed Chromium binary for Hunyuan's fallback, standalone Lab and older plugins. The transport uses a private Playwright interface pinned to 1.59.1. Repeat the packaged tests before changing it. Model Renderer still uses Playwright in its development tests. Packaged Three.js build files and loaders remain necessary.

## Linux verification

Run the type checks, unit tests and build in Navoke and each plugin. In Navoke run `npx playwright test --workers=1`. For each plugin run its own `node tests/integrated.cjs` with the built Navoke checkout followed by the fixtures below. Set NAVOKE_TEST_EXECUTABLE to the unpacked app for packaged checks. Use a short temporary path for Chromium's Linux sockets.

| Suite | Fixtures and observations |
| --- | --- |
| Desktop | Restart persisted a cookie and local storage, session clearing removed both. Workflow Lab inspection, background upload and download, manual interaction, concurrent isolated pages, path confinement, abort and cleanup passed. |
| ChatGPT | Existing front reference PNG. Four independent manual runs against intercepted HTTPS and four mocked API runs. Checked counts, file imports, tab ownership, debugger absence and teardown. Unit tests cover ordering and interrupted requests. |
| Hunyuan | Prior watchtower GLB, front PNG and back PNG. Intercepted Studio produced one Lab submission per phase and an identical registered GLB. |
| Model Renderer | Textured OBJ ZIP converted from run 1048 and the plugin's colored FBX. Checked vertex counts, bounds, foreground color, transparent and opaque backgrounds, repeat renders and closed pages. |

### Renderer comparison

One Linux source-build comparison used the Navoke CLI, separate temporary projects and the same five operations per version. Times include run submission and polling. The memory figures are sampled sums of process-tree RSS in MiB, including shared pages. They are indicative, not a memory leak test.

| Operation | Playwright 0.1.0 ms | Electron 0.2.0 ms | Peak RSS old / new |
| --- | ---: | ---: | ---: |
| Textured OBJ render | 2236 | 1275 | 2238 / 1727 |
| OBJ bounds | 1022 | 556 | 1967 / 1724 |
| FBX render | 683 | 320 | 1936 / 1708 |
| FBX bounds | 208 | 440 | 1462 / 1545 |
| Repeat OBJ render | 2116 | 1043 | 2409 / 2082 |

The short idle sample after the last run was higher with Electron (1694 vs 1590 MiB). Only the app window remained. Bounds matched across versions for 22,992 expanded OBJ vertices and six FBX vertices. At 640 × 640 with X/Y rotations of 12°/25° and distance 3.2, the normalized OBJ image RMSE was 0.00348. Repeated OBJ PNGs were byte-identical within each backend. The old headless browser produced an empty FBX image on this host. Explicit SwiftShader fixed the independent Playwright test harness. Electron produced colored FBX output without a production override.

The Linux unpacked package used cached Electron and browser distributions. Windows installation and GPU behavior, live ChatGPT login, billed API calls and long-duration memory behavior remain unverified. Release CI exercises the packaged desktop browser on Windows. These checks made no new paid requests.
