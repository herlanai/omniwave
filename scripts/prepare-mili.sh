#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=web/public/mili
mkdir -p "$out"
site=https://kevinzhow.github.io/mili-tts/bin
repo=https://raw.githubusercontent.com/kevinzhow/mili-tts/a99a6c7405bf063d47b5ae8d4765e6f239dc392d
hf=https://huggingface.co/kevinzhow/mili-tts/resolve/5e3e9c79d4d21f04d1265e3c804919a327c05246
fetch() {
  dest="$out/$1"
  if echo "$2  $dest" | shasum -a 256 -c - >/dev/null 2>&1; then return; fi
  tmp=$(mktemp "$out/tmp.XXXXXX")
  trap 'rm -f "$tmp"' EXIT
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 --max-time 240 "$3" -o "$tmp" ||
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --max-time 240 "${4:?}" -o "$tmp"
  echo "$2  $tmp" | shasum -a 256 -c -
  mv "$tmp" "$dest"
  trap - EXIT
}
fetch runtime.js cd0c0c9bce400703b791926ff47cc1a012d59f7f794d54a66a713792c4329b08 "$site/simd-cd0c0c9bce.js"
fetch runtime.wasm a54f30ebb635c4aa0968ab2d198093608f61a467e6a31ac51ce67e3a30f627b2 "$site/simd-a54f30ebb6.wasm"
fetch yomi.gguf 7dc78a5d8e5f6b6b7859f724ca53c3cd6666f760fd0d9bf8d4330fc971e34476 "$site/yomi-7dc78a5d8e.gguf" "$hf/mili-yomi-zh/mili-yomi-zh-q4_1.gguf"
fetch suqing.gguf 4bb9cca9b5d9ebbce627920893adddd4f0a4cd34e7c550fa536871c3f342db2b "$site/suqing-4bb9cca9b5.gguf" "$hf/mili-tts-zh/mili-tts-zh-suqing-q8_0.gguf"
fetch linxi.gguf da0a7b9c4b30d4b363b5b02187fe316e71d80d660d1d8cbb46a58a53bbb7bc97 "$site/linxi-da0a7b9c4b.gguf" "$hf/mili-tts-zh/mili-tts-zh-linxi-q8_0.gguf"
fetch luchuan.gguf 52a472d3fd8bb9e5ace8933175054f165fe993551ee9b67573cf2f334b129ddc "$site/luchuan-52a472d3fd.gguf" "$hf/mili-tts-zh/mili-tts-zh-luchuan-q8_0.gguf"
fetch LICENSE 36dbd4235ba07efde1f88e70f553403b04a0d964892d21afbcdb28f41bcd3bd8 "$repo/LICENSE"
fetch NOTICE 15de23d279bfddf5c13e033e9de606f6fb657cf755ebf7ee004545136dc3545f "$repo/NOTICE"
