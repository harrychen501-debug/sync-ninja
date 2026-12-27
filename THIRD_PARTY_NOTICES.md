# Credits and third-party notices

SYNC NINJA is developed by DJ LOOP CHOKE. The original project code is covered by the [MIT license](LICENSE). The following components retain their own copyright and license notices. The app bundle includes the same notices in Contents/Resources.

## Code

| Component | Use in this project | Notice |
| --- | --- | --- |
| [serato-connect 1.4.6](https://github.com/chrisle/serato-connect) | Read-only Swift adaptation of the local Remote connection by Chris Le | [MIT](src/SeratoRemote-LICENSE.txt) |
| [js-yaml 4.1.1](https://github.com/nodeca/js-yaml) | Parsing word-timed lyric data | [MIT](src/js-yaml-LICENSE.txt) |

## App updates

The build downloads [Sparkle 2.11.0](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.0). The application includes the framework and its full [license and third-party notices](https://github.com/sparkle-project/Sparkle/blob/2.11.0/LICENSE) in Contents/Resources/Sparkle-LICENSE.txt. A user-initiated update check connects to GitHub Releases. The update driver does not send music, lyrics or deck data.

## Fonts

All seven font files ship with their embedded notices and the SIL Open Font License 1.1. The file names identify the exact styles bundled with this release.

| Font | Files | Copyright and license |
| --- | --- | --- |
| [Noto Sans CJK TC](https://github.com/notofonts/noto-cjk) | NotoSansCJKtc-Bold.otf | © 2014–2021 Adobe · [OFL](src/NotoSansCJK-OFL.txt) |
| [Noto Serif CJK TC](https://github.com/notofonts/noto-cjk) | NotoSerifCJKtc-SemiBold.otf | © 2017–2024 Adobe · [OFL](src/NotoSerifCJK-OFL.txt) |
| [Plangothic](https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project) | PlangothicP1-Regular.woff2 and PlangothicP2-Regular.woff2 | © 2024 Fitzgerald P. Köeingsegg · [OFL](src/Plangothic-OFL.txt) |
| [Smiley Sans](https://github.com/atelier-anchor/smiley-sans) | SmileySans.woff2 | © 2022–2024 atelierAnchor · [OFL](src/SmileySans-OFL.txt) |
| [Oswald](https://github.com/googlefonts/OswaldFont) | Oswald.ttf | © 2016 The Oswald Project Authors · [OFL](src/Oswald-OFL.txt) |
| [Space Grotesk](https://github.com/floriankarsten/space-grotesk) | SpaceGrotesk.ttf | © 2020 The Space Grotesk Project Authors · [OFL](src/SpaceGrotesk-OFL.txt) |

## Music and external services

SYNC NINJA is independent of Algoriddim and Serato. DJ software and commercial recordings are not distributed with the project. Screenshots use original sample text and generated covers.

Optional searches use [AMLL](https://amll.dev/), [LRCLIB](https://lrclib.net/), [ListenBrainz](https://listenbrainz.org/), [MusicBrainz](https://musicbrainz.org/) and the [Cover Art Archive](https://coverartarchive.org/). The MIT license covers the project code. It grants no rights to music, lyrics, cover artwork or other material obtained from those services or a local library.

## Spleeter

[Vocal separation by Deezer](https://github.com/deezer/spleeter) © 2019–present, Deezer SA.
The [MIT license](src/Spleeter-LICENSE.txt) accompanies the app and source.
The build converts the official [2stems checkpoint](https://github.com/deezer/spleeter/releases/tag/v1.4.0)
into a pair of half-precision Core ML mask networks. SYNC NINJA uses the masks to estimate
short-time vocal energy. It does not export separated music.

### JIZURA

The optional Kinetic lyric animation draws on JIZURA's seeded layout and motion
design. SYNC NINJA uses its own live, transport-driven renderer for this effect.
Project [852wa/JIZURA](https://github.com/852wa/JIZURA) · Copyright (c) 2026 hakoniwa.
The MIT license is bundled in `JIZURA-LICENSE.txt`.

### DayBetter P06C

GLOW uses the independently documented P06C zone framing described in
[DTTerastar/daybetter_ble](https://github.com/DTTerastar/daybetter_ble#protocol-notes).
DayBetter is a third-party brand. No endorsement or official SDK is implied.
