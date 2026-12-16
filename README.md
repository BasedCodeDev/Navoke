# Navoke

**Give agents an API for the apps you use.**

Turn tasks in apps without a usable API into reusable workflows. Run them in Navoke or let agents call them through its local API or CLI.

[navoke.basedcode.dev](https://navoke.basedcode.dev) · [GitHub](https://github.com/BasedCodeDev/Navoke) · [Install on Linux](#linux-installer) · [Install on Windows](#windows-installer)

Navoke is a local Electron app for running workflows. Plugins can automate browser tasks or process local files, such as rendering 3D models.

- Electron + React + Vite + TypeScript desktop shell.
- Local API server with SSE progress events.
- SQLite-compatible local metadata store via `sql.js`.
- SQLite-backed local workflow runner.
- Integrated Chromium for shared sign-in, manual workflow tabs and isolated local rendering. See [plugin migration and validation](Docs/chromium-plugins.md).
- Integrated Chromium tabs with persistent sign-in, screenshots, uploads, downloads and manual-resume checkpoints.
- Code-first plugins with guided manual steps and isolated local rendering.

## Run

```text
npm install
npm run dev
```

Project metadata is persisted locally in SQLite under `.navoke`, while each run keeps its own project-root folder and registered artifacts.

### Upgrading to 0.6.0

Finish your runs before updating. In 0.4.0 or 0.5.0, choose **Check for updates** in the toolbar. For 0.3.0 or earlier, quit Navoke and install [0.6.0](Docs/release-0.6.0.md) manually in the same per-user location.

After restarting, update the shared CLI skill in **Agent Setup** and check for each plugin update under **Plugins**. ChatGPT 0.3.1, Model Renderer 0.3.1 and Hunyuan 0.6.1 include [workflow guides](#agent-instructions-for-workflows).

Browser workflows use the shared integrated session. If you previously used a standalone profile, sign in through **Browser** and verify the active account before submitting work. See the [migration notes](Docs/chromium-plugins.md).

### Migrating from versions before 0.3.0

Finish outstanding runs first. Upgrade and restart Navoke before updating plugins. Hunyuan 0.6.1, ChatGPT 0.3.1 and Model Renderer 0.3.1 require plugin API 2. The Chrome extension has been retired. ChatGPT browser steps now require manual participation. Optional API mode is billed separately. See the [release and migration notes](Docs/release-0.3.0.md).

### Run on Linux

See the [Linux installer](#linux-installer) for the packaged build. To run v0.6.0 from source, install Git and Node.js 22 with npm, then clone the release.

```bash
git clone --branch v0.6.0 --depth 1 https://github.com/BasedCodeDev/Navoke.git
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

This checkout uses Electron’s integrated Chromium for all browser workflows. No separate browser installation is required.

Choose an empty project folder. To check the running app, open **Agent Setup**, install the CLI launcher and follow any PATH instructions it displays. Open a fresh terminal and run `navoke status`. To check project reopening, close Navoke and repeat the launch command in the original terminal so it uses the same profile.

For troubleshooting, `npm run start:core` starts Navoke with `--no-workflow-plugins`. This disables plugin installation and loading while preserving installed plugins. For the automated check, run `mise exec node@22.23.5 -- npm run test:e2e:core` from a graphical session. It uses a fresh test profile and checks project reopening, API health and empty plugin and workflow lists.

## Application updates

In updater-enabled Linux and Windows x64 installations, Navoke checks GitHub Releases on startup. Use the toolbar download icon to **Check for updates** manually. Expand **Release notes**, choose **Download update**, then **Install and restart**. Navoke verifies the signature and checksum, waits for workflows to finish and restores the previous app if startup fails. Plugin updates remain under **Plugins**.

See [application updates, signing and recovery](Docs/application-updates.md).

## Linux installer

### Install and launch

1. Download the [Navoke 0.6.0 Linux x64 installer](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.0/Navoke-Setup-0.6.0-linux-x64.run) and its [SHA-256 file](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.0/Navoke-Setup-0.6.0-linux-x64.run.sha256) into the same folder.
2. Open that folder in your file manager and choose **Open in Terminal**. If you saved both files in Downloads, you can also open a terminal and run `cd ~/Downloads`.
3. Paste the whole command below and press Enter. Run it as your regular user **without sudo**. The installer runs only if the checksum passes.

   ```bash
   sha256sum -c Navoke-Setup-0.6.0-linux-x64.run.sha256 && bash Navoke-Setup-0.6.0-linux-x64.run
   ```

4. When the installer finishes, open **Navoke** from the applications menu or run `~/.local/opt/navoke/navoke`.

Open a project, then [install the plugins](#install-workflow-plugins) you need. For current browser workflows, follow the [integrated Chromium migration guide](Docs/chromium-plugins.md). Use **Agent Setup** to install the optional CLI launcher and agent skills. Ensure `~/.local/bin` is on your PATH.

### Compatibility and prerequisites

- Use a glibc-based x86_64 desktop with X11 or Wayland. ARM and musl builds are unavailable. Navoke was tested on Omarchy x86_64.
- The desktop needs the shared libraries used by Electron and Chromium, including GTK 3, NSS, ALSA, GBM and X11 libraries, and permission to create unprivileged user namespaces. If your system restricts user namespaces, ask your administrator about sandbox support.
- The installer uses Bash, GNU coreutils, awk, tar, `xz` (`xz-utils` on Debian and Ubuntu) and `flock` (util-linux). Allow about 400 MiB of free space in your home directory in addition to the download and any previous installation. The install location must allow executable files.
- Navoke includes integrated Chromium, the CLI and the Navoke agent skill. Node.js and npm are only needed for source builds. A fresh profile has no workflow plugins.

The release also includes an [Ed25519 signature for the checksum](Docs/application-updates.md#release-configuration).

### Upgrade and uninstall

For manual upgrades, finish active runs, quit Navoke, then verify and run the new installer using its versioned filenames. The installer stages the new app before replacing the managed copy and restores the old app if the shortcut update fails. It leaves projects, preferences and installed plugins in place. Update affected plugins under **Plugins** before running them.

To uninstall, quit Navoke and remove these two items with your file manager:

- `~/.local/opt/navoke`
- `$XDG_DATA_HOME/applications/dev.basedcode.navoke.desktop` (normally `~/.local/share/applications/dev.basedcode.navoke.desktop`)

If you used Agent Setup, remove its launcher at `~/.local/bin/navoke` and its skill directories at `~/.agents/skills/navoke` or `~/.claude/skills/navoke` only if they still belong to that installation. Removing the app leaves user data intact.

### Build and verify locally

Packaging requires `xz`. See the [installer size measurements](Docs/installer-size.md).

From a clean checkout on Linux x64 with Node 22 and npm, run the following from a graphical session:

```bash
npm ci
npm run package:linux
bash scripts/check-linux-download.sh --smoke
```

The installer and checksum stay under `release/`. The check uses a temporary home, tests rollback and upgrades, then launches the installed app and exercises the CLI, plugin installation, workflow execution and Chromium. Omit `--smoke` for filesystem tests without a display.

## Windows installer

[Download Navoke v0.6.0 for Windows x64](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.0/Navoke-Setup-0.6.0-x64.exe) or [view release notes](https://github.com/BasedCodeDev/Navoke/blob/main/Docs/release-0.6.0.md). The checksum has an Ed25519 signature. The installer lacks Authenticode signing, so Windows SmartScreen may ask you to confirm that you want to run it. Install workflow plugins separately.

The Chrome extension has been retired. Upgrade affected plugins under **Plugins** before creating runs. Existing history and artifacts remain accessible. Navoke does not change your Chrome installation.

Build the x64 installer locally with:

```text
npm ci
npm run package:win
```

The installer is written to `release/Navoke-Setup-<version>-x64.exe`.

## Release process

The **Release desktop installers** workflow builds Windows and Linux once each on a version tag matching `package.json`. A single job verifies both installers, signs their checksums and creates one draft GitHub release. Configure the [update signing keys](Docs/application-updates.md#release-configuration) before tagging. Review the assets and notes before publishing.

To add Linux to an existing release that lacks all three Linux assets, run the workflow manually on a reviewed revision with the matching app source and package version. Enter the existing tag, for example `v0.3.0`. This **uploads directly to the selected release** after validation. It skips Windows and leaves existing files and notes alone. Use it only after approval. If the reviewed local installer has already been attached, skip this workflow. Update the notes from `Docs/release-0.3.0.md` separately.

## Website

The public Navoke landing page lives in `website` and builds independently from the desktop installers. The links in `website/index.html` pin a released version. Check both installers, checksums and signatures on GitHub before deploying a version change.

```text
npm run dev:site
npm run build:site
npm run preview:site
```

For a working local draft before Linux assets are public, run `npm run preview:linux` with the matching installer and checksum in `release/`. Open [the review site](http://127.0.0.1:4175/#download). This command verifies the installer and serves both Linux files locally, keeping Windows links on GitHub. The separate Pages build still uses versioned GitHub URLs for both platforms.

To check both download sections and plugin navigation in Chromium at desktop and phone sizes, run `npx playwright install chromium --no-shell` once, then `npm run test:site`. This browser is only for website development. The check validates the links locally without fetching release files.

GitHub Actions deploys the production build to GitHub Pages from `main`. To publish at `navoke.basedcode.dev`:

1. In the repository's **Settings → Pages**, select **GitHub Actions** as the source.
2. Set the custom domain to `navoke.basedcode.dev`.
3. Add a DNS `CNAME` record from `navoke` to `basedcodedev.github.io`.
4. Enable HTTPS after GitHub validates the DNS record.

The Actions-based Pages deployment does not require a repository `CNAME` file.

## CLI

The app ships a JSON-only command line interface named `navoke`. It controls the currently running desktop app through the local API, so open the Electron app and a project before using CLI commands.

For a packaged installation, use **Agent Setup**. For a source checkout, build and link the local CLI once:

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

### Agent instructions for workflows

Run `navoke workflows` to find a workflow by its description and optional `agentInstructions.summary`. Before preparing inputs, run `navoke workflow <workflowId>` to read the full guide in `workflow.agentInstructions.markdown`. Aliases resolve to the same guide. The local API serves the same list at `GET /api/workflows` and a single matching entry with its guide at `GET /api/workflows?id=<workflowId>`. An unknown ID returns an empty array.

Plugin authors can add an optional mapping to `plugin.json` using declared workflow IDs.

```json
{
  "agentInstructions": {
    "navoke.hunyuan.global.image-to-model": "skills/image-to-model.md",
    "navoke.hunyuan.global.inspect": "skills/inspect.md"
  }
}
```

Include each referenced UTF-8 Markdown file in the plugin release. Use relative paths with forward slashes inside the plugin directory. A missing, empty or invalid guide, a file over 64 KiB or a mapping for an undeclared workflow prevents loading that version. Workflows without mappings continue to work as before.

Start with an optional Markdown heading and a one-line description of when to use the workflow. Discovery shows up to 240 characters of the first nonblank, non-heading line. Then explain input preparation, useful prompt examples, common mistakes, manual steps, safe recovery and how to verify the output. For example, a model generation guide can explain how to split a turnaround into individual PNGs and check the exported model for textures.

Guides are advice from the installed plugin. They grant no permissions and do not change input validation. Run **Agent Setup** to update the shared skill once. Subsequent plugin updates and rollbacks change the available guides automatically.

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
  "pauseForManualLogin": true
}
```

#### Windows

```json
{
  "images": ["C:\\path\\to\\input.png"],
  "prompt": "Generate the requested output.",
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

Manual skill copies do not install the CLI. When developing from source, build and link the CLI as described above. With a Windows or Linux desktop installation, use Agent Setup so the skill and launcher are installed together.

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

Open a project, choose **Browser**, enter a trusted HTTPS address and sign in on the site. Use **+** for another tab. Switch to Runs and back to return to the same page. Browser workflows and Workflow Lab use dedicated tabs with the same sign-in. See the [Hunyuan integration notes](Docs/integrated-browser-hunyuan.md).

Workflow tabs are view-only during automation. Choose **Pause and interact** and wait for the manual prompt before making changes. Choose **Resume workflow** when ready. Resubmission creates a fresh run and may repeat work already accepted by a service.

When upgrading from a version with standalone profiles, finish active runs first. Older profile folders stay on disk. Navoke does not import their cookies. Sign in again in **Browser** and check the active account before submitting work. Remove `profileName` and `headless` from CLI and API inputs. Update plugins that require a standalone browser.

All preview tabs and projects share one local Electron session, separate from the desktop UI and regular Chrome. Revisit a site after restarting Navoke to reuse persistent site data. Open tabs and session-only cookies may be lost on exit. Close Workflow Lab sessions and finish active browser runs first. **Clear session** closes all preview tabs and clears their local site data. It does not delete downloaded files or revoke remote account access.

The preview supports standard HTTPS ports, file pickers and prompted downloads. Pop-ups, device permissions and direct IP addresses are blocked. Some identity providers disallow embedded sign-in. Use the provider's supported browser or API if sign-in fails. The offline integration test covers simulated site state and file transfers, not live provider compatibility.
