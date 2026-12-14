#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
./scripts/package-macos.sh
app=dist/OmniWave.app
arch=$(lipo -archs "$app/Contents/MacOS/OmniWave")
[ "$arch" = arm64 ] || { echo "需要 arm64 版本的 OmniWave" >&2; exit 1; }
version=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$app/Contents/Info.plist")
out="dist/OmniWave-$version-macOS-$arch.dmg"
work=$(mktemp -d "${TMPDIR:-/tmp}/omniwave-dmg.XXXXXX")
root="$work/root"
volume="$work/volume"
mounted=false
cleanup() {
  if [ "$mounted" = true ]; then
    hdiutil detach "$volume" >/dev/null || return
  fi
  rm -rf "$work"
}
trap cleanup EXIT
attach() {
  mkdir -p "$volume"
  hdiutil attach -nobrowse -mountpoint "$volume" "$@"
  mounted=true
}
detach() {
  hdiutil detach "$volume"
  mounted=false
}

# Two pure-Python build tools, loaded from verified wheels without installing
# anything into the user's Python environment or the shipped application.
mkdir -p dist/tools/dmg
wheel() {
  path="dist/tools/dmg/${1##*/}"
  if ! echo "$2  $path" | shasum -a 256 -c - >/dev/null 2>&1; then
    curl -fsSL --retry 3 "https://files.pythonhosted.org/packages/$1" -o "$work/tool.whl"
    echo "$2  $work/tool.whl" | shasum -a 256 -c - >/dev/null
    mv "$work/tool.whl" "$path"
  fi
  printf '%s' "$PWD/$path"
}
store=$(wheel 47/bf/b1c10362a0d670ee8ae086d92c3ab795fca2a927e4ff25e7cd15224d3863/ds_store-1.3.1-py3-none-any.whl \
  fbacbb0bd5193ab3e66e5a47fff63619f15e374ffbec8ae29744251a6c8f05b5)
aliaslib=$(wheel 39/a1/4136777ed6a56df83e7c748ad28892f0672cbbcdc3b3d15a57df6ba72443/mac_alias-2.2.2-py3-none-any.whl \
  504ab8ac546f35bbd75ad014d6ad977c426660aa721f2cd3acf3dc2f664141bd)
layout() {
  PYTHONPATH="$store:$aliaslib" /usr/bin/python3 -s scripts/installer/layout.py "$1" "$volume"
}

mkdir -p "$root/.background"
ditto --norsrc --noextattr "$app" "$root/OmniWave.app"
ln -s /Applications "$root/Applications"
swift scripts/installer/background.swift "$work"
tiffutil -cathidpicheck "$work/wave-1.tiff" "$work/wave-2.tiff" -out "$root/.background/wave.tiff"

# Lay out the actual volume so Finder's background alias survives compression.
hdiutil create -volname OmniWave -fs HFS+ -srcfolder "$root" -format UDRW "$work/layout.dmg"
attach "$work/layout.dmg"
layout write
cp assets/OmniWave.icns "$volume/.VolumeIcon.icns"
xcrun SetFile -a C "$volume"
cmp assets/OmniWave.icns "$volume/.VolumeIcon.icns"
detach
hdiutil convert "$work/layout.dmg" -format UDZO -o "$work/release.dmg"
hdiutil verify "$work/release.dmg"

# Verify the exact drag target, artwork, code signature and bundled helpers.
attach -readonly "$work/release.dmg"
test "$(readlink "$volume/Applications")" = /Applications
layout verify
cmp "$root/.background/wave.tiff" "$volume/.background/wave.tiff"
cmp assets/OmniWave.icns "$volume/.VolumeIcon.icns"
check="$volume/OmniWave.app"
codesign --verify --deep --strict "$check"
cmp "$app/Contents/MacOS/OmniWave" "$check/Contents/MacOS/OmniWave"
cmp assets/OmniWave.icns "$check/Contents/Resources/OmniWave.icns"
cmp dist/tools/ffmpeg "$check/Contents/Helpers/ffmpeg"
"$check/Contents/Helpers/ffmpeg" -version >/dev/null
cmp dist/tools/yt-dlp "$check/Contents/Helpers/yt-dlp"
cmp dist/tools/crispasr-macos-arm64/crispasr "$check/Contents/Helpers/crispasr"
"$check/Contents/Helpers/crispasr" --help >/dev/null 2>&1
detach
mv "$work/release.dmg" "$out"
shasum -a 256 "$out" > "$out.sha256"
cat "$out.sha256"
