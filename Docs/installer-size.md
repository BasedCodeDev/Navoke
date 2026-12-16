# Navoke installer size

The integrated-only Linux x64 build downloads **80% fewer bytes** and uses **68% less disk space** than the original 0.3.0 build. Electron supplies the only browser. The app does not download a browser on first use.

## Measurements

These local builds use Navoke 0.3.0, Electron 41.5.0 and Playwright Core 1.59.1. Sizes are in MiB. Only the first row represents the original build.

| Linux x64 build | Download | Unpacked |
| --- | ---: | ---: |
| Original, gzip level 1 | 452.9 | 1,071.8 |
| Removed headless shell and duplicate files, gzip level 1 | 315.7 | 717.0 |
| Same reductions, XZ level 6 | 212.3 | 717.0 |
| Integrated only, XZ level 6 | 88.9 | 338.3 |

The original standalone Chrome installation, headless shell and FFmpeg occupied 628 MiB on disk. Removing them leaves Electron’s Chromium for the Browser view, Workflow Lab, automated tabs, manual tabs and isolated local rendering. The app uses the pinned Playwright Core library to control a single attached tab. The Playwright test package is a development dependency.

The application archive fell from 123.8 to 18.3 MiB. Vite already bundles renderer code such as Model Viewer, Lucide and Three.js. Packaging excludes duplicate code, unused icon variants and alternate SQLite builds. It keeps license files, the separate Three.js assets used by plugins and the Node WebAssembly build of sql.js.

Linux packaging and extraction require `xz`. Windows NSIS uses its own compression. Windows uses the same browser and dependency exclusions, but its installer size needs measurement on a Windows runner.

## Upgrading

Finish active runs before upgrading. Sign in through **Browser** and check which account is active. All projects in the same Navoke user profile share that session. Old project browser profiles remain on disk and their cookies are not imported. Update plugins that require standalone profiles. See [browser plugin migration](chromium-plugins.md) for compatibility with existing workflows.

## Rechecking a build

Run `npm run package:linux` and `bash scripts/check-linux-download.sh --smoke` from a graphical session. Measure the installer with `stat -c %s release/*.run` and unpacked files with `du -sb release/linux-unpacked`. Divide bytes by 1,048,576 for MiB.

The package audit rejects a bundled Playwright browser directory, standalone launch code, duplicate renderer files and unexpected SQLite builds. Both platforms exercise integrated tabs against the installed app. Offline plugin tests covered foreground interaction, simulated Studio inspection and export, and isolated OBJ and FBX rendering.
