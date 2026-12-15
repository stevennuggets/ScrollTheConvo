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

// Discord's own cache keys channels as <guild>:<channel>, each padded to 20 digits
const key = (id: string) => id.padStart(20, "0");

/** Server, role and channel names from Discord's cache, so only the messages are requested from Discord. */
async function fetchNames(channelId: string) {
    const [channel] = await phoenix.stores.sql<{ guild: string | null; }>(
        "SELECT json_extract(CAST(v AS TEXT), '$.guild_id') AS guild FROM channels WHERE k LIKE ? LIMIT 1", `%:${key(channelId)}`);
    let guildId = channel?.guild ?? undefined;
    if (!channel) { // threads aren't in the cache
        const res = await phoenix.discord.get(`/channels/${channelId}`);
        if (res.ok) guildId = res.json<Phoenix.Channel>().guild_id;
    }
    if (!guildId) return { roles: [], channels: [] };
    const [guild] = await phoenix.stores.sql<{ name: string; roles: string | null; }>(
        "SELECT json_extract(CAST(v AS TEXT), '$.properties.name') AS name, json_extract(CAST(v AS TEXT), '$.roles') AS roles FROM guilds WHERE k = ?", key(guildId));
    const channels = await phoenix.stores.sql<{ id: string; name: string; }>(
        "SELECT json_extract(CAST(v AS TEXT), '$.id') AS id, json_extract(CAST(v AS TEXT), '$.name') AS name FROM channels WHERE k LIKE ?", `${key(guildId)}:%`);
    // Discord keeps a server's roles as a list or by id
    const roles = Object.values<Phoenix.Role>(JSON.parse(guild?.roles ?? "[]"));
    return { guildId, guildName: guild?.name, roles, channels };
}

async function fetchMessages(channelId: string, first: bigint, last: bigint) {
    const messages: Phoenix.Message[] = [];
    for (let after = first - 1n; after < last;) {
        const res = await phoenix.discord.get(`/channels/${channelId}/messages?limit=100&after=${after}`);
        if (res.status === 403) {
            // Sunbird sends as the account in Discord's session.json, which isn't always the one on screen
            const me = await phoenix.discord.me();
            throw new Error(`Sunbird is using the account ${me?.username ?? "(unknown)"}, which can't read this channel. If that's not the account you're looking at, switch to the other account in Discord and back`);
        }
        if (!res.ok) throw new Error(`Discord refused to send the messages: ${res.status} ${res.text().slice(0, 200)}`);
        const page = res.json<Phoenix.Message[]>();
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
    const names = await fetchNames(channelId).catch(err => {
        phoenix.log.warn(`Saving without server, role and channel names: ${err}`);
        return { roles: [], channels: [] };
    });
    const me = await phoenix.discord.me();

    const name = `discord-${channelId}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const { html, assets } = buildHtml(
        { channelId, me: me?.id, messages, ...names },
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
