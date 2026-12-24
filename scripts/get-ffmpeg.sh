#!/bin/sh
# For development on Linux: points the app at the ffmpeg that is already installed. Nothing is downloaded, and this is never shipped.
# The Windows program comes from scripts/get-ffmpeg.ps1.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
ff=${OFFGRID_FFMPEG:-$(command -v ffmpeg || true)}
[ -n "$ff" ] && [ -x "$ff" ] || { echo "Install ffmpeg first (for example: sudo apt install ffmpeg)." >&2; exit 1; }
have=$("$ff" -hide_banner -encoders 2>/dev/null)
for e in libx264 libx265 libvpx libvpx-vp9 libtheora libmp3lame libvorbis libopus aac flac gif mjpeg png; do
  echo "$have" | grep -Eq "^ [A-Z.]{6} $e " || { echo "This ffmpeg can't make $e, so some tools won't work." >&2; exit 1; }
done
triple=$(rustc -vV | sed -n 's/^host: //p')
mkdir -p "$root/src-tauri/binaries"
ln -sf "$ff" "$root/src-tauri/binaries/ffmpeg-$triple"
echo "Using $ff"
