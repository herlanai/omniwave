#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist/tools
archive=dist/tools/crispasr.tar.gz
digest=7b04a0ad344293f360636985e26a02efb8ef7f84fa2def991eaa3f4237f105dc
verify() {
  printf '%s  %s\n' "$digest" "$1" | shasum -a 256 -c -
}
if ! test -f "$archive" || ! verify "$archive"; then
  tmp=$(mktemp dist/tools/crispasr.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 -fLSs https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.54/crispasr-macos-arm64.tar.gz -o "$tmp"
  verify "$tmp"
  mv "$tmp" "$archive"
fi
tar -xzf "$archive" -C dist/tools
