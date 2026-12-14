#!/usr/bin/env bash
set -euo pipefail

name="Navoke-Setup-$(node -p 'require("./package.json").version')-linux-x64.run"
(cd release && sha256sum -c "$name.sha256")
name="release/$name"

home=$(mktemp -d)
home=$(realpath "$home")
trap 'rm -rf -- "$home"' EXIT
export HOME="$home/test user"
export XDG_DATA_HOME="$HOME/.local/share"
app="$HOME/.local/opt/navoke"
shortcut="$XDG_DATA_HOME/applications/dev.basedcode.navoke.desktop"
mkdir -p "$app"
if bash "$name"; then
  echo "Installer replaced an unmanaged directory" >&2
  exit 1
fi
rmdir "$app"

# A directory at the destination makes the final atomic rename fail.
mkdir -p "$shortcut"
if bash "$name"; then exit 1; fi
test ! -e "$app"
rmdir "$shortcut"
bash "$name"
test -x "$app/navoke"
test -f "$app/resources/app.asar"
test -f "$app/resources/extension/manifest.json"
test -s "$app/resources/agent-skills/navoke/SKILL.md"
test ! -e "$app/resources/plugins"
test -x "$app"/resources/playwright-browsers/chromium-*/chrome-linux64/chrome
test -x "$app"/resources/playwright-browsers/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell
grep -Fq "Exec=\"$app/navoke\"" "$shortcut"

touch "$app/old-file"
head -c 4096 "$name" > "$home/truncated.run"
if bash "$home/truncated.run"; then
  echo "A truncated installer unexpectedly succeeded" >&2
  exit 1
fi
test -f "$app/old-file"
# Fail each upgrade rename in turn. The old launcher and app must survive.
echo '# previous shortcut' >> "$shortcut"
cp "$shortcut" "$home/original.desktop"
mkdir "$home/bin"
cat > "$home/bin/mv" <<'SH'
#!/usr/bin/env bash
if [[ ${!#} == "$FAIL_TARGET" && $2 != */previous ]]; then exit 1; fi
exec /usr/bin/mv "$@"
SH
chmod +x "$home/bin/mv"
for target in "$app" "$shortcut"; do
  if PATH="$home/bin:$PATH" FAIL_TARGET="$target" bash "$name"; then exit 1; fi
  cmp "$shortcut" "$home/original.desktop"
  test -x "$app/navoke"
  test -f "$app/old-file"
done

bash "$name"
test ! -e "$app/old-file"
test -x "$app/navoke"
if grep -q 'previous shortcut' "$shortcut"; then exit 1; fi
if [[ ${1:-} == --smoke ]]; then
  ELECTRON_RUN_AS_NODE=1 "$app/navoke" "$app/resources/app.asar/dist/cli/index.js" --help > "$home/cli.json"
  node -e 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))' "$home/cli.json"
  node scripts/smoke-package.cjs "$app/navoke"
fi
