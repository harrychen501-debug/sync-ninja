#!/bin/bash
# Local checks only. Never connect to a running DJ app or open the stage.
set -euo pipefail
bundle="${1:-}"
if [[ -n "$bundle" && "$bundle" != /* ]]; then bundle="$PWD/$bundle"; fi
cd "$(dirname "$0")"
if [[ $(uname -s) != Darwin ]]; then
  echo "These checks require macOS, AppKit and WebKit." >&2
  exit 1
fi
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 18 ? 1 : 0)'; then
  echo "Install Node.js 18 or newer for the tests." >&2
  exit 1
fi
temp=$(mktemp -d "${TMPDIR:-/tmp}/sync-ninja-checks.XXXXXX")
trap 'rm -rf "$temp"' EXIT
if [[ -z "$bundle" ]]; then
  bundle="$temp/SYNC NINJA.app"
  bash build.sh "$bundle"
else
  codesign --verify --strict --deep "$bundle"
fi
for script in src/*.js; do node --check "$script"; done
for script in tests/*.cjs; do node "$script"; done

# Swift uses a file named main.swift as the entry point for multi-file tools.
run_swift_check() {
  local suite="$1"
  shift
  cp "tests/$suite.swift" "$temp/main.swift"
  swiftc -swift-version 5 "$@" "$temp/main.swift" -o "$temp/$suite"
  "$temp/$suite" "$bundle"
}
run_swift_check VocalAnalysis src/VocalAnalysis.swift
run_swift_check Rhythm src/Rhythm.swift
run_swift_check OSCReceive src/OSC.swift
run_swift_check Glow src/GlowFrames.swift src/GlowLink.swift src/GlowCoordinator.swift
run_swift_check Compatibility src/MiniConsole.swift
for script in tests/{LyricTiming,Readability,CJK,Dissolve,LiveVisuals}.swift; do
  swift "$script" "$bundle"
done
echo "Checking OSC reconnection and real retry delays (about 30 seconds)…"
run_swift_check OSCRecovery src/OSC.swift src/DjayLink.swift
echo "PASS — SYNC NINJA"
