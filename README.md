# ScrollTheConvo

A [Vencord](https://github.com/Vendicated/Vencord) / [Vesktop](https://github.com/Vencord/Vesktop) plugin that screenshots a range of Discord messages, from one message to another, even when the range is longer than the screen.

Press the hotkey, click the first message, click the last one. A see-through box shows what's selected, and a progress bar shows capturing, encoding and downloads (Esc cancels).

## Demo

Selecting a range of messages:

<img src="docs/screenshotting.gif" alt="Selecting messages with the hotkey" width="600">

The result as a scrolling video:

<img src="docs/result.gif" alt="Video result scrolling through the selection" width="600">

The same selection as one stitched PNG:

<img src="docs/image-result.png" alt="Stitched PNG of the whole selection" width="300">

Settings:

<img src="docs/settings.gif" alt="Plugin settings" width="420">

## Formats

- **PNG / JPG**: one tall image, stitched from scrolling captures. Can also be copied to the clipboard.
- **WebM / MP4**: a video that scrolls through the selection. Encoded with WebCodecs, so files have a proper length and seek index. Codec (VP9, VP8, AV1, H.264, HEVC), encoder (GPU or CPU), bitrate, frame rate, keyframe spacing and scroll speed are configurable.
- **HTML (experimental)**: a Discord-style page in the spirit of [DiscordChatExporter](https://github.com/Tyrrrz/DiscordChatExporter). Links and mentions are clickable, videos play, and it renders Discord markdown, replies, reactions, polls and poll results, stickers, embeds, and system messages (joins, pins, boosts, calls…). Media can be downloaded next to the page, embedded in it, or left as online links.

Files are saved to your Pictures folder unless you choose another one.

## Install

### Automatic (experimental; Windows, macOS, Linux)

> **Experimental:** the installer has only been tested on Linux so far. If it fails on your system, use the manual steps below and [open an issue](https://github.com/stevennuggets/ScrollTheConvo/issues).

Needs [git](https://git-scm.com) and [Node.js 18+](https://nodejs.org). **Close Vesktop first.**

Linux / macOS:

```sh
curl -fsSL https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/main/install.ps1 | iex
```

The installer clones and builds Vencord in `~/Vencord` with the latest version of the plugin (the newest release, or `main` if there is none), then points Vesktop at that build and enables the plugin (backing up Vesktop's settings as `.bak`). Run it again to update. Use `--dir <folder>` for another location, e.g. `sh install.sh --dir ~/src/Vencord` from a clone of this repo.

For the Discord desktop app instead of Vesktop, run `npx pnpm@10 inject` in the Vencord folder afterwards.

### Manual

The plugin needs a Vencord build from source, since it uses a native (Electron main process) part. It only works in the desktop app (Vesktop, or Discord desktop with Vencord), not in the browser extension.

```sh
git clone https://github.com/Vendicated/Vencord
cd Vencord
pnpm install
mkdir -p src/userplugins
cp -r /path/to/ScrollTheConvo/scrollTheConvo.desktop src/userplugins/
pnpm build
```

In Vesktop, open **Settings → Vesktop Settings → Vencord Location**, pick `Vencord/dist`, and restart. Then enable **ScrollTheConvo** in **Settings → Vencord → Plugins**.

Copy the folder rather than symlinking it: Vencord's import aliases don't resolve through a symlink.

## Settings

- Hotkey (key recorder), format, save folder, clipboard copy, padding around the selection.
- Selection box: animations, fill and border colors (with presets for dark and light themes), opacity, border width and corner roundness.
- Video (shown for WebM/MP4): codec, encoder, bitrate, frame rate, keyframe spacing, scroll speed.
- HTML (shown for HTML): where media is kept, and an optional "Discord HTML exports" subfolder.

## Tests

```sh
node test.mjs
```

Covers the Discord markdown to HTML converter used by HTML exports (needs Node 22.6+ for TypeScript type stripping).

## Credits

- System message wording and icons adapted from [DiscordChatExporter](https://github.com/Tyrrrz/DiscordChatExporter) (MIT, © Oleksii Holub).
- [webm-muxer](https://github.com/Vanilagy/webm-muxer) and [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (MIT, © Vanilagy) are vendored in `scrollTheConvo.desktop/vendor/`.

## License

GPL-3.0-or-later, like Vencord.
