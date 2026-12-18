<p align="center"><img src="src/mark.svg" alt="SYNC NINJA" width="104"></p>

<h1 align="center">SYNC NINJA</h1>

<p align="center"><strong>Live lyrics and visuals for djay Pro and Serato DJ Pro</strong><br>
macOS 13+ · Apple silicon & Intel · English / 中文 · By DJ LOOP CHOKE</p>

<p align="center"><a href="https://github.com/harrychen501-debug/sync-ninja/releases/latest">Latest release</a> · <a href="Quick-Start.md">中文使用指南</a> · <a href="OSC-Visuals.md">联动效果与信号</a> · <a href="LICENSE">MIT</a></p>

![SYNC NINJA running with two decks and word-timed lyrics](docs/console.jpg)

Keep the DJ app full screen, put the lyrics on the audience display, and use **Mini** to read the current and next lines without leaving the mix. Click its magnifier for 150% zoom or drag the bottom grip to see up to 12 cues. SYNC NINJA follows the DJ app’s playhead. You can seek, loop and scratch while the stage stays in time.

让 DJ 软件保持全屏，用独立舞台给观众显示歌词。按 **⌘3** 切到浮窗，同时看当前句和下一句。点放大镜放大浮窗，下拉底边查看更多歌词。支持中英文切换、繁体字回退和自定义字体。[查看中文界面](docs/console-zh.jpg)

## Get started

