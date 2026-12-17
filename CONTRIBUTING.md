# Contributing to SYNC NINJA

Build with `bash build.sh` at the repository root. Use `bash test.sh` to build into a temporary folder and run all checks, or pass an existing app bundle to check it. Only the test suite uses Node.js.

## Source map

| Area | Start here |
| --- | --- |
| App lifecycle, window management and the WebKit bridge | `src/main.swift`, `src/WindowDrag.swift`, `src/MiniConsole.swift`, `src/mini.js` |
| djay Pro | `src/OSC.swift`, `src/DjayLink.swift`, `src/DjayNowPlaying.swift`, `src/live.js` |
| Serato DJ Pro | `src/SeratoRemote.swift`, `src/SeratoDeckStream.swift`, `src/Serato.swift`, `src/serato.js` |
| Media matching, analysis and artwork | `src/LocalMedia.swift`, `src/Artwork.swift`, `src/palette.js` |
| Lyrics, timing and local files | `src/sources.js`, `src/lyrics.js`, `src/cue.js`, `src/verse.js` |
| Controller, preview and stage | `src/index.html`, `src/app.js`, `src/ui.js`, `src/stage.js` |
| Themes and mix effects | `src/themes.js`, `src/scene.js`, `src/deckmix.js`, `src/intrusion.js`, `src/dissolve.js`, `src/layer.js`, `src/bridge.js` |

The controller owns track selection and timing. Mini forwards actions and receives a compact snapshot. Preview and Stage use the same renderer. Keep the two in sync when changing the display.

## Proposing a change

1. Describe the user-visible problem and the smallest way to reproduce it.
2. Make the change in the relevant module and add a regression check when possible. Use made-up metadata, generated audio and original sample text.
3. Keep the app UI bilingual. If a feature depends on a signal, check what happens when that signal is absent, stale or from another deck.
4. Run the test suite and mention your macOS version, architecture, source and DJ software version. Distinguish hardware observations from synthetic checks.

## Reporting a bug

When relevant, include the active decks, Auto or lock state, expected lyric or artwork change and what actually appeared. Reproduce with a short original or synthetic sample. Redact personal paths, track names, device numbers and account details from screenshots. Do not post raw Remote or OSC captures, library databases, private recordings or copyrighted songs.

For a timing issue, state whether the source was playing, paused, looping, scratching or seeking. A small table of relative event times is often enough for another contributor to recreate it.
