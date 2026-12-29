# Navoke 0.6.0

Agents can now read a workflow guide directly from the installed plugin. Run `navoke workflows` to see when to use each workflow and `navoke workflow <workflowId>` to get its full instructions, example inputs and output checks.

## Get the new guides

1. Finish active runs. In Navoke 0.4.0 or 0.5.0, choose **Check for updates**, **Download update**, then **Install and restart**. On older versions, install manually using the instructions below.
2. Open **Agent Setup** and update the Navoke skill for Codex or Claude Code. Start a new agent session to pick up the changes.
3. Under **Plugins**, check for updates and review each plugin you use. For local installs, update from the corresponding plugin folder. Saved library entries and run recovery can require the original plugin version.

## What's included

- [ChatGPT 0.3.1](https://github.com/BasedCodeDev/Navoke.ChatGPT) explains how to choose between a single generation, independent edits, a batch and a progressive sequence. Manual mode remains the default. Optional API requests incur separate charges.
- [Hunyuan 0.6.1](https://github.com/BasedCodeDev/Navoke.Hunyuan) explains how to prepare front and back references, generate missing views independently from the same original and check the exported model.
- [Model Renderer 0.3.1](https://github.com/BasedCodeDev/Navoke.ModelRenderer) covers preview framing and geometry measurements. Its guide includes a Blender recipe for true orthographic views.

Plugin authors can supply Markdown guides with the optional `agentInstructions` mapping in `plugin.json`. Existing plugins without guides still work. Update the desktop app and plugins separately. Linux installation requires `xz`.

## Manual installation

**Windows x64** · Download [Navoke Setup](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.0/Navoke-Setup-0.6.0-x64.exe) and use the per-user installation. Windows SmartScreen may prompt because the executable has no Authenticode signature.

**Linux x64**

1. Download the [installer](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.0/Navoke-Setup-0.6.0-linux-x64.run) and its [SHA-256 file](https://github.com/BasedCodeDev/Navoke/releases/download/v0.6.0/Navoke-Setup-0.6.0-linux-x64.run.sha256) into the same folder.
2. Open that folder in your file manager and choose **Open in Terminal**. If you saved both files in Downloads, you can also open a terminal and run `cd ~/Downloads`.
3. Paste the whole command below and press Enter. Run it as your regular user **without sudo**. The installer runs only if the checksum passes.

   ```bash
   sha256sum -c Navoke-Setup-0.6.0-linux-x64.run.sha256 && bash Navoke-Setup-0.6.0-linux-x64.run
   ```

4. When the installer finishes, open **Navoke** from the applications menu or run `~/.local/opt/navoke/navoke`.

Both installers include signed checksums. See [update verification and recovery](https://github.com/BasedCodeDev/Navoke/blob/v0.6.0/Docs/application-updates.md) and [browser plugin migration](https://github.com/BasedCodeDev/Navoke/blob/v0.6.0/Docs/chromium-plugins.md).
