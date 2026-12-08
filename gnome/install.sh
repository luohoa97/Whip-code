#!/bin/sh
# Installs the Whip-code GNOME extension for this user, with the clap
# listener from helper/ (the same one the Claude Code plugin uses).
set -e
here=$(cd "$(dirname "$0")" && pwd)
uuid=whip-code@luohoa97.github.io
dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"
case "$(uname -m)" in
  x86_64|amd64) listener="$here/../helper/clapd-linux-x86_64" ;;
  *) echo "No prebuilt clap listener for $(uname -m): build helper/clapd-rs and copy it to $dest/bin/clapd" ;;
esac
mkdir -p "$dest/bin" "$dest/sounds"
cp -R "$here/$uuid/." "$dest/"
cp "$here/../sounds/"*.wav "$here/../sounds/OPENWHIP-NOTICE.md" "$dest/sounds/"
if [ -n "$listener" ]; then
  cp "$listener" "$dest/bin/clapd"
  chmod +x "$dest/bin/clapd"
fi
echo "Installed to $dest"
echo "On Wayland, log out and back in once, then run:"
echo "  gnome-extensions enable $uuid"
