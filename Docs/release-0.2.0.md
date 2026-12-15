## Navoke v0.2.0 (historical release)

The browser controller from this release is retired. See [current migration guidance](chromium-plugins.md).

Navoke now runs from source on Linux, keeps run history portable when projects move, and installs workflow plugins from public GitHub repositories.

### Upgrading from v0.1.4

- **Plugins are distributed separately.** Fresh installations start empty. Existing installed plugins stay in place. Open [the plugin directory](https://navoke.basedcode.dev/plugins/), copy a repository link and paste it into **Plugins** in an open project. Review the source and capabilities before installing. Plugins run with Navoke’s permissions.
- **Moving a project** between Windows and Linux now preserves project-relative run and artifact paths. Navoke attempts to recover older absolute paths when files can be identified safely. Keep the project metadata and run folders together.

### Workflow and CLI improvements

- Install [ChatGPT](https://github.com/BasedCodeDev/Navoke.ChatGPT), [Hunyuan](https://github.com/BasedCodeDev/Navoke.Hunyuan) and [Model Renderer](https://github.com/BasedCodeDev/Navoke.ModelRenderer) directly from GitHub. Review the exact snapshot of main, check for newer versions manually and roll back one version. Finish queued, running or paused work before updating.
- Use `navoke --project <directory> plugin-install <repository-url>` for interactive installation. Unattended requests return a preview requiring approval.
- Agent Setup supports Linux CLI launchers. Managed browser sessions support workflows such as Hunyuan generation and inspection.

### Downloads

**Windows x64** — Download [Navoke-Setup-0.2.0-x64.exe](https://github.com/BasedCodeDev/Navoke/releases/download/v0.2.0/Navoke-Setup-0.2.0-x64.exe) and the [SHA-256 checksum](https://github.com/BasedCodeDev/Navoke/releases/download/v0.2.0/Navoke-Setup-0.2.0-x64.exe.sha256). This installer is unsigned. Windows SmartScreen may ask for confirmation.

**Linux x86_64** — The first Linux installer is available with [Navoke 0.3.0](https://github.com/BasedCodeDev/Navoke/releases/tag/v0.3.0). [Run from source](https://github.com/BasedCodeDev/Navoke/tree/v0.2.0#run-on-linux) on a graphical desktop with Node.js 22 and npm.

```bash
git clone --branch v0.2.0 --depth 1 https://github.com/BasedCodeDev/Navoke.git
cd Navoke
npm ci
npm start
```

For Playwright plugins, also run `npx playwright install chromium`. The Model Renderer plugin has a known Linux FBX preview issue in headless testing.

[Full changes since v0.1.4](https://github.com/BasedCodeDev/Navoke/compare/v0.1.4...v0.2.0)
