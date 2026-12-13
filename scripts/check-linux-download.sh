#!/usr/bin/env bash
set -euo pipefail

cd dist/website
name="Navoke-Setup-$(node -p 'require("../../package.json").version')-linux-x64.run"
grep -Fq "href=\"./downloads/$name\"" index.html
grep -Fq "href=\"./downloads/$name.sha256\"" index.html
cd downloads
sha256sum -c "$name.sha256"

home=$(mktemp -d)
trap 'rm -rf -- "$home"' EXIT
export HOME="$home/test user"
export XDG_DATA_HOME="$HOME/.local/share"
app="$HOME/.local/opt/navoke"
mkdir -p "$app"
if bash "$name"; then
  echo "Installer replaced an unmanaged directory" >&2
  exit 1
fi
rmdir "$app"
bash "$name"
test -x "$app/navoke"
test -f "$app/resources/app.asar"
test -f "$app/resources/extension/manifest.json"
grep -Fq "Exec=\"$app/navoke\"" "$XDG_DATA_HOME/applications/dev.basedcode.navoke.desktop"

touch "$app/old-file"
head -c 4096 "$name" > "$home/truncated.run"
if bash "$home/truncated.run"; then
  echo "A truncated installer unexpectedly succeeded" >&2
  exit 1
fi
test -f "$app/old-file"
bash "$name"
test ! -e "$app/old-file"
