# Navoke 0.5.0

Navoke’s Windows and Linux installers are smaller. Workflow Lab and browser plugins now use the Chromium browser already built into Navoke. You no longer need a separate automation browser or a first-run browser download.

## Before upgrading

- Finish active runs. In Navoke 0.4.0, choose **Check for updates** in the toolbar, then **Download update** and **Install and restart**. On 0.3.0 or earlier, quit Navoke and install this version manually in the same location.
- **Linux users need `xz`** for both manual and in-app installation. On Debian and Ubuntu the package is called `xz-utils`.
- **Standalone profiles and headless mode are retired.** Projects in the same Navoke user profile share one browser sign-in. Old profile folders stay on disk. Navoke does not import their cookies. Sign in through **Browser** and check the active account before running a workflow.
- Omit `profileName` and `headless` from CLI and API inputs. Update plugins that require standalone profiles. Hunyuan 0.6.0 uses integrated tabs automatically. ChatGPT 0.3.0 keeps its manual and optional API modes. Model Renderer 0.3.0 runs in an isolated local page.

## Manual installation

**Windows x64** · Download [Navoke Setup](https://github.com/BasedCodeDev/Navoke/releases/download/v0.5.0/Navoke-Setup-0.5.0-x64.exe) and use the per-user installation. Windows SmartScreen may prompt because the executable has no Authenticode signature.

**Linux x64**

1. Download the [installer](https://github.com/BasedCodeDev/Navoke/releases/download/v0.5.0/Navoke-Setup-0.5.0-linux-x64.run) and its [SHA-256 file](https://github.com/BasedCodeDev/Navoke/releases/download/v0.5.0/Navoke-Setup-0.5.0-linux-x64.run.sha256) into the same folder.
2. Open that folder in your file manager and choose **Open in Terminal**. If you saved both files in Downloads, you can also open a terminal and run `cd ~/Downloads`.
3. Paste the whole command below and press Enter. Run it as your regular user **without sudo**. The installer runs only if the checksum passes.

   ```bash
   sha256sum -c Navoke-Setup-0.5.0-linux-x64.run.sha256 && bash Navoke-Setup-0.5.0-linux-x64.run
   ```

4. When the installer finishes, open **Navoke** from the applications menu or run `~/.local/opt/navoke/navoke`.

Both installers include signed checksums. See [update verification and recovery](https://github.com/BasedCodeDev/Navoke/blob/v0.5.0/Docs/application-updates.md) and [browser plugin migration](https://github.com/BasedCodeDev/Navoke/blob/v0.5.0/Docs/chromium-plugins.md).
