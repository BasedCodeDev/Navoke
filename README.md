# Navoke

**Give agents an API for the apps you use.**

Turn tasks in apps without a usable API into reusable workflows. Run them in Navoke or let agents call them through its local API or CLI.

[navoke.basedcode.dev](https://navoke.basedcode.dev) · [GitHub](https://github.com/BasedCodeDev/Navoke)

Navoke is a local Electron app for running workflows. Plugins can automate browser tasks or process local files, such as rendering 3D models.

- Electron + React + Vite + TypeScript desktop shell.
- Local API server with SSE progress events.
- SQLite-compatible local metadata store via `sql.js`.
- SQLite-backed local workflow runner.
- Integrated Chromium for shared sign-in, manual workflow tabs and isolated local rendering. See [plugin migration and validation](Docs/chromium-plugins.md).
- Playwright browser harness with persistent profiles, traces, screenshots, uploads, downloads, and manual-resume checkpoints.
- Code-first plugins with shared-session tabs, guided manual steps and managed Playwright support.

## Run

```text
npm install
npm run dev
```

Project metadata is persisted locally in SQLite under `.navoke`, while each run keeps its own project-root folder and registered artifacts.

### Upgrading to 0.3.0

Finish outstanding runs first. Upgrade and restart Navoke before updating plugins. Hunyuan 0.6.0, ChatGPT 0.3.0 and Model Renderer 0.3.0 require plugin API 2. The Chrome extension has been retired. ChatGPT browser steps now require manual participation. Optional API mode is billed separately. See the [release and migration notes](Docs/release-0.3.0.md).

### Run on Linux

See the [Linux installer](#linux-installer) for the packaged build. To run v0.3.0 from source, install Git and Node.js 22 with npm, then clone the release.

```bash
git clone --branch v0.3.0 --depth 1 https://github.com/BasedCodeDev/Navoke.git
cd Navoke
```

On an x86_64 Linux desktop, start from a clean source checkout and install dependencies there. The verified Omarchy installation used Node 22.23.5 with npm 10.9.11. If your default is another version, prefix each Node or npm command with `mise exec node@22.23.5 --` as shown. If Node 22 and npm 10 are already on your PATH, omit that prefix.

```bash
mise exec node@22.23.5 -- node --version
mise exec node@22.23.5 -- npm --version
mise exec node@22.23.5 -- npm ci
./node_modules/electron/dist/electron --version
```

The Electron check should print `v41.5.0` for the current lockfile. On the test desktop, `npm ci` with Node 26.13.1 and npm 11.20.0 exited successfully but left the Electron executable missing.

Launch the app from the same checkout with a dedicated profile.

```bash
export NAVOKE_USER_DATA_DIR="$PWD/tmp/navoke-profile"
mise exec node@22.23.5 -- npm start
```

For plugins launching separate Playwright browsers, run `npx playwright install chromium` in the checkout.

Choose an empty project folder. To check the running app, open **Agent Setup**, install the CLI launcher and follow any PATH instructions it displays. Open a fresh terminal and run `navoke status`. To check project reopening, close Navoke and repeat the launch command in the original terminal so it uses the same profile.

For troubleshooting, `npm run start:core` starts Navoke with `--no-workflow-plugins`. This disables plugin installation and loading while preserving installed plugins. For the automated check, run `mise exec node@22.23.5 -- npm run test:e2e:core` from a graphical session. It uses a fresh test profile and checks project reopening, API health and empty plugin and workflow lists.

## Linux installer

On a glibc-based x86_64 Linux desktop with Electron and Chromium system libraries and unprivileged user namespaces available, download **Linux x64** and its SHA-256 file. From your download folder, replace `<version>` with the downloaded version and run:

```bash
sha256sum -c Navoke-Setup-<version>-linux-x64.run.sha256
bash Navoke-Setup-<version>-linux-x64.run
```

Run as your desktop user without sudo. Open Navoke from the application menu or run `~/.local/opt/navoke/navoke`. The installer includes the browser extension and Playwright Chromium. Install workflow plugins separately. Close Navoke before upgrading and rerun the installer. To uninstall, remove `~/.local/opt/navoke` and `${XDG_DATA_HOME:-$HOME/.local/share}/applications/dev.basedcode.navoke.desktop`. Projects and preferences are stored separately.

### Build and preview locally

After `npm ci` with Node 22 on Linux x64, run `npm run package:linux` for the installer and checksum in `release/`. The build also stages them under `website/public/downloads/`. For a complete local draft, run:

```bash
npm run draft:site
bash scripts/check-linux-download.sh
node scripts/smoke-package.cjs release/linux-unpacked/navoke
npm run preview:site
```

The preview at http://127.0.0.1:4174/ serves the local files. These commands do not publish. The Pages workflow builds and checks the installer before deployment on main or manual dispatch.

## Windows installer

[Download Navoke v0.3.0 for Windows x64](https://github.com/BasedCodeDev/Navoke/releases/latest) or [view release notes](https://github.com/BasedCodeDev/Navoke/blob/main/Docs/release-0.3.0.md). The installer is unsigned, so Windows SmartScreen may ask you to confirm that you want to run it. The installer includes the Chromium runtime used by Playwright workflows. Install workflow plugins separately.

The Chrome extension has been retired. Upgrade affected plugins under **Plugins** before creating runs. Existing history and artifacts remain accessible. Navoke does not change your Chrome installation.

Build the x64 installer locally with:

```text
npm ci
npm run package:win
```

The installer is written to `release/Navoke-Setup-<version>-x64.exe`.

## Website

The public Navoke landing page lives in `website` and builds independently from the Electron renderer.

```text
npm run dev:site
npm run build:site
npm run preview:site
```

GitHub Actions deploys the production build to GitHub Pages from `main`. To publish at `navoke.basedcode.dev`:

1. In the repository's **Settings → Pages**, select **GitHub Actions** as the source.
2. Set the custom domain to `navoke.basedcode.dev`.
3. Add a DNS `CNAME` record from `navoke` to `basedcodedev.github.io`.
4. Enable HTTPS after GitHub validates the DNS record.

The Actions-based Pages deployment does not require a repository `CNAME` file.

## CLI

The app ships a JSON-only command line interface named `navoke`. It controls the currently running desktop app through the local API, so open the Electron app and a project before using CLI commands.

Build and link the local CLI once:

```text
npm install
npm run build:cli
npm link
```

Open a new terminal, then check the runtime:

```text
navoke status
```

If `navoke` is not recognized after linking, add npm's global prefix to your user `PATH`, then open a new terminal:

#### Linux

Add npm's global `bin` directory to your shell profile, then load the updated profile:

```bash
npmGlobal="$(npm prefix -g)"
printf '\nexport PATH="%s/bin:$PATH"\n' "$npmGlobal" >> "$HOME/.profile"
. "$HOME/.profile"
```

#### Windows (PowerShell)

```powershell
$npmGlobal = npm.cmd prefix -g
[Environment]::SetEnvironmentVariable(
  "Path",
  [Environment]::GetEnvironmentVariable("Path", "User") + ";$npmGlobal",
  "User"
)
```

For one-off use without linking or changing `PATH`, build the CLI and invoke it directly:

```text
npm run build:cli
node ./dist/cli/index.js workflows
```

Runtime discovery uses this order:

1. `--api-url <url>`
2. `NAVOKE_API_URL`
3. `.navoke/runtime.json` from `--project <project-dir>` or the nearest parent project folder
4. `http://127.0.0.1:39201`

Read-only commands may use the default port fallback. Commands that start or control work (`run`, `plugin-install`, `pause`, `resume`, `cancel`, and `delete`) require an explicit target runtime through `--project <project-dir>`, `--api-url <url>`, or `NAVOKE_API_URL`. Agents should prefer `--project <project-dir>` so runs attach to the Navoke app that opened that project.

Common commands:

```text
navoke workflows
navoke workflow <workflowId>
navoke --project <project-dir> run <workflowId> --input input.json --name "Run name" --agent codex --wait
navoke runs --active
navoke get <runId>
navoke watch <runId>
navoke --project <project-dir> pause <runId>
navoke --project <project-dir> resume <runId>
navoke --project <project-dir> cancel <runId>
navoke --project <project-dir> delete <runId>
navoke plugins
```

### Install workflow plugins

The workflow plugins live in separate repositories. Each repository root contains its own manifest, compiled entrypoint, source and tests.

| Repository | Plugin ID |
| --- | --- |
| [Navoke.ChatGPT](https://github.com/BasedCodeDev/Navoke.ChatGPT) | `navoke.chatgpt` |
| [Navoke.Hunyuan](https://github.com/BasedCodeDev/Navoke.Hunyuan) | `navoke.hunyuan` |
| [Navoke.ModelRenderer](https://github.com/BasedCodeDev/Navoke.ModelRenderer) | `navoke.model-renderer` |

Fresh Windows and Linux profiles start with no workflow plugins. Existing plugins stay installed. Open a project, choose **Plugins**, paste a public repository URL such as `https://github.com/owner/plugin` and choose **Review plugin**. Plugins run with Navoke's permissions. Review the repository, version, commit and declared capabilities carefully and install only code you trust. Cancelling leaves installed plugins unchanged.

Navoke installs the reviewed snapshot of `main` for the current user across projects. Workflows become available immediately. If the plugin ID matches a local or previously bundled plugin, confirm replacement after checking both sources and versions.

- Use **Check for updates** to review a higher semantic version from the original repository. A change on `main` with the same version is skipped. The author must bump the version in `plugin.json` to offer the change to existing users.
- Use **Roll back** to switch to the previous copy. Wait for queued, running and paused work to finish before changing a plugin.
- To publish a plugin, commit one `plugin.json` at the root of `main`, the compiled JavaScript entrypoint at the relative path it declares, and all required dependencies and runtime assets. Navoke does not build source, run package installation or require a GitHub release.

In an interactive terminal, review and confirm once with the same command.

```text
navoke --project <project-dir> plugin-install https://github.com/owner/plugin
```

Without an interactive terminal the command prints a JSON preview with `approval_required` to stderr and exits unsuccessfully. Complete the installation in **Plugins** or an interactive terminal.

Local directories remain supported. Use an absolute path.

#### Linux

```bash
navoke --project <project-dir> plugin-install /path/to/plugin
```

#### Windows (PowerShell)

```powershell
navoke --project <project-dir> plugin-install C:\path\to\plugin
```

Normal commands print one JSON object. `navoke run --wait` and `navoke watch` print newline-delimited JSON events so agents and scripts can stream progress. CLI-created runs are tagged with origin metadata, and the UI shows active CLI work in the CLI Agent Activity panel.

For workflow input, create a JSON file that matches the selected workflow's schema. Use `navoke workflow <workflowId>` to inspect available input fields, and prefer absolute paths for file inputs:

#### Linux

```json
{
  "images": ["/path/to/input.png"],
  "prompt": "Generate the requested output.",
  "profileName": "default",
  "pauseForManualLogin": true
}
```

#### Windows

```json
{
  "images": ["C:\\path\\to\\input.png"],
  "prompt": "Generate the requested output.",
  "profileName": "default",
  "pauseForManualLogin": true
}
```

ChatGPT plugin 0.3.0 retains the workflow IDs. Its default `"mode": "manual"` opens a shared-session tab in Navoke. Let the user sign in, attach the listed files, send the displayed text and save each image. Resume opens an image picker. Never automate ChatGPT output collection. Only use `"mode": "api"` for authorized, separately billed Images API requests. Use the Navoke process environment for OPENAI_API_KEY. Never put credentials in run inputs.

For one-off ChatGPT image generation, `navoke.chatgpt.extension-image-prompt` requires `prompt`, while `navoke.chatgpt.extension-image-prompt-transform` accepts one source image path in `image` plus `prompt`:

#### Linux

```json
{
  "image": "/path/to/source.png",
  "prompt": "Use the attached source image and generate the requested variation.",
  "mode": "manual"
}
```

#### Windows

```json
{
  "image": "C:\\path\\to\\source.png",
  "prompt": "Use the attached source image and generate the requested variation.",
  "mode": "manual"
}
```

The `image` field is a single file path string. Use `sourceImages` only for the sequence workflow.

For `navoke.chatgpt.extension-image-sequence`, the CLI input should treat `masterPromptSuffix` as part of the optional setup prompt, not as a sequence prompt. The renderer pre-fills this value when a setup prompt is entered, but CLI runs only receive what is present in the JSON input. When `masterPrompt` is non-empty and you want image-only sequence behavior, include the suffix explicitly:

#### Linux

```json
{
  "sourceImages": ["/path/to/character.png"],
  "masterPrompt": "Use the attached source image as the identity reference for the whole sequence.",
  "masterPromptSuffix": "Only generate images, one at a time, no text responses after the first response to this message. Respond \"Ready\" when you're ready to proceed.",
  "prompts": [
    "Change the perspective to back view. Do not change the character.",
    "Change the perspective to side view. Do not change the character."
  ],
  "mode": "manual"
}
```

#### Windows

```json
{
  "sourceImages": ["C:\\path\\to\\character.png"],
  "masterPrompt": "Use the attached source image as the identity reference for the whole sequence.",
  "masterPromptSuffix": "Only generate images, one at a time, no text responses after the first response to this message. Respond \"Ready\" when you're ready to proceed.",
  "prompts": [
    "Change the perspective to back view. Do not change the character.",
    "Change the perspective to side view. Do not change the character."
  ],
  "mode": "manual"
}
```

The workflow appends `masterPromptSuffix` to `masterPrompt` only when both are non-empty. It does not append the suffix to each item in `prompts`, and it has no effect when the setup prompt is blank.

If a run reaches `waiting_manual`, complete the requested browser action in the app or target browser, then run `navoke --project <project-dir> resume <runId>` and continue watching.

### Agent Skill

The desktop app opens Agent Setup on first run. It can install or update the Navoke skill for Codex and Claude Code, create a self-contained `navoke` launcher, and add that launcher to the user `PATH`. Agent Setup remains available from the app toolbar, and the app shows a status banner when a selected integration is missing or outdated.

The repo also includes synchronized project skill copies at `.agents/skills/navoke` and `.claude/skills/navoke`. Use these for source development or manual installation.

For per-user global install across projects:

#### Linux

```bash
# Codex: personal skills live under ~/.agents/skills
codexSkills="$HOME/.agents/skills"
mkdir -p "$codexSkills"
cp -R ".agents/skills/navoke" "$codexSkills/"

# Claude Code: personal skills live under ~/.claude/skills
claudeSkills="$HOME/.claude/skills"
mkdir -p "$claudeSkills"
cp -R ".claude/skills/navoke" "$claudeSkills/"
```

#### Windows (PowerShell)

```powershell
# Codex: personal skills live under ~/.agents/skills
$codexSkills = Join-Path $HOME ".agents\skills"
New-Item -ItemType Directory -Force $codexSkills | Out-Null
Copy-Item -Recurse -Force ".agents\skills\navoke" (Join-Path $codexSkills "navoke")

# Claude Code: personal skills live under ~/.claude/skills
$claudeSkills = Join-Path $HOME ".claude\skills"
New-Item -ItemType Directory -Force $claudeSkills | Out-Null
Copy-Item -Recurse -Force ".claude\skills\navoke" (Join-Path $claudeSkills "navoke")
```

Manual skill copies do not install the CLI. When developing from source, build and link the CLI as described above. With the Windows desktop installation, use Agent Setup so the skill and launcher are installed together.

## Selector Calibration

Browser workflow selectors should be calibrated with Workflow Lab and proven through the installed app runtime with the Navoke CLI. The repeatable loop is documented in [Workflow Lab And Navoke CLI Plugin Calibration Loop](Docs/workflow-lab-navoke-cli-plugin-calibration.md).

```text
navoke --project <project-dir> run <workflowId> --input input.json --agent codex --name "Selector calibration"
navoke --project <project-dir> watch <runId>
navoke --project <project-dir> get <runId>
```

For permitted automation, inspect the failed state in Workflow Lab or a run trace, correct the plugin and verify its output. Start new browser plugins on integrated Chromium.

## Adding Workflows

See `AGENTS.md` for the authoring contract and [browser plugin guidance](Docs/chromium-plugins.md) for SDK choices.

## Integrated browser

Open a project, choose **Browser**, enter a trusted HTTPS address and sign in on the site. Use **+** for another tab. Switch to Runs and back to return to the same page. For compatible browser-profile workflows, select **Use the integrated browser** to run in a dedicated visible tab with the same sign-in. Other profiles retain their original backends. See the [Hunyuan integration notes](Docs/integrated-browser-hunyuan.md).

Workflow tabs are view-only during automation. Choose **Pause and interact** and wait for the manual prompt before making changes. Choose **Resume workflow** when ready. Resubmission creates a fresh run and may repeat work already accepted by a service.

All preview tabs and projects share one local Electron session, separate from the desktop UI, regular Chrome and Playwright profiles. Revisit a site after restarting Navoke to reuse persistent site data. Open tabs and session-only cookies may be lost on exit. Close Workflow Lab sessions and finish active browser runs first. **Clear session** closes all preview tabs and clears their local site data. It does not delete downloaded files or revoke remote account access.

The preview supports standard HTTPS ports, file pickers and prompted downloads. Pop-ups, device permissions and direct IP addresses are blocked. Some identity providers disallow embedded sign-in. Use the provider's supported browser or API if sign-in fails. The offline integration test covers simulated site state and file transfers, not live provider compatibility.
