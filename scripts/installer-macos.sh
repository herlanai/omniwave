#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
./scripts/package-macos.sh
app=dist/OmniCast.app
arch=$(lipo -archs "$app/Contents/MacOS/OmniCast")
[ "$arch" = arm64 ] || { echo "需要 arm64 版本的 OmniCast" >&2; exit 1; }
version=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$app/Contents/Info.plist")
out="dist/OmniCast-$version-macOS-$arch.pkg"
work=$(mktemp -d "${TMPDIR:-/tmp}/omnicast-installer.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir "$work/root"
ditto --norsrc --noextattr "$app" "$work/root/OmniCast.app"
pkgbuild --analyze --root "$work/root" "$work/components.plist"
# Always install in /Applications, even if a development copy is indexed.
plutil -replace 0.BundleIsRelocatable -bool false "$work/components.plist"
pkgbuild --root "$work/root" --component-plist "$work/components.plist" \
  --identifier ai.herlan.omnicast.pkg --version "$version" \
  --ownership recommended --install-location /Applications "$work/OmniCastCore.pkg"
productbuild --distribution scripts/installer/distribution.xml \
  --resources scripts/installer --package-path "$work" "$work/release.pkg"
pkgutil --expand-full "$work/release.pkg" "$work/check"
core="$work/check/OmniCastCore.pkg"
check="$core/Payload/OmniCast.app"
grep -q 'install-location="/Applications"' "$core/PackageInfo"
codesign --verify --deep --strict "$check"
cmp "$app/Contents/MacOS/OmniCast" "$check/Contents/MacOS/OmniCast"
cmp assets/OmniCast.icns "$check/Contents/Resources/OmniCast.icns"
cmp dist/tools/yt-dlp "$check/Contents/Helpers/yt-dlp"
cmp dist/tools/crispasr-macos-arm64/crispasr "$check/Contents/Helpers/crispasr"
"$check/Contents/Helpers/crispasr" --help >/dev/null 2>&1
mv "$work/release.pkg" "$out"
shasum -a 256 "$out" > "$out.sha256"
cat "$out.sha256"
