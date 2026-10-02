# Hunyuan Global Studio with Playwright

`navoke.hunyuan@0.4.0` provides two workflows:

- `navoke.hunyuan.global.image-to-model`: reference images to textured GLB.
- `navoke.hunyuan.global.inspect`: visible sign-in, page inspection, calibration, and download recovery.

## Generation

```json
{
  "frontImage": "C:\\art\\front.png",
  "backImage": "C:\\art\\rear.png",
  "topImage": "C:\\art\\top.png",
  "topology": "Quads",
  "profileName": "default",
  "headless": true
}
```

Front and back PNGs are required. Left, right, and top PNGs are optional; their slot
assignments remain fixed when intermediate views are omitted. The workflow checks each
slot's label before uploading. `Quads` is the default; `Triangles` and `Original` are also supported.

The pipeline generates 50k geometry. Quads and Triangles use Medium retopology, then
upload all supplied views again for Image-to-Texture. Original skips retopology and
checks that every uploaded reference URL remains in the texture stage. Each generation
must enter a running state before a completed model is accepted. All branches paint
textures and download a GLB with embedded images.

## Profiles and sign-in

Navoke owns a full Chromium persistent context, using Playwright's `chromium` channel
and `headless: true` by default. The Chrome extension is no longer required for Hunyuan.
The browser binaries installed with Navoke must match its Playwright version.

Profiles are stored inside the project's `.navoke/browser-profiles`, with owner
`navoke.hunyuan` and the selected profile name. Different names isolate accounts.
The user's normal Chrome session is not copied. Run the inspection workflow with
`{"profileName":"default"}`, sign in visibly, then close that session in Workflow Lab
before starting headless generation. The saved session is reused.

Three generation runs share one account context and use separate pages. Each page
captures its own download event, so simultaneous exports have no global download watcher.
A mode change waits for the existing profile cohort to finish; an open standalone visible
inspection session must be closed before a headless run can acquire that profile.

## Manual recovery

Login redirects, expired sessions, and verification prompts trigger a profile-wide
barrier. Navoke waits for current browser operations, saves checkpoints and trace segments,
then reopens the profile visibly. Other jobs cannot automate while recovery is active.
The user completes the check and resumes the run.

Before any upload, successful sign-in can return the cohort to headless mode. After work
has begun, each affected job asks the user to restore its model and stage, and checks
available page/reference evidence. Stage URLs do not identify a model uniquely; the
workflow cannot independently prove that a manually selected asset is the correct one.
That cohort stays visible until it finishes. New headless jobs wait for its release.

A generation checkpoint is saved **before** clicking Generate Now. If that click is
interrupted with an unknown outcome, the workflow fails for inspection rather than
submitting again. A failed recovery stops affected jobs; cancellation of the recovery
leader also fails that recovery. Normal cancellation closes only the cancelled job's page.
Checkpoints support diagnosis and in-memory recovery, not app-crash recovery or restart
from a completed stage. Inspect existing assets before retrying an interrupted run.

Set `headless: false` to run visibly when calibrating selectors or if the site does not
support unattended operation. Verification always remains a human step.

## Inspection and artifacts

Copy a generation run's `sessionId` from its Lab event to inspect its managed page.
Pause the owning run before clicks, fills, selections, uploads, or download recovery.
Inspection supports `queries` of kind `text`, `images`, and `element-state`, plus `actions`
of kind `click`, `hover`, `fill`, and `select`. `image` and `uploadSelector` must be supplied
together. `downloadSelector` captures a download from that page. `closeAfter` closes only
an inspection-owned page; borrowed generation pages remain owned by their run.

Generation registers:

- `prop.glb` and `model-manifest.json`, with actual exported geometry and embedded-image counts.
- `lab-*.json`, screenshots, and `workflow-lab-session.json` for calibration.
- Shared-profile Playwright trace segments copied into each participating run.
- A checkpoint and best-effort failure screenshot/inspection when execution fails.

Traces include other jobs sharing the profile and may contain authenticated page content.
They remain local artifacts. Structural GLB validation does not establish visual likeness;
review generated models separately.

## Migration

Update the Navoke runtime before installing this plugin: it needs the managed-browser SDK.
Build with `npm.cmd run build`, then install through `navoke --project <project> plugin-install
<plugin-directory>`. Back up and uninstall older packages before installing a replacement
version with duplicate workflow IDs.

The former `notmonsters.hunyuan-studio` plugin is consolidated into this generic plugin.
Its generation and inspection IDs are hidden compatibility aliases, while the workflow
list exposes only the canonical Navoke IDs. Existing historical runs and artifacts keep
their original provenance. Old inspection inputs using `clientId` need a managed
`sessionId` instead. Retired older OBJ workflows are not aliased to the new GLB schema.

## Verification

Run `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`, and the three extension
JavaScript syntax checks documented in AGENTS.md. The unit suite covers all topology
branches, optional views, uncertain submissions, cancellation, profile-wide recovery,
and shared tracing. After building main, run:

```powershell
node tests/browser/managedBrowserSmoke.cjs
```

This uses real headless Chromium against a local fixture to verify three concurrent
pages, distinct downloads, uploads, profile isolation, persistent storage, and traces.
It does not establish that Hunyuan accepts concurrent headless generation; that requires
an authenticated live run with real references and review of its downloaded models.
