# Navoke 0.4.0

Navoke can now update itself on Linux and Windows x64. It checks GitHub Releases on startup. Use the download icon in the toolbar to **Check for updates** at any time.

## Installing this version

If you have 0.3.0 or earlier, finish your workflows and quit Navoke. Install 0.4.0 manually in the same location to enable future in-app updates. Keep your projects outside the application directory.

- **Windows x64** · Download [Navoke Setup](https://github.com/BasedCodeDev/Navoke/releases/download/v0.4.0/Navoke-Setup-0.4.0-x64.exe) and choose the per-user installation. Windows SmartScreen may ask for confirmation because the executable has no Authenticode signature.
- **Linux x64** · Download the [installer](https://github.com/BasedCodeDev/Navoke/releases/download/v0.4.0/Navoke-Setup-0.4.0-linux-x64.run) and [SHA-256 file](https://github.com/BasedCodeDev/Navoke/releases/download/v0.4.0/Navoke-Setup-0.4.0-linux-x64.run.sha256) into the same folder. Run the following as your desktop user without sudo.

```bash
sha256sum -c Navoke-Setup-0.4.0-linux-x64.run.sha256 &&
  bash Navoke-Setup-0.4.0-linux-x64.run
```

## Future updates

Review the release notes and choose **Download update** to keep working during the download. Navoke verifies the Ed25519 signature and SHA-256 checksum before installation. Save unsent edits, then choose **Install and restart**. Navoke waits for active and queued workflows, including manual steps, to finish.

Navoke keeps your projects, preferences, browser profiles and plugins. If installation or startup fails, it keeps or restores the previous app. Manage workflow plugin updates separately under **Plugins**.

See [application updates and recovery](https://github.com/BasedCodeDev/Navoke/blob/v0.4.0/Docs/application-updates.md) for verification instructions. If you are upgrading from before 0.3.0, also review the [Chromium migration notes](https://github.com/BasedCodeDev/Navoke/releases/tag/v0.3.0).
