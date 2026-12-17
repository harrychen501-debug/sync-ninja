#!/bin/bash
# Builds for the current Mac, using only the macOS SDK and the bundled assets.
set -euo pipefail
if [[ $(uname -s) != Darwin ]]; then
  echo "SYNC NINJA requires macOS and the Xcode Command Line Tools." >&2
  exit 1
fi
dest="${1:-$PWD/SYNC NINJA.app}"
if [[ "$dest" != /* ]]; then dest="$PWD/$dest"; fi
cd "$(dirname "$0")"
if [[ "$dest" != *.app || -L "$dest" ]]; then
  echo "Provide a .app destination that is not a symlink." >&2
  exit 1
fi
if [[ -e "$dest" ]]; then
  identity=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$dest/Contents/Info.plist" 2>/dev/null || true)
  if [[ "$identity" != local.syncninja.stage ]]; then
    echo "Refusing to overwrite an unrelated app. Specify a new .app path." >&2
    exit 1
  fi
fi
dir=$(dirname "$dest")
mkdir -p "$dir"
tmp=$(mktemp -d "$dir/.sync-ninja-build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
bundle="$tmp/SYNC NINJA.app"
assets="$bundle/Contents/Resources"
mkdir -p "$assets" "$bundle/Contents/MacOS"
export COPYFILE_DISABLE=1
cp src/Info.plist "$bundle/Contents/Info.plist"
cp src/*.{html,css,js,svg,icns,otf,ttf,woff2,txt} "$assets/"
cp LICENSE "$assets/LICENSE.txt"
cp THIRD_PARTY_NOTICES.md "$assets/THIRD_PARTY_NOTICES.txt"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macosx13.0" src/*.swift -o "$bundle/Contents/MacOS/SYNC NINJA"
codesign --force --sign - "$bundle"
codesign --verify --deep --strict "$bundle"
if [[ -e "$dest" ]]; then
  mv "$dest" "$tmp/previous.app"
fi
if ! mv "$bundle" "$dest"; then
  if [[ -d "$tmp/previous.app" ]]; then
    mv "$tmp/previous.app" "$dest" || { trap - EXIT; echo "Previous build at $tmp/previous.app" >&2; }
  fi
  exit 1
fi
echo "Built $dest"
