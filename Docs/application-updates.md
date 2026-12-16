# Navoke application updates

The updater supports managed per-user Linux and Windows x64 installs. Existing 0.3.0 downloads predate this feature. Install the first updater-enabled release manually and keep using the same profile and installation location. Builds from source and unpacked copies cannot replace the application.

## Using the updater

Navoke checks the latest published stable release of [BasedCodeDev/Navoke](https://github.com/BasedCodeDev/Navoke/releases) once after startup. The download icon in the main toolbar also lets you **Check for updates**, including before you open a project. A banner shows a newer version and expandable release notes. Automatic check failures stay quiet. Use the toolbar to retry or see the error.

Choose **Download update** to fetch the full installer in the background. You can hide the banner and keep working. Allow space on the installation volume for the installer, an unpacked copy and a temporary runtime. After verification, choose **Install and restart** once. Navoke prepares the new files and waits for active and queued workflows, including manual steps, to finish. It also waits for project switches and plugin changes. Finish any manual steps normally. The update proceeds automatically as soon as Navoke is idle. Save unsent form edits first.

Projects, preferences, persistent browser profiles and installed plugins remain in their existing locations. Keep them outside the app directory, which belongs to the installer. Open browser tabs and unsaved forms may close on restart. Use **Plugins** separately to check plugin versions, review changes and roll them back.

## Release configuration

1. Generate an Ed25519 key pair in a protected environment outside this checkout. For example, use `openssl genpkey -algorithm ED25519 -out private.pem` and `openssl pkey -in private.pem -pubout -out public.pem`. Back up the signing key securely.
2. Set the GitHub Actions repository variable `NAVOKE_UPDATE_PUBLIC_KEY` to the complete SPKI public PEM. Set the Actions secret `NAVOKE_UPDATE_PRIVATE_KEY` to the corresponding PKCS#8 private PEM. Protect release tags and restrict release workflow access. Keep the same verification key across releases. Replacing it outright requires a manual reinstall for existing clients.
3. Build a versioned release with the existing installer workflow after approval. The build embeds the public key inside app.asar. A missing key fails release builds. Local and pull request builds may omit it and will refuse in-app downloads. The signing step alone receives the private key. It rehashes each downloaded installer, checks its exact filename and checksum, signs the original checksum bytes and verifies the result with the public key.
4. Review the draft and its six files before publishing. For each of `Navoke-Setup-VERSION-linux-x64.run` and `Navoke-Setup-VERSION-x64.exe`, include the matching `.sha256` and binary `.sha256.sig`. Use a stable `vMAJOR.MINOR.PATCH` tag matching package.json. The existing manual Linux backfill uploads three Linux assets directly to a selected release and requires separate approval. Website deployment is independent.

The [Navoke release public key](navoke-update-public.pem) has SHA-256 fingerprint `3e5f98626afb3bd2541ac1ac5ce8db0d856a8f3fe3b25d2ce40a91b1b333a914` over the DER-encoded SPKI. Save a trusted copy as `public.pem`.

If Linux CI fails after both Windows jobs pass, create an empty draft for the original tag. Run the installer workflow manually with the tag and the successful Windows build’s workflow run ID in `windows_run`. This validates the original source, rebuilds Linux, downloads the exact Windows artifact from the tag run and signs both checksums. Recovery refuses a published or nonempty draft. Leave `windows_run` blank for a Linux-only backfill.

For offline verification, set `file` to the installer filename and run `openssl pkeyutl -verify -pubin -inkey public.pem -rawin -in "$file.sha256" -sigfile "$file.sha256.sig"` with a trusted copy of the public key, then `sha256sum -c "$file.sha256"` from the download directory. Preserve checksum line endings. These signatures cover the versioned filename and installer digest. Release notes come from GitHub and render as plain text. Windows Authenticode and SmartScreen are separate.

## Recovery and validation

The app streams into a private sibling directory, checks size and SHA-256 against the signed checksum and hashes the file again before execution. The Linux installer has a separate staging mode. On Windows a private copy named `navoke-stage.exe` extracts the embedded application and uninstaller without running normal uninstall hooks. Ordinary installer launches still use the regular install flow.

The detached recovery process runs outside the app directory. It waits for a clean shutdown, moves the old app to `previous`, moves the staged app into the original path and launches it. A successful start requires the expected PID and version, main-process initialization, reopening the last available project and a rendered app with a working configuration bridge. If the swap fails, startup exits or no acknowledgement arrives within 90 seconds, the helper restores and relaunches the prior app. A failure during staging leaves the current app running. Rollback replaces binaries only. Keep data migrations backward compatible.

An OS power loss or a filesystem that refuses the recovery rename can interrupt the helper. With Navoke closed, check for a sibling `.navoke-update-*` directory and preserve any `previous` directory and `failure.log`. Restore the previous app to the original location or reinstall a trusted version. Keep the user profile and projects intact.

Run `npm run typecheck`, `npm test`, `npm run build` and `npx playwright test integrated-browser github-plugins --workers=1`. After packaging, `node scripts/check-app-update.cjs` runs the local signed upgrade test on a Linux desktop or disposable Windows CI runner. The test gives a private installed copy an older fixture version and ephemeral public key, substitutes local GitHub responses, runs a workflow through a manual wait, forces a failed launch, then upgrades to the unmodified candidate. It checks rollback, settings, persistent cookies, plugin loading and run history. No test keys or test feeds ship in the candidate.
