# Navoke 0.3.0

Navoke now opens Chromium tabs inside the desktop app. Workflow Lab and automated workflows can share a persistent sign-in with the Browser view. Complete sign-in and verification yourself. Browser data is shared across projects in the same Navoke profile. Finish active sessions before using **Clear session**.

## Linux x64 installer

Download the [Linux installer](https://github.com/BasedCodeDev/Navoke/releases/download/v0.3.0/Navoke-Setup-0.3.0-linux-x64.run) and [SHA-256 file](https://github.com/BasedCodeDev/Navoke/releases/download/v0.3.0/Navoke-Setup-0.3.0-linux-x64.run.sha256) to the same folder. On a glibc-based x86_64 desktop, quit Navoke and run these commands there without sudo.

```bash
sha256sum -c Navoke-Setup-0.3.0-linux-x64.run.sha256 &&
  bash Navoke-Setup-0.3.0-linux-x64.run
```

Launch Navoke from the applications menu or run `~/.local/opt/navoke/navoke`. Chromium, the CLI and the Navoke agent skill are included. Install workflow plugins separately.

## Upgrade from 0.2.0

1. Finish active jobs, save exports and back up projects before updating. Run history and artifacts remain available. Resuming an interrupted job may require the original plugin version. Check provider history before retrying a submission that might have incurred charges.
2. Install and restart Navoke 0.3.0 first. The Windows and Linux x64 installers are unsigned. Verify your download against the accompanying SHA-256 file.
3. In **Plugins**, review and approve each update from its existing source. For a new install, paste the linked repository URL. Only install plugins you trust. Plugins execute locally with application privileges.
4. Sign in through **Browser**. Chrome sign-ins are separate. The Chrome extension and controller have been removed. You may uninstall the old add-on yourself. Replace any plugin that requests it. Compatible API 1 plugins still work. The versions below require plugin API 2, introduced in Navoke 0.3.0.

| Plugin | What changes |
| --- | --- |
| [Hunyuan 0.6.0](https://github.com/BasedCodeDev/Navoke.Hunyuan) | Choose **Use the integrated browser** for Studio generation and inspection. Named Playwright profiles remain available. Review checkpoints before resubmitting. |
| [ChatGPT 0.3.0](https://github.com/BasedCodeDev/Navoke.ChatGPT) | All four workflows keep their historical IDs. Browser mode is manual by default. Attach inputs, submit prompts, save the images and resume to import them. Unattended browser submission and extraction have ended. |
| [Model Renderer 0.3.0](https://github.com/BasedCodeDev/Navoke.ModelRenderer) | Rendering and geometry analysis now use isolated offscreen Chromium pages. No browser login is needed. |

**Optional ChatGPT API mode is billed separately from ChatGPT subscriptions.** Selecting API mode sends inputs to the OpenAI Images API using `OPENAI_API_KEY` in the desktop environment. Keep keys out of project files. Canceling a local workflow cannot retract a remote request.

See the [browser migration guide](https://github.com/BasedCodeDev/Navoke/blob/v0.3.0/Docs/chromium-plugins.md) for SDK changes and verification details.
