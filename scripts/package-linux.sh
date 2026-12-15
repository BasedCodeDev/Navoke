#!/usr/bin/env bash
set -euo pipefail

version=$(node -p 'require("./package.json").version')
name="Navoke-Setup-$version-linux-x64.run"
cp public/assets/app-icon.png release/linux-unpacked/navoke.png
cd release
test -x linux-unpacked/navoke
test ! -e linux-unpacked/resources/plugins
test -s linux-unpacked/resources/agent-skills/navoke/SKILL.md
node -e 'require("@electron/asar").extractFile("linux-unpacked/resources/app.asar", "dist/cli/index.js")'
test ! -e linux-unpacked/resources/extension
test -x linux-unpacked/resources/playwright-browsers/chromium-*/chrome-linux64/chrome
test -x linux-unpacked/resources/playwright-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell

payload=$(mktemp ./payload.XXXXXXXX)
trap 'rm -f "$payload"' EXIT
tar -C linux-unpacked --owner=0 --group=0 --numeric-owner --exclude=resources/playwright-browsers/.links -cf - . | gzip -1 > "$payload"
digest=$(sha256sum "$payload" | cut -d' ' -f1)
sed "s/@SHA256@/$digest/" ../build/install-linux.sh > "$name.tmp"
cat "$payload" >> "$name.tmp"
chmod +x "$name.tmp"
mv "$name.tmp" "$name"
sha256sum "$name" | tee "$name.sha256"
