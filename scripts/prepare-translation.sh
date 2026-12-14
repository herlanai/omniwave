#!/bin/sh
# Bundle Mozilla's en -> zh-Hans 2.2 model with the unmodified Bergamot worker.
# Source hashes: https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records
set -eu
cd "$(dirname "$0")/.."
out=web/public/local-mt
mkdir -p "$out" dist/tools
fetch() {
  file=$1
  digest=$2
  url=$3
  if test -f "$file" && printf '%s  %s\n' "$digest" "$file" | shasum -a 256 -c - >/dev/null; then
    return
  fi
  tmp=$(mktemp dist/tools/mt.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  curl --proto '=https' --proto-redir '=https' -fsSL --max-time 240 --retry 2 "$url" -o "$tmp"
  printf '%s  %s\n' "$digest" "$tmp" | shasum -a 256 -c -
  mv "$tmp" "$file"
  trap - EXIT
}
archive=dist/tools/bergamot-0.4.9.tgz
fetch "$archive" 9011be93222d839d7448ffdf00549d53ce8f541fd782ffc79779d1756397c41f \
  https://registry.npmjs.org/@browsermt/bergamot-translator/-/bergamot-translator-0.4.9.tgz
tar -xzf "$archive" -C "$out" --strip-components 2 package/worker
while read -r name location digest; do
  fetch "$out/$name" "$digest" "https://firefox-settings-attachments.cdn.mozilla.net/$location"
done <<'FILES'
model main-workspace/translations-models/a7ff7d5e-e67e-406c-a34b-a7edea35b10e.bin 4e5accc141373565ddc8fa1565bceaa8d0c3482a82cab8131c719ebcc6c2157c
srcvocab main-workspace/translations-models/ea98c52c-58dc-45d5-af23-38f2b029d020.spm bd9b65504acc6d9726dd281f7defc2adb7c2c22d0688fe2f84697de25197c8c5
trgvocab main-workspace/translations-models/bddbda68-d4d2-4317-a0a1-119caa47525e.spm aded6993c36e440284d11cec3f6b8aef9c0e43188a772d80be342a713adf223d
lex main-workspace/translations-models/da8fccc0-31df-4665-9703-96d36606e019.bin 4a5e5827788060f1d718a8132b69440929387514a045796e9b77f935db68c055
FILES
