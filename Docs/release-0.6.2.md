# Navoke 0.6.2

New Run now shows workflows designed for the form. Plugin authors can mark diagnostics, CLI-only workflows and disabled entries with [launchMode](https://github.com/BasedCodeDev/Navoke/blob/v0.6.2/Docs/workflow-plugin-architecture.md#workflow-visibility). Workflows without that setting remain visible. The CLI still lists every workflow.

The shared agent skill now checks existing plugins, workflows and saved presets before creating another package. It also asks agents to verify earlier submissions before retrying a failed run.

After restarting, open **Agent Setup** to update the shared skill. This release leaves installed plugins and saved projects in place.

Finish active runs before installing. In Navoke 0.4.0 or later, choose **Check for updates**, **Download update**, then **Install and restart**. Linux installation requires `xz`.

## Manual installation

**Windows x64** · Download [Navoke Setup](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.2/Navoke-Setup-0.6.2-x64.exe) and use the per-user installation. Windows SmartScreen may prompt because the executable has no Authenticode signature.

**Linux x64**

1. Download the [installer](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.2/Navoke-Setup-0.6.2-linux-x64.run) and its [SHA-256 file](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.2/Navoke-Setup-0.6.2-linux-x64.run.sha256) into the same folder.
2. Open that folder in your file manager and choose **Open in Terminal**. If you saved both files in Downloads, you can also open a terminal and run `cd ~/Downloads`.
3. Paste the whole command below and press Enter. Run it as your regular user **without sudo**. The installer runs only if the checksum passes.

   ```bash
   sha256sum -c Navoke-Setup-0.6.2-linux-x64.run.sha256 && bash Navoke-Setup-0.6.2-linux-x64.run
   ```

4. When the installer finishes, open **Navoke** from the applications menu or run `~/.local/opt/navoke/navoke`.

Both installers include signed checksums. See [update verification and recovery](https://github.com/BasedCodeDev/Navoke/blob/v0.6.2/Docs/application-updates.md) and [browser plugin migration](https://github.com/BasedCodeDev/Navoke/blob/v0.6.2/Docs/chromium-plugins.md).
