#!/bin/bash
# Build a Universal 2 app. Pass --release to also sign a GitHub update feed.
set -euo pipefail
if [[ $(uname -s) != Darwin ]]; then
  echo "SYNC NINJA requires macOS and the Xcode Command Line Tools." >&2
  exit 1
fi
release=false
if [[ "${1:-}" == --release ]]; then
  release=true
  shift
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
# Verify the official dependency before extracting or running any of its tools.
sparkle=2.11.0
sum=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e
archive="${SPARKLE_ARCHIVE:-$PWD/.build/Sparkle-$sparkle.tar.xz}"
if [[ ! -f "$archive" ]]; then
  mkdir -p "$(dirname "$archive")"
  curl --fail --location --silent --show-error --retry 3 --max-time 240 \
    --proto '=https' --proto-redir '=https' \
    "https://github.com/sparkle-project/Sparkle/releases/download/$sparkle/Sparkle-$sparkle.tar.xz" \
    --output "$tmp/sparkle.tar.xz"
  printf '%s  %s\n' "$sum" "$tmp/sparkle.tar.xz" | shasum -a 256 -c -
  cp "$tmp/sparkle.tar.xz" "$archive"
fi
printf '%s  %s\n' "$sum" "$archive" | shasum -a 256 -c -
mkdir "$tmp/sparkle" "$bundle/Contents/Frameworks"
tar -xJf "$archive" -C "$tmp/sparkle"
ditto --norsrc --noextattr --noacl "$tmp/sparkle/Sparkle.framework" "$bundle/Contents/Frameworks/Sparkle.framework"
cp "$tmp/sparkle/LICENSE" "$assets/Sparkle-LICENSE.txt"
cp src/Info.plist "$bundle/Contents/Info.plist"
cp src/*.{html,css,js,svg,icns,otf,ttf,woff2,txt} "$assets/"
cp LICENSE "$assets/LICENSE.txt"
cp THIRD_PARTY_NOTICES.md "$assets/THIRD_PARTY_NOTICES.txt"
sources=(src/*.swift)
# Optional local extension. A normal checkout builds the full MIT edition
# including the standby screen without requiring a vendor service or SDK.
if [[ -n "${SYNC_NINJA_BRANDING_DIR:-}" ]]; then
  plugin="$SYNC_NINJA_BRANDING_DIR"
  sources+=(-D BRANDING_PRO "$plugin"/native/*.swift)
  cp "$plugin"/web/{branding.js,branding.css,pro-qr.svg,pro-showcase.jpg} "$assets/"
  sed -i '' 's|<!-- stage-extensions -->|<link rel="stylesheet" href="branding.css"><script src="branding.js"></script>|' "$assets/index.html"
  sed -i '' '/<h1>SYNC NINJA/a\
<p>SYNC NINJA Pro · Optional commercial extension by DJ LOOP CHOKE. The core app is available under the MIT license.</p>
' "$assets/about.html"
fi
# Bundle the pinned 2-stem mask network. No model download at a gig.
weights="${SPLEETER_ARCHIVE:-$PWD/.build/2stems-1.4.0.tar.gz}"
if [[ ! -f "$weights" ]]; then
  mkdir -p "$(dirname "$weights")"
  curl --fail --location --silent --show-error --retry 3 --max-time 480 \
    --proto '=https' --proto-redir '=https' \
    "https://github.com/deezer/spleeter/releases/download/v1.4.0/2stems.tar.gz" \
    --output "$tmp/2stems.tar.gz"
  python3 prepare-vocals.py "$tmp/2stems.tar.gz" "$assets/VocalMask.mlmodel"
  cp "$tmp/2stems.tar.gz" "$weights"
else
  python3 prepare-vocals.py "$weights" "$assets/VocalMask.mlmodel"
fi
for arch in arm64 x86_64; do
  swiftc -O -whole-module-optimization -swift-version 5 -target "$arch-apple-macosx13.0" \
    -F "$tmp/sparkle" -framework Sparkle -Xlinker -rpath -Xlinker '@executable_path/../Frameworks' \
    "${sources[@]}" -o "$tmp/SYNC-NINJA-$arch"
done
exe="$bundle/Contents/MacOS/SYNC NINJA"
lipo -create "$tmp/SYNC-NINJA-arm64" "$tmp/SYNC-NINJA-x86_64" -output "$exe"
lipo "$exe" -verify_arch arm64 x86_64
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

if $release; then
  account="${SPARKLE_ACCOUNT:-local.syncninja.stage.releases}"
  tools="$tmp/sparkle/bin"
  pub=$(/usr/libexec/PlistBuddy -c 'Print :SUPublicEDKey' "$dest/Contents/Info.plist")
  if [[ "$("$tools/generate_keys" --account "$account" -p)" != "$pub" ]]; then
    echo "This Mac does not have the matching release key." >&2
    exit 1
  fi
  version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$dest/Contents/Info.plist")
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
  repo=https://github.com/harrychen501-debug/sync-ninja
  name="SYNC-NINJA-$version-macOS-universal.zip"
  mkdir "$tmp/release"
  ditto -c -k --keepParent --norsrc --noextattr --noacl "$dest" "$tmp/release/$name"
  "$tools/generate_appcast" --account "$account" --maximum-deltas 0 \
    --download-url-prefix "$repo/releases/download/v$version/" "$tmp/release"
  "$tools/sign_update" --account "$account" --verify "$tmp/release/appcast.xml"
  (cd "$tmp/release" && shasum -a 256 "$name" > SHA256SUMS.txt)
  cp "$tmp/release/$name" "$tmp/release/SHA256SUMS.txt" "$tmp/release/appcast.xml" "$dir/"
  echo "Signed $name and appcast.xml"
fi
