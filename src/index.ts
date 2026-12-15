/*
 * ScrollTheConvo
 * Copyright (c) 2026 the ScrollTheConvo authors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { buildHtml } from "./html";

// Set by build.sh, so the plugin and the library it was built with always match
declare const LIBRARY_URL: string;
declare const LIBRARY_SHA256: string;

const MAX_MESSAGES = 1000;
// Sunbird asks once per run, and its "+ URL" install closes that question before anyone can answer it
const NEEDS_NATIVE = 'Restart Discord and pick "Allow Native Code" when Sunbird asks. Files can\'t be saved without it';

const settings = phoenix.settings.define({
    format: {
        type: "select",
        title: "Format",
        description: "Images need Chromium, Chrome, Brave or Edge installed",
        default: "png",
        options: [
            { value: "png", label: "PNG" },
            { value: "jpg", label: "JPG" },
            { value: "html", label: "HTML (clickable links, playable videos)" }
        ]
    },
    media: {
        type: "select",
        title: "HTML media",
        description: "Only for HTML. Online links to attachments stop working after a while",
        default: "folder",
        options: [
            { value: "folder", label: "Download into a folder next to the HTML file" },
            { value: "online", label: "Keep online links" }
        ]
    },
    folder: {
        type: "text",
        title: "Save folder",
        description: "Full path. Leave empty for your Pictures folder",
        default: ""
    }
});

let start: { channelId: string; messageId: string; } | null = null;
let busy = false;

const marker = phoenix.ui.addMessageAccessory({
    render: ctx => ctx.messageId === start?.messageId ? { text: "Capture starts here", color: 0xff5865f2 } : null
});

function setStart(next: typeof start) {
    const previous = start;
    start = next;
    if (previous) marker.update?.(previous.messageId);
    if (next) marker.update?.(next.messageId);
}

async function get<T>(path: string): Promise<T> {
    const res = await phoenix.discord.get(path);
    if (!res.ok) throw new Error(`Discord answered ${res.status}`);
    return res.json<T>();
}

async function fetchMessages(channelId: string, first: bigint, last: bigint) {
    const messages: Phoenix.Message[] = [];
    for (let after = first - 1n; after < last;) {
        const page = await get<Phoenix.Message[]>(`/channels/${channelId}/messages?limit=100&after=${after}`);
        page.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1); // Discord sends newest first
        messages.push(...page.filter(m => BigInt(m.id) <= last));
        if (messages.length > MAX_MESSAGES) throw new Error(`That's more than ${MAX_MESSAGES} messages. Select fewer`);
        if (page.length < 100) break;
        after = BigInt(page[page.length - 1].id);
        await phoenix.sleep(500); // stay far from Discord's rate limit
    }
    if (!messages.length) throw new Error("No messages found in that range");
    return messages;
}

async function capture(channelId: string, a: string, b: string) {
    if (!phoenix.native) throw new Error(NEEDS_NATIVE);
    const library = await phoenix.native.load(LIBRARY_URL, LIBRARY_SHA256);

    const [first, last] = [BigInt(a), BigInt(b)].sort((x, y) => x < y ? -1 : 1);
    const { format, media, folder } = settings;
    const messages = await fetchMessages(channelId, first, last);
    const { guild_id: guildId } = await get<Phoenix.Channel>(`/channels/${channelId}`);
    const guild = guildId ? await get<{ name: string; roles: Phoenix.Role[]; }>(`/guilds/${guildId}`) : null;
    const channels = guildId ? await get<Phoenix.Channel[]>(`/guilds/${guildId}/channels`) : [];
    const me = await phoenix.discord.me();

    const name = `discord-${channelId}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const { html, assets } = buildHtml(
        { channelId, guildId, guildName: guild?.name, me: me?.id, messages, roles: guild?.roles ?? [], channels },
        format === "html" && media === "folder" ? `${name}_files` : undefined
    );

    // Format, folder, name, one line per download, an empty line, then the page: see native/src/lib.rs
    const job = [format, folder.trim(), name, ...assets.map(a => `${a.url}\t${a.file}`), "", html].join("\n");
    phoenix.native.call(library, "stc_start", job);
    for (; ;) {
        await phoenix.sleep(300);
        const [state, detail, failed] = (phoenix.native.call(library, "stc_status") ?? "error\tno answer").split("\t");
        if (state === "error") throw new Error(detail);
        if (state === "done") return {
            path: detail,
            failed: Number(failed),
            open: () => phoenix.native?.call(library, "stc_open", detail)
        };
    }
}

phoenix.ui.addMessageAction({
    label: "Capture from here",
    onPress(ctx) {
        const channelId = ctx.message?.channel_id ?? ctx.channelId;
        if (!channelId) return;
        if (!phoenix.native) {
            phoenix.ui.notify({ title: "ScrollTheConvo", body: NEEDS_NATIVE, durationMs: 10000 });
            return;
        }
        setStart({ channelId, messageId: ctx.messageId });
        phoenix.ui.toast('Now pick "Capture to here" on the last message');
    }
});

phoenix.ui.addMessageAction({
    label: "Capture to here",
    visible: ctx => start !== null && start.channelId === (ctx.message?.channel_id ?? ctx.channelId),
    async onPress(ctx) {
        if (!start || busy) return;
        const { channelId, messageId } = start;
        setStart(null);
        busy = true;
        const dismiss = phoenix.ui.notify({ title: "ScrollTheConvo", body: "Capturing…", durationMs: 0 });
        try {
            const { path, failed, open } = await capture(channelId, messageId, ctx.messageId);
            phoenix.ui.notify({
                title: "ScrollTheConvo",
                body: `Saved to ${path}${failed ? ` (${failed} media kept as online links)` : ""}`,
                durationMs: 10000,
                onPress: open
            });
        } catch (err) {
            phoenix.log.error(String(err)); // an Error itself logs as {}
            phoenix.ui.notify({ title: "Capture failed", body: err instanceof Error ? err.message : String(err), durationMs: 10000 });
        } finally {
            dismiss();
            busy = false;
        }
    }
});
