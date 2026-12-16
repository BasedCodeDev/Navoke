# Navoke installer size

The Linux x64 build can keep both browser backends available offline with a 212 MiB download. The biggest remaining choice is whether people who only use integrated tabs should also download standalone Chromium.

## Measurements

These local builds use Navoke 0.3.0, Electron 41.5.0 and Playwright 1.59.1. Sizes are in MiB. The baseline came from the existing 0.3.0 Linux build. The smaller build is a local candidate.

| Linux x64 build | Download | Unpacked |
| --- | ---: | ---: |
| Original, gzip level 1 | 452.9 | 1,071.8 |
| Removed duplicate files, gzip level 1 | 315.7 | 717.0 |
| Same reductions, XZ level 6 | 212.3 | 717.0 |

The standalone headless shell accounted for 255.3 MiB on disk. Playwright now uses the same full Chromium executable for visible and headless profiles, including direct SDK launches. Electron still runs the app and integrated tabs.

The application archive fell from 123.8 to 24.2 MiB. Vite already bundles renderer code such as Model Viewer, Lucide and Three.js. Packaging keeps the license files, the separate Three.js assets used by plugins, and the Node WebAssembly build of sql.js.

XZ saves another 103 MiB on the download. It takes longer to compress and requires `xz` on the installing machine. Windows NSIS uses its own compression. The shared file exclusions apply to Windows too. An older local Windows build contained 264.8 MiB of headless shell files for the same Playwright browser revision (1217). Measure the Windows installer separately on a Windows runner.

## Further reduction

Excluding `resources/playwright-browsers` in a compression experiment produced a **92.2 MiB** XZ payload and left **344.2 MiB** unpacked. This was a size measurement only. Standalone profiles and Playwright Lab sessions need those files.

Keep the full package for offline use. If a smaller initial download is a priority, offer the matching browser revision as an optional component. That would require a clear first-use prompt, verified downloads, an offline installation path and version management across upgrades. Users who need both backends would still download roughly the same total.

## Rechecking a build

Run `npm run package:linux` and `bash scripts/check-linux-download.sh --smoke` from a graphical session. Measure the installer with `stat -c %s release/*.run` and the unpacked files with `du -sb release/linux-unpacked`. Divide bytes by 1,048,576 for MiB. Compare the same architecture and dependency versions. The package audit checks for duplicate Chromium builds, redundant renderer files and the expected SQLite runtime. The smoke test launches both Playwright modes without a development browser path override.
