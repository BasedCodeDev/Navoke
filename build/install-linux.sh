#!/usr/bin/env bash
set -euo pipefail

if [[ $(uname -s) != Linux || $(uname -m) != x86_64 || $EUID == 0 ]]; then
  echo "Run this installer as your regular desktop user on x64 Linux." >&2
  exit 1
fi
if ! command -v xz >/dev/null; then
  echo "Install xz (xz-utils on Debian and Ubuntu) and run this installer again." >&2
  exit 1
fi

app="$HOME/.local/opt/navoke"
desktop="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$HOME/.local/opt" "$desktop"
shortcut="$desktop/dev.basedcode.navoke.desktop"
exec 9<"$HOME/.local/opt"
flock -n 9 || { echo "Another Navoke installation is running." >&2; exit 1; }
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
launcher=
cleanup() {
  # Both renames stay on their respective filesystems. Until the shortcut
  # is committed, put the previous application back on any failed step.
  if [[ -n $launcher && -e $launcher && ! -d $stage/new ]]; then
    mv -T "$app" "$stage/new" || return 1
  fi
  if [[ -d $stage/previous && ! -e $app ]]; then
    mv -T "$stage/previous" "$app" || return 1
  fi
  if [[ -n $launcher ]]; then rm -f -- "$launcher"; fi
  rm -rf -- "$stage"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
mkdir "$stage/new"
payload | tar -xJ -C "$stage/new"
test -x "$stage/new/navoke"
touch "$stage/new/.navoke-install"
# In-app upgrades keep the live app and desktop entry in place until
# the detached updater can swap directories after a clean shutdown.
if [[ ${1:-} == --navoke-stage ]]; then
  destination="$(dirname -- "$0")/new"
  test ! -e "$destination"
  mv -T "$stage/new" "$destination"
  exit 0
fi
launcher=$(mktemp "$desktop/.navoke.XXXXXXXX")
cat > "$launcher" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Navoke
Exec="$app/navoke"
Icon=$app/navoke.png
Categories=Utility;
Terminal=false
DESKTOP

chmod 644 "$launcher"
if [[ -d $app ]]; then mv -T "$app" "$stage/previous"; fi
mv -T "$stage/new" "$app"
mv -T "$launcher" "$shortcut"
echo "Open Navoke from your applications menu or run $app/navoke"
exit 0
__PAYLOAD__
