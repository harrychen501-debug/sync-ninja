# Contributing to SYNC NINJA

Build with `bash build.sh` at the repository root. Use `bash test.sh` to build into a temporary folder and run all checks, or pass an existing app bundle to check it. Only the test suite uses Node.js.

## Dependencies

Build on macOS with the Xcode Command Line Tools and Python 3. The first build fetches the official [Sparkle 2.11.0](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.0) and [Deezer Spleeter 2stems](https://github.com/deezer/spleeter/releases/tag/v1.4.0) archives. Each is verified against a pinned SHA-256. For offline builds, set `SPARKLE_ARCHIVE` and `SPLEETER_ARCHIVE` to local copies of `Sparkle-2.11.0.tar.xz` and `2stems.tar.gz`.

`prepare-vocals.py` converts the checkpoint with the Python standard library. The Mac app uses Core ML on demand and requires no Python installation or separate model download. Keep generated weights out of the repository.

The MIT build includes all playback themes, dynamic standby, Mini and the built-in SYNC NINJA logo. The optional commercial extension that imports custom logos ships with official Mac binaries. No vendor credentials or license services are needed to build or test the open-source app.

## Source map

| Area | Start here |
| --- | --- |
| App lifecycle, window management and the WebKit bridge | `src/main.swift`, `src/WindowDrag.swift`, `src/MiniConsole.swift`, `src/mini.js` |
| djay Pro | `src/OSC.swift`, `src/DjayLink.swift`, `src/DjayNowPlaying.swift`, `src/live.js` |
| Serato DJ Pro | `src/SeratoRemote.swift`, `src/SeratoDeckStream.swift`, `src/Serato.swift`, `src/serato.js` |
| Media matching, analysis and artwork | `src/LocalMedia.swift`, `src/Artwork.swift`, `src/palette.js` |
| Vocal analysis | `src/VocalAnalysis.swift`, `src/deckmix.js`, `prepare-vocals.py` |
| Strobe, beat tracking and 5 ms audio bands | `src/Rhythm.swift`, `src/motion.js`, `src/strobe.js`, `src/lighting.js` |
| Lyrics, timing and local files | `src/sources.js`, `src/lyrics.js`, `src/cue.js`, `src/verse.js` |
| Controller, preview and stage | `src/index.html`, `src/app.js`, `src/ui.js`, `src/stage.js` |
| Themes and mix effects | `src/themes.js`, `src/scene.js`, `src/sweets.js`, `src/deckmix.js`, `src/intrusion.js`, `src/dissolve.js`, `src/layer.js`, `src/bridge.js` |

The controller owns track selection and timing. Mini forwards actions and receives a compact snapshot. Preview and Stage use the same renderer. Keep the two in sync when changing the display.

## Proposing a change

1. Describe the user-visible problem and the smallest way to reproduce it.
2. Make the change in the relevant module and add a regression check when possible. Use made-up metadata, generated audio and original sample text.
3. Keep the app UI bilingual. If a feature depends on a signal, check what happens when that signal is absent, stale or from another deck.
4. Run the test suite and mention your macOS version, architecture, source and DJ software version. Distinguish hardware observations from synthetic checks.

## Reporting a bug

When relevant, include the active decks, Auto or lock state, expected lyric or artwork change and what actually appeared. Reproduce with a short original or synthetic sample. Redact personal paths, track names, device numbers and account details from screenshots. Do not post raw Remote or OSC captures, library databases, private recordings or copyrighted songs.

For a timing issue, state whether the source was playing, paused, looping, scratching or seeking. A small table of relative event times is often enough for another contributor to recreate it.

## Publishing an update

The framework and its command-line tools come from the same SHA-256-pinned [Sparkle release](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.0). Normal builds need no signing key. A release maintainer needs the matching EdDSA key in their login Keychain under the account local.syncninja.stage.releases.

1. Increase CFBundleVersion and CFBundleShortVersionString in src/Info.plist. Update the version shown by the About page, documentation and regression fixtures.
2. Test the build in a clean checkout, using a new build directory.

    bash build.sh "build/SYNC NINJA.app"
    bash test.sh "build/SYNC NINJA.app"

   The optional `--release` flag only signs the Sparkle feed and archive. It leaves the app ad hoc signed. For official releases from 1.7.0 onward, sign the nested Sparkle helpers, framework and outer app with Developer ID, hardened runtime and secure timestamps. Submit the signed app to Apple, staple the accepted ticket and validate it. Create the final ZIP from this stapled app. Use the pinned Sparkle tools and the account above to generate and verify appcast.xml against the **final** ZIP. Generate SHA256SUMS.txt from that same file. Verify the extracted app with codesign, stapler and syspolicy_check and run the test suite again.

3. Test a previous build in isolation. Check the update path with a paused transport and while the stage is open. Also verify rejection of a modified archive.
4. Create a GitHub release tagged v followed by CFBundleShortVersionString. Attach the Universal ZIP, appcast.xml and SHA256SUMS.txt together. The signed feed must stay byte-for-byte unchanged. Confirm it is the latest stable release and verify the downloaded ZIP.

For a fork, replace the signing identity, update URLs in src/Info.plist, src/AppUpdates.swift and build.sh, and use a separate bundle identifier and Sparkle Keychain account. See [Sparkle publishing](https://sparkle-project.org/documentation/publishing/). Never commit or distribute a private signing key.
