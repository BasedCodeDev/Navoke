#!/usr/bin/env bash
set -euo pipefail

if [[ $(uname -s) != Linux || $(uname -m) != x86_64 || $EUID == 0 ]]; then
  echo "Run this installer as your regular desktop user on x64 Linux." >&2
  exit 1
fi

app="$HOME/.local/opt/navoke"
desktop="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$HOME/.local/opt" "$desktop"
if [[ -L $app || ( -e $app && ! -f $app/.navoke-install ) ]]; then
  echo "Refusing to replace an unmanaged installation at $app" >&2
  exit 1
fi

echo "Verifying Navoke..."
start=$(awk '/^__PAYLOAD__$/ { print NR + 1; exit }' "$0")
payload() { tail -n "+$start" "$0"; }
if [[ $(payload | sha256sum) != '@SHA256@  -' ]]; then
  echo "Incomplete or corrupt installer. Download it again." >&2
  exit 1
fi

echo "Installing Navoke..."
stage=$(mktemp -d "$HOME/.local/opt/.navoke.XXXXXXXX")
cleanup() {
  if [[ -d $stage/previous && ! -e $app ]]; then
    mv -T "$stage/previous" "$app" || return 1
  fi
  rm -rf -- "$stage"
}
trap cleanup EXIT
mkdir "$stage/new"
payload | tar -xz -C "$stage/new"
test -x "$stage/new/navoke"
touch "$stage/new/.navoke-install"
cat > "$stage/navoke.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Navoke
Exec="$app/navoke"
Icon=$app/navoke.png
Categories=Utility;
Terminal=false
DESKTOP

if [[ -d $app ]]; then mv "$app" "$stage/previous"; fi
mv -T "$stage/new" "$app"
install -m644 "$stage/navoke.desktop" "$desktop/dev.basedcode.navoke.desktop"
echo "Open Navoke from your applications menu or run $app/navoke"
exit 0
__PAYLOAD__
