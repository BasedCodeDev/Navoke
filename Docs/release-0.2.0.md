## Navoke v0.2.0 (historical release)

The browser controller from this release is retired. See [current migration guidance](chromium-plugins.md).

Navoke now has a per-user Linux x64 installer, keeps run history portable when projects move, and installs workflow plugins from public GitHub repositories.

### Upgrading from v0.1.4

- **Plugins are distributed separately.** Fresh installations start empty. Existing installed plugins stay in place. Open [the plugin directory](https://navoke.basedcode.dev/plugins/), copy a repository link and paste it into **Plugins** in an open project. Review the source and capabilities before installing. Plugins run with Navoke’s permissions.
- **Moving a project** between Windows and Linux now preserves project-relative run and artifact paths. Navoke attempts to recover older absolute paths when files can be identified safely. Keep the project metadata and run folders together.

### Workflow and CLI improvements

- Install [ChatGPT](https://github.com/BasedCodeDev/Navoke.ChatGPT), [Hunyuan](https://github.com/BasedCodeDev/Navoke.Hunyuan) and [Model Renderer](https://github.com/BasedCodeDev/Navoke.ModelRenderer) directly from GitHub. Review the exact snapshot of main, check for newer versions manually and roll back one version. Finish queued, running or paused work before updating.
- Use `navoke --project <directory> plugin-install <repository-url>` for interactive installation. Unattended requests return a preview requiring approval.
- Agent Setup supports Linux CLI launchers. Managed browser sessions support workflows such as Hunyuan generation and inspection.

### Downloads

**Windows x64** — Download [Navoke-Setup-0.2.0-x64.exe](https://github.com/BasedCodeDev/Navoke/releases/download/v0.2.0/Navoke-Setup-0.2.0-x64.exe) and the [SHA-256 checksum](https://github.com/BasedCodeDev/Navoke/releases/download/v0.2.0/Navoke-Setup-0.2.0-x64.exe.sha256). This installer is unsigned. Windows SmartScreen may ask for confirmation.

**Linux x86_64** — Download [Navoke-Setup-0.2.0-linux-x64.run](https://github.com/BasedCodeDev/Navoke/releases/download/v0.2.0/Navoke-Setup-0.2.0-linux-x64.run) and the [SHA-256 checksum](https://github.com/BasedCodeDev/Navoke/releases/download/v0.2.0/Navoke-Setup-0.2.0-linux-x64.run.sha256). This unsigned installer targets glibc-based Linux desktops with Electron and Chromium system libraries and unprivileged user namespaces. Run these commands in the download folder as your desktop user, without sudo.

```bash
sha256sum -c Navoke-Setup-0.2.0-linux-x64.run.sha256 &&
  bash Navoke-Setup-0.2.0-linux-x64.run
```

Open Navoke from the application menu or run `~/.local/opt/navoke/navoke`. The package includes Chromium, the unpacked browser extension, CLI and agent skill. Use **Agent Setup** for the CLI launcher and skills. Install workflow plugins separately. Close the app before upgrading and reload the extension afterward.

[Linux requirements and uninstall instructions](https://github.com/BasedCodeDev/Navoke#linux-installer) · [Run from source](https://github.com/BasedCodeDev/Navoke/tree/v0.2.0#run-on-linux)

The separate Model Renderer plugin has a known Linux FBX preview issue in headless testing.

[Full changes since v0.1.4](https://github.com/BasedCodeDev/Navoke/compare/v0.1.4...v0.2.0)
