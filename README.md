# ScrollTheConvo for Sunbird

A [Sunbird](https://github.com/sunbird-tools/sunbird) plugin that saves a range of Discord messages, from one message to another, as a PNG, JPG or HTML file. The Vencord / Vesktop version is on the [`main`](https://github.com/stevennuggets/ScrollTheConvo/tree/main) branch.

> **Experimental**, and x86-64 Linux only for now.

## Use

1. Open the menu of the first message and pick **Capture from here**.
2. Open the menu of the last message and pick **Capture to here**.

The file goes to your Pictures folder unless you set another one. Press Open on the notification to see it.

## Formats

- **PNG / JPG**: one tall image. It is drawn from the messages in a Discord-like style, so it's not a copy of your screen and doesn't follow your theme. Needs Chromium, Chrome, Brave or Edge installed.
- **HTML**: a page with clickable links and mentions and playable videos. Media is downloaded next to it or left as online links.

Both show markdown, replies, forwards, reactions, polls, stickers, embeds and system messages. A capture holds up to 1000 messages, and an image up to 32000 px.

## Install

In Discord: Settings → Sunbird → Plugins → **+ URL**, then paste

```
https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/sunbird/dist/scroll-the-convo.js
```

Then **restart Discord** and pick **Allow Native Code** when Sunbird asks. The restart is needed because installing from a URL closes that question right away.

Plugins can't write files on their own, so a small library ([`native/src/lib.rs`](native/src/lib.rs)) saves the file, downloads media with `curl`, and runs the browser. Sunbird checks it against the SHA-256 written in the plugin.

The plugin reads the selected messages, the channel, and the server's role and channel names through Discord's API as you. It sends nothing.

## Build

```sh
./build.sh      # needs Rust and Node.js, writes dist/
node test.mjs   # tests the built plugin
cargo test --manifest-path native/Cargo.toml
```

Commit `dist/` after building: the plugin loads the library from this branch, pinned by its hash. Raise `@version` in `build.sh` with every change.

## Credits

System message texts and icons come from [DiscordChatExporter](https://github.com/Tyrrrz/DiscordChatExporter) (MIT, © Oleksii Holub).

## License

GPL-3.0-or-later, see [LICENSE](LICENSE).
