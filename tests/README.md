# Regression checks

Run `bash test.sh` from the repository root on a logged-in Mac with the Xcode Command Line Tools and Node.js 18+. To check an existing build, run `bash test.sh "SYNC NINJA.app"`.

The suite exercises lyric timing, CJK fallback, text opacity, cover transitions, deck selection and the native floating panel. It generates short WAV fixtures, runs isolated WebKit views and uses temporary loopback ports for OSC recovery. Allow about 30 seconds for the retry checks alone.

No DJ applications, music library, real device identifiers or external services are required. These files stay outside the app bundle.
