#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tools=dist/tools
mkdir -p "$tools"
wheel="$tools/imageio_ffmpeg-0.8.2-mac-arm64.whl"
digest=113f7c0b6ea4bbc67005ddb0d8b63ed27a35b01c13c79ea9c459442f627aa4f3
check() { echo "$digest  $wheel" | shasum -a 256 -c - >/dev/null; }
if ! check 2>/dev/null; then
  curl -fLsS --retry 3 'https://files.pythonhosted.org/packages/dc/4d/6dd3d55215c69761ffcdd5042ac761cc8b70f2777f363e0e7850336523d0/imageio_ffmpeg-0.8.2-py3-none-macosx_12_0_arm64.whl' -o "$wheel"
  check
fi
unzip -p "$wheel" 'imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0' > "$tools/ffmpeg.tmp"
chmod +x "$tools/ffmpeg.tmp"
codesign --force --sign - "$tools/ffmpeg.tmp"
mv "$tools/ffmpeg.tmp" "$tools/ffmpeg"
