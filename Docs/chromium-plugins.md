# Integrated Chromium plugin migration

Upgrade to Navoke 0.3.0 or later before installing these API 2 plugins. The updated plugins retain their workflow IDs and ship compiled dist files in separate repositories. Finish active jobs before changing versions. Navoke pins failed runs to their original plugin version. Use rollback to resume an older run. A fresh submission can repeat paid work.

| Plugin | Execution | Session and output |
| --- | --- | --- |
| Hunyuan 0.6.0 | Sign in through Browser, then start the workflow | Visible shared-session tab with Playwright attached to that tab. The plugin validates and registers its GLB. |
| ChatGPT 0.3.0 | Default manual mode for all four workflows | The user signs in, attaches files, sends text and saves results. Resume opens a picker. Navoke imports each selected image and creates the manifest. |
| ChatGPT 0.3.0 | Explicit API mode | Sends prompts and images to the separately billed [Images API](https://developers.openai.com/api/docs/guides/image-generation). No browser or ChatGPT subscription credentials are used. |
| Model Renderer 0.3.0 | Render and geometry analysis | One isolated offscreen page per operation. Three.js loads OBJ or FBX assets from disk, including extracted ZIPs. No login or background server. |

## Browser SDK

- For supported automation use `acquireManagedPage` with the integrated backend, run ID and signal. See [Hunyuan lifecycle and live evidence](integrated-browser-hunyuan.md). Install the download listener before triggering an export. Save under the run artifact directory, validate and register with the workflow context.
- For user interaction use `openManualTab({ url, runId, workflowId, signal })`. Call `show({ text, files })` and then `ctx.waitForManualAction(message)`. The short message can appear in notifications. Text and file paths appear in the tab panel. The user chooses what to copy, attach and save. After resume, `chooseImage()` returns the user-selected path or undefined on dismissal. Close the tab in a finally block. This path attaches no debugger and exposes no website content to the plugin.
- For local rendering use `evaluateLocalPage({ html, roots, width, height, signal }, fn, input)`. The async function runs in the document without Node or a preload. Use JSON inputs and a self-contained function without captured variables. Each root maps a URL prefix to a directory. Supply only the required assets. The handler checks resolved paths and symlinks. External requests, pop-ups, permissions and downloads are denied. A two-minute deadline bounds page execution. Completion, error and cancellation release the page and clear session data.
- Plugins are trusted local code. Review them before installation. Website sandboxing does not sandbox a plugin running in Electron main. An environment API key is visible to trusted code in that process.

The [ChatGPT terms](https://openai.com/policies/terms-of-use/) restrict automated extraction. No website output scraping or extension fallback is used by ChatGPT 0.3.0. API mode uses [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) with OPENAI_API_KEY in the desktop environment. It includes setup instructions with each independent request. It cannot reproduce conversation history. Each sequence step uses its predecessor's saved image. An interrupted registration can reuse the pending file. If an API submission has an unknown outcome, check billing before explicitly authorizing another request. Cancellation cannot recall a remote submission.

### Native JavaScript dialogs

On a managed page, Playwright dismisses unhandled dialogs automatically. An `alert()` lets the page continue and an unhandled `confirm()` returns false. For an expected confirmation, verify the target page and action first, then install a one-shot handler before clicking. Every handler must accept or dismiss the dialog so the click can finish.

```ts
await tab.execute(async page => {
  const answer = (dialog: import("playwright-core").Dialog) =>
    dialog.type() === "confirm" && dialog.message() === "Export fixture.txt?"
      ? dialog.accept()
      : dialog.dismiss();
  page.once("dialog", answer);
  try {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByText("Export complete", { exact: true }).waitFor();
  } finally {
    page.off("dialog", answer);
  }
});
```

Check the resulting page state or artifact before reporting success. A click can finish even when the site cancelled the action. Electron's `window.prompt()` is unsupported. Manual tabs and isolated local renders keep their existing dialog restrictions.

## Compatibility and packaging

Builds from this checkout use integrated Chromium exclusively. Workflow Lab opens an HTTPS target in a shared-session tab. Standalone profiles, headless automation and `sdk.browser.launchPersistentProfile` have been removed. A plugin declaring only `browser.profile` needs an update.

For older plugins declaring both `browser.profile` and `browser.integrated`, Navoke supplies `profileName: "navoke-integrated"` before validation and sets `headless: false` when the field exists. New plugins can omit both. Explicit named profiles are rejected so an operation cannot silently switch to another account. Historical profile folders remain untouched.

The Chrome extension is retired. A plugin declaring the old capability is rejected before its entrypoint runs. Install a compatible plugin via Plugins. Older ChatGPT workflow IDs and manifest filenames remain stable for historical references. Old bundled files, Chrome settings and user-installed extensions are never consulted. This change does not edit personal Chrome profiles.

Navoke ships `playwright-core` for its in-process connection to Electron tabs. The transport uses a private interface pinned to 1.59.1. Repeat packaged tests before changing it. Model Renderer uses Playwright for independent tests and the app supplies Three.js at runtime.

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

### Retirement checks

The desktop build clears its generated main-process output before compiling so incremental packaging cannot carry an obsolete bridge forward. Windows release checks reject old resource directories and bridge modules in the application archive. The Linux unpacked build contained neither. The packaged browser tests verified that the retired status and heartbeat URLs return 404, the setup preload methods are absent and Lab starts in integrated mode. Plugin tests also exercised the Hunyuan inspection workflow and checked its screenshot.

A separate Linux upgrade check opened copies of two pre-removal projects with no workflow plugins installed. The local API returned 13 completed runs and 46 artifacts. All outputs matched the original files byte for byte. The copied run-input manifests differed only by the expected relocation of project paths. All eight current first-party workflows then registered together.

The remaining retirement-specific references are upgrade diagnostics, absence tests, distribution guards and migration history. Continuing to use historical workflow IDs does not require any legacy browser software. On a machine that still has the old add-on, the user can remove it independently through Chrome.

## 0.3.0 release checks

The Linux x64 candidate used cached Electron 41.5.0 and Playwright 1.59.1. The unpacked directory was about 1.1 GiB, including 630 MiB of Playwright browser resources. This is not an installer size. The archive and compiled application scripts passed the retirement checks.

A temporary profile created with the 0.2.0 source build and the three previous main-branch plugins reopened in the packaged candidate. Recent project and agent settings persisted. ChatGPT 0.1.0 displayed an upgrade instruction. Hunyuan 0.5.1 and Model Renderer 0.1.0 loaded. Updating all three packages restored eight workflows across a restart. The packaged fixtures covered inspection and Studio export using the archived GLB, four manual ChatGPT paths with simulated selections, four mocked API paths, and both renderer workflows. No new service job was submitted.

### Publication checklist

1. Require both Windows checks on the approved desktop commit. The first builds and installs the application and tests the packaged browser. The second verifies the downloaded installer and checksum, upgrades an actual 0.2.0 installation, reopens its project and checks the old run and API 1 plugin. Both audit the installed archive. On a physical Windows desktop, check the interactive installer, a real sign-in across restart and a textured render with hardware acceleration.
2. Coordinate the website rollout. A push to desktop main deploys Pages. Before merging, temporarily disable the Deploy Navoke website workflow until the release and plugins are available. Merge the reviewed desktop branch, tag its release commit v0.3.0 and run the tag workflow. Check the draft notes, installer and SHA-256 before publishing the desktop.
3. Immediately update the plugin main branches, starting with ChatGPT to restore the retired workflows, then Hunyuan and Model Renderer. The plugin installer reads main directly. Tag the corresponding commits v0.3.0, v0.6.0 and v0.3.0 respectively. Verify the reviewed commits and manifests through Plugins in a fresh profile and on an upgrade. Check all eight workflows, then re-enable the Pages workflow, dispatch it on main and verify download links.
4. If a plugin update fails, retain the working revision and investigate. Rolling ChatGPT back to an extension-dependent version cannot restore automation. For a full rollback, use the backed-up profile and matching previous desktop and plugins. Never restart an uncertain billed job as an installation check.
