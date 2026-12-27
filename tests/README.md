# Regression checks

Run `bash test.sh` from the repository root on a logged-in Mac with the Xcode Command Line Tools and Node.js 18+. To check an existing build, run `bash test.sh "SYNC NINJA.app"`.

The suite exercises Mini zoom, vertical resizing, saved window size, lyric lookahead, embedded lyric priority, lyric timing, CJK fallback, text opacity, theme-to-theme mixes, per-theme artwork transitions in both directions, mid-transition reversals, shared genre and shuffle choices, sampled Exclusion pixels, deck selection and the native floating panel. It generates short WAV fixtures, runs isolated WebKit views and uses temporary loopback ports for OSC recovery. Allow about 30 seconds for the retry checks alone.

No DJ applications, music library, real device identifiers or external services are required. These files stay outside the app bundle.

The stage checks include word-timed repeats, seek and pause, CJK phrases without spaces, punctuation, high-contrast color changes, delayed artwork, real dark and light cover pixels and pulse layering. The controller checks exercise both DJ sources, loop-length changes, effect cancellation and update actions in both languages. The automated app checks never install software. An uncached build needs both pinned downloads. [Build dependencies](../CONTRIBUTING.md#dependencies) covers offline archives.

The vocal checks load the bundled Core ML model, test block boundaries and controller reloads, then compare two gains of local synthesized speech over an instrumental at 44.1 and 48 kHz when the system voice is available. Speech is written to a temporary file only. Separate event tests cover missing tracks, stale positions, four-deck ranking, muted stems and manual locks. The private WebKit views also check title suppression, clearing album art, the credit layout and both deck palettes across all lyric color modes.

The strobe checks run offscreen. Rhythm.swift generates stereo PCM at 44.1, 48 and 96 kHz, including triplets, 32nd-note hats, isolated mid-band attacks, sustained low notes and silence. Strobe.cjs replays transport events at 30, 60 and 120 Hz and checks deck selection, gain, beat subdivisions, EQ, loop returns and signal loss. The AppKit suite clicks the Mini lightning button. Both private WebKit displays render and inspect all 15 themes, including flash expiry and lyric stacking. No flashing test is shown on the desktop.

The GLOW suite never scans for peripherals. Glow.swift checks all 20 legal
addresses, reconciles decoded writes with 500 target patterns and exercises a
recording transport. Synthetic status packets cover the microphone preset,
100 gain positions, priority writes, reconnection, cancellation and permission
handling. Glow.cjs checks every stage theme, chase speeds at four tempos,
OSC timing, independent strobe, transition reversals and deck replacement.
LiveVisuals.swift opens private WebKit views with no DJ or Bluetooth transport.
It checks GLOW's controls and the kinetic layout at monitor, landscape, narrow
and portrait dimensions. In the official edition it also checks gift entry,
ordinary purchase and keyboard focus without sending an activation request.
Physical zone order, lamp response and radio throughput require separate
on-device checks.
