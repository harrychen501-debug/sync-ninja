# Regression checks

Run `bash test.sh` from the repository root on a logged-in Mac with the Xcode Command Line Tools and Node.js 18+. To check an existing build, run `bash test.sh "SYNC NINJA.app"`.

The suite exercises Mini zoom, vertical resizing, saved window size, lyric lookahead, embedded lyric priority, lyric timing, CJK fallback, text opacity, theme-to-theme mixes, per-theme artwork transitions in both directions, mid-transition reversals, shared genre and shuffle choices, sampled Exclusion pixels, deck selection and the native floating panel. It generates short WAV fixtures, runs isolated WebKit views and uses temporary loopback ports for OSC recovery. Allow about 30 seconds for the retry checks alone.

No DJ applications, music library, real device identifiers or external services are required. These files stay outside the app bundle.

The stage checks include word-timed repeats, seek and pause, CJK phrases without spaces, punctuation, high-contrast color changes, delayed artwork, real dark and light cover pixels and pulse layering. The controller checks exercise both DJ sources, loop-length changes, effect cancellation and update actions in both languages. The automated app checks never install software. An uncached build needs both pinned downloads. [Build dependencies](../CONTRIBUTING.md#dependencies) covers offline archives.

The vocal checks load the bundled Core ML model, test block boundaries and controller reloads, then compare two gains of local synthesized speech over an instrumental at 44.1 and 48 kHz when the system voice is available. Speech is written to a temporary file only. Separate event tests cover missing tracks, stale positions, four-deck ranking, muted stems and manual locks. The private WebKit views also check title suppression, clearing album art, the credit layout and both deck palettes across all lyric color modes.