1. On macOS 13 or later, unzip the [Universal Mac release](https://github.com/harrychen501-debug/sync-ninja/releases/latest) and drag **SYNC NINJA.app** to Applications. The app is ad-hoc signed and has no Apple notarization. If macOS blocks the app, review [Apple’s guidance](https://support.apple.com/102445) and verify the download.
2. Pick a source in the first-run guide. Open the source menu at any time to see the guide again.
3. Load a track and check the highlighted deck. Press **⌘2** for the stage and double-click it to enter full screen. Choose the audience display in Settings.
4. From 1.4.8 onwards, open **Settings → Check for updates** and choose **Update & restart**. Sparkle verifies the signed GitHub feed and archive. If audio is playing or the stage is open, wait until the break and choose **Restart to install**. Checks run only on request.

首次安装请解压通用版 ZIP，把 **SYNC NINJA.app** 拖进「应用程序」。支持 Apple 芯片和 Intel Mac，系统需为 macOS 13 或更高版本。应用尚未经过 Apple 公证。[首次打开说明](https://support.apple.com/zh-cn/102445) · [连接与更新指南](Quick-Start.md)

| Source | Connection on this Mac | How the app follows a mix |
| --- | --- | --- |
| **djay Pro** | In Settings → Advanced → OSC, send to `127.0.0.1`, UDP port `10000`. | Channel meters, available mixer values, Neural Mix vocal controls and lyric timing help choose a deck. |
| **Serato DJ Pro 5** | Select Serato in SYNC NINJA. In Expansion Packs → External Control, activate the matching ID. | Remote supplies playheads. The A/B split uses the crossfader and channel fader positions when available. It estimates the balance and cannot measure speaker output. |
| **Local file** | Press **⌘O** and choose audio. Playback starts immediately. | The app uses the file’s own clock. Press Space to pause. |

The console lists up to four loaded decks. Click a deck to lock lyrics to it and click again to return to Auto. Serato’s A/B percentages are hidden when C or D is playing. Fallback window recognition is optional and requires Screen Recording permission. It runs locally when Remote timing is unavailable.

> **Flashing visuals** · Each loop return flashes the current cover’s primary color. Short loops can produce rapid flashes. Turn off **Motion → Effects** before showing the stage if flashes are unsuitable. Timed lyrics continue to work.<br>
> **频闪提示** · 每次循环回跳都会闪一次当前封面主色。短循环会快速闪烁。需要避免频闪时，请在打开舞台前关闭「动效」总开关，歌词仍会同步。

## During a set

<img align="right" width="315" src="docs/mini.png" alt="Floating panel with two decks, the current and next lyrics, timing adjustment, lyrics and effects switches">

| Shortcut in SYNC NINJA | Action |
| --- | --- |
| **⌘1** · **⌘2** · **⌘3** | Console · Stage · Mini |
| **⌘L** | Find or import lyrics |
| **[** · **]** | Delay or advance by 100 ms |
| **F** · **H** | Full screen · Track info |
| **L** · **X** | Lyrics · Stage blackout |

<br clear="right">

Put a timed `.ttml`, `.lrc`, `.srt` or `.vtt` file beside the audio, with the same base name. The app also reads time-stamped lyrics embedded in local audio files. Your manual choice takes priority, followed by a matching sidecar and then embedded lyrics. Word-level timing is used when present. A line stays fully opaque until it scrolls up and shrinks. Retro KTV uses a blue sweep over outlined white text. You can turn off the lyric layer for instrumental tracks.

**Type → Slogan** cuts long lines into short phrases. A single word or a two-word hook fills the screen. A repeated word or phrase gets a separate hit for each occurrence from three repetitions on. With word timing, hits follow the vocal. With line timing, split points are estimates within the line.

**Type → Colors → Auto colors** cycles through the cover palette and checks how the text reads against the scene. Commas, full stops and enumeration commas stay out of the displayed lyrics in all three views. Source files and cue times stay intact.

![Chinese lyrics on the independent stage with the Psytrance theme](docs/stage.jpg)

Each deck renders its own live scene. **Crossfade** moves directly between them, even without album art. **Add** brightens the overlapping images. **Exclusion** mixes the corresponding color channels at the midpoint and returns to the original picture at either end. Intrusion, RGB split, VHS tape and Beat cut divide the time on each beat between two full-screen scenes. Low-band weighting needs both original audio files and valid positions.

**Lyric FX** and **Mix FX** can each follow genre tags. **Shuffle per track** chooses a lyric effect once for each loaded song. **Shuffle per mix** chooses one of the seven transitions when a new mix begins. Brief level dips and fader reversals keep that choice. The console and both displays share it.

Enable **Motion → Use covers during mixes** to switch to artwork when both covers are ready. Each theme has its own transition. Vinyl zooms through the center label, Particle cloud assembles the image from colored points, and Psytrance unwinds a kaleidoscope. Beat cuts wait until the artwork is in place. When the mix ends, the active theme returns from the current transition frame. Selecting **Album cover** directly keeps the covers on screen.

默认从上一首的主题直接混到下一首。打开 **动效 → 混音时切回封面转场** 后，两张封面都就绪才切入各自的专属过渡。混音结束后，画面自动回到当前主题。[查看全部主题的过渡说明](Quick-Start.md#混音与封面转场)

## Build from source

Use the Xcode Command Line Tools on macOS. Fonts and JavaScript dependencies are included. The first build downloads [Sparkle 2.11.0](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.0) from the official release and verifies its pinned SHA-256. To build offline, point `SPARKLE_ARCHIVE` at the official Sparkle-2.11.0.tar.xz file.

```sh
git clone https://github.com/harrychen501-debug/sync-ninja.git
cd sync-ninja
bash build.sh
open "SYNC NINJA.app"
```

The script builds and verifies a locally signed Universal 2 app with arm64 and x86_64 slices. Pass a different path ending in `.app` to select another destination. The distributed binary was tested on Apple silicon.

For [regression checks](tests/README.md), use Node.js 18+ on a logged-in Mac. No extra packages, DJ software or songs are needed.

```sh
bash test.sh "SYNC NINJA.app"
```

## Privacy and compatibility

- Audio analysis and optional Serato window recognition run on the Mac. Automatic lyric and artwork lookups send track metadata to external providers. You can disable these lookups separately in Settings. Manual searches use the search terms you enter. See the [provider list](THIRD_PARTY_NOTICES.md).
- The app can read the original recording for artwork, embedded timed lyrics, waveform and low-band analysis. Automatic matching uses Music, Downloads, Desktop and indexed local drives. You can restrict it to a selected music folder. Streaming tracks or moved files may lack these features. For offline use, provide local audio and timed lyrics, and disable online lookup.
- Tested with djay Pro 6.0.2 and Serato DJ Pro 5.0.0. Two loaded Serato decks were checked live. Four-deck transitions were checked with synthetic events. See [signal coverage](OSC-Visuals.md) for the differences between sources.

## Contributing and credits

See [CONTRIBUTING.md](CONTRIBUTING.md) for the source map, build checks and bug reports. Screenshots show generated covers and original example lines. Please avoid posting your library, real lyrics, device identifiers or raw performance logs.

Developed by **DJ LOOP CHOKE**. Original code is released under the [MIT License](LICENSE). Fonts, Sparkle, js-yaml and the serato-connect adaptation retain their [respective notices](THIRD_PARTY_NOTICES.md). This is an independent project unaffiliated with Algoriddim or Serato.
