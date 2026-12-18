# Stage gallery · 舞台图鉴

[English](../README.md) · [中文介绍](../README.zh-CN.md) · [连接与设置](../Quick-Start.md)

These are full frames from the SYNC NINJA 1.4.9 Stage renderer. The default **Hide track details** setting keeps the title, artwork badge and transport bar off the audience screen. Open any frame for a closer look.

以下画面来自 1.4.9 独立舞台，保留了默认的「仅显示歌词和画面」。每张图都能点开查看，主题下方列出了搭配的歌词样式。

## 11 themes · 11 种舞台主题

| **Signal · 电波** | **ASCII Flux · ASCII 湍流** |
| --- | --- |
| [![Signal with a single large word over red scan lines](stage.jpg)](stage.jpg) | [![Take it higher in poster type over a field of orange characters](ascii.webp)](ascii.webp) |
| Slogan · 标语快切 | Poster · 窄体海报 |
| **Particle cloud · 粒子云** | **Time tunnel · 时空隧道** |
| [![Into the blue on a moving field of particles](particles.webp)](particles.webp) | [![All night with light trails converging behind the words](tunnel.webp)](tunnel.webp) |
| Poster · 窄体海报 | Slogan · 标语快切 |
| **Hyperspace · 穿越** | **Vinyl · 黑胶唱片** |
| [![Blue text sweeps across two lines of outlined white karaoke lyrics](karaoke.webp)](karaoke.webp) | [![Your hand in mine beside a rotating record](vinyl.webp)](vinyl.webp) |
| Retro KTV · 复古 KTV | Flow · 滚动聚焦 |
| **Trance · 迷幻波纹** | **Psytrance · 迷幻曼陀罗** |
| [![Serif lyrics over pale ripples](trance.webp)](trance.webp) | [![A kaleidoscope fills the entire screen with lyrics off](psytrance.webp)](psytrance.webp) |
| Editorial · 宋体留白 | Lyrics off · 仅画面 |
| **Custom image · 自选图片** | **Black · 纯黑** |
| [![Centered lyrics over an original abstract image](custom.webp)](custom.webp) | [![Echo trails behind Louder against pure black](black.webp)](black.webp) |
| Center · 居中重黑 | Slogan + Echo trails · 标语快切与多重残影 |

**Album cover · 专辑封面** offers two layouts. Use **Fit** to show the whole sleeve or **Fill** to take it edge to edge.

| Fit · 完整 | Fill · 铺满 |
| --- | --- |
| [![A full square sleeve next to rolling lyrics](album.webp)](album.webp) | [![The same sleeve fills the frame behind a single lyric](album-fill.webp)](album-fill.webp) |
| Flow · 滚动聚焦 | Minimal · 极简单行 |

## Color from the record · 封面取色

Keep **Signal** on both tracks and select **Match cover**. The stage picks up blue and violet from *Ultraviolet*, then green and cyan from *After Hours*. **Auto colors** also rotates the lyric colors and checks the brightness behind the words.

在两首歌上都选「电波」和「跟随封面」。换一张封面，舞台从蓝紫变成青绿。想让歌词也随段落换色，选择「自动换色」。

| Ultraviolet | After Hours |
| --- | --- |
| [![Blue and violet bands with the current line in focus](signal.webp)](signal.webp) | [![Lime and cyan bands, same Signal theme](signal-green.webp)](signal-green.webp) |

## From a hook to a break · 从副歌到间奏

| Highlight · 色块选词 | Lyrics off · 仅画面 |
| --- | --- |
| [![Highlight tracks the words Stay with me over red ASCII Flux](highlight.webp)](highlight.webp) | [![A green particle field carries an instrumental break](instrumental.webp)](instrumental.webp) |

Press **L** in SYNC NINJA to hide or restore the words. The theme keeps moving.<br>
在 SYNC NINJA 中按 **L** 可隐藏或恢复歌词，舞台视觉继续运行。

## A live blend · 两盘接歌

**Crossfade** brings in the second deck while both scenes keep moving. The three frames below come from one blend with the lyrics hidden.

两盘都在播放时，A 盘的字符逐渐淡出，B 盘的光轨逐渐显现。下图是同一次「渐变叠化」的三个时刻，歌词已关闭。

| A leads · A 盘为主 | Both · 两盘叠化 | B leads · B 盘为主 |
| --- | --- | --- |
| [![Warm ASCII characters dominate](mix-a.webp)](mix-a.webp) | [![The two live scenes overlap](mix-ab.webp)](mix-ab.webp) | [![Blue light trails take over](mix-b.webp)](mix-b.webp) |

[All seven mix effects and the cover transitions · 混音与封面转场](../Quick-Start.md#混音与封面转场)

## Inside the booth · DJ 视角

**Console** previews the stage, lists loaded decks and controls lyrics and visuals. **Mini** keeps the next cue over a full-screen DJ app. Click the magnifier for 150% zoom or pull the bottom edge down for up to 12 lines.

控制台预览舞台并显示已载入的唱盘。按 **⌘3** 打开浮窗，可放大至 150%，下拉底边最多显示 12 行。

| English | 中文 |
| --- | --- |
| [![English console with ASCII Flux, Slogan and Auto colors](console.jpg)](console.jpg) | [![中文控制台，已选择 ASCII 湍流、标语快切和自动换色](console-zh.jpg)](console-zh.jpg) |
| <img src="mini.png" width="322" alt="Mini with two decks, current lyric and next cue"> | <img src="mini-zh.png" width="322" alt="中文版浮窗，显示两盘和两句英文歌词"> |

<details>
<summary>How these images were made · 画面来源</summary>

The packaged renderer ran in WebKit with original audio, embedded cover art and timed English lyrics. The app read the files and analyzed their waveforms. The two-deck examples use locally simulated djay OSC signals. The homepage reel cuts between five separate takes. All stage images preserve the full frame, with no added graphics or control overlays.

画面使用正式版的 WebKit 渲染器、原创音频、内嵌封面和英文时间轴歌词。软件自行读图并分析波形。双盘示例使用本地模拟的 djay OSC 信号。首页动图剪辑了五段独立舞台画面，保留完整画幅。

</details>
