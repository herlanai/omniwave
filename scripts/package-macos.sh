#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
app="dist/OmniWave.app"
./scripts/prepare-youtube.sh
mkdir -p "$app/Contents/Helpers"
cp dist/tools/yt-dlp "$app/Contents/Helpers/yt-dlp"
mkdir -p "$app/Contents/MacOS"
mkdir -p "$app/Contents/Resources"
cp assets/OmniWave.icns "$app/Contents/Resources/"
./scripts/prepare-ffmpeg.sh
cp dist/tools/ffmpeg "$app/Contents/Helpers/"
cp assets/FFmpeg-*.txt "$app/Contents/Resources/"
./scripts/prepare-asr.sh
engine=dist/tools/crispasr-macos-arm64
cp "$engine/crispasr" "$engine/libc2pa_c.dylib" "$app/Contents/Helpers/"
mkdir -p "$app/Contents/Resources/CrispASR"
cp "$engine/LICENSE" "$engine/THIRD_PARTY_NOTICES.txt" "$app/Contents/Resources/CrispASR/"
./scripts/go-macos.sh build -trimpath -ldflags="-s -w" -o "$app/Contents/MacOS/OmniWave" .
mkdir -p "$app/Contents/Resources/Mili-TTS"
cp web/public/mili/LICENSE web/public/mili/NOTICE "$app/Contents/Resources/Mili-TTS/"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>OmniWave</string>
<key>CFBundleIdentifier</key><string>ai.herlan.omniwave</string>
<key>CFBundleIconFile</key><string>OmniWave.icns</string>
<key>CFBundleName</key><string>OmniWave</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.5.17</string>
<key>CFBundleVersion</key><string>35</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
