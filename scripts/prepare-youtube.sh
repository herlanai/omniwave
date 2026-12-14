#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist/tools
tool=dist/tools/yt-dlp
release=2026.12.12
digest=1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619
verify() {
  printf '%s  %s\n' "$digest" "$1" | shasum -a 256 -c -
}
if ! test -f "$tool" || ! verify "$tool"; then
  tmp=$(mktemp dist/tools/yt-dlp.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 -fLSs "https://github.com/yt-dlp/yt-dlp/releases/download/$release/yt-dlp_macos" -o "$tmp"
  verify "$tmp"
  chmod 755 "$tmp"
  mv "$tmp" "$tool"
fi
