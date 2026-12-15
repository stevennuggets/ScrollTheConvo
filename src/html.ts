/*
 * ScrollTheConvo
 * Copyright (c) 2026 the ScrollTheConvo authors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isDiscordUrl } from "./hosts";
import { esc, markdown } from "./markdown";

type Message = Phoenix.Message;

export interface Export {
    channelId: string;
    guildId?: string;
    guildName?: string;
    me?: string;
    messages: Message[];
    roles: Pick<Phoenix.Role, "id" | "name" | "color">[];
    channels: Pick<Phoenix.Channel, "id" | "name">[];
}

const displayName = (u: Phoenix.User) => u.global_name ?? u.username;
const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
const avatar = (u: Phoenix.User) => u.avatar
    ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.webp?size=64`
    : `https://cdn.discordapp.com/embed/avatars/${(BigInt(u.id) >> 22n) % 6n}.png`;

// QuickJS has no Intl, so dates are formatted by hand, in local time
const pad = (n: number) => String(n).padStart(2, "0");
const date = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

const UNITS = [[31536000, "year"], [2592000, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]] as const;
export function duration(ms: number) {
    const seconds = Math.round(Math.abs(ms) / 1000);
    const [size, unit] = UNITS.find(([size]) => seconds >= size) ?? [1, "second"];
    const n = Math.floor(seconds / size);
    return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

// System message icons from DiscordChatExporter (MIT, (c) Oleksii Holub); boost and missed call are ours
const svg = (box: number, paths: string) => `<svg class="sysicon" viewBox="0 0 ${box} ${box}">${paths}</svg>`;
const CALL_PATH = "M17.7163041 15.36645368c-.0190957.02699568-1.9039523 2.6680735-2.9957762 2.63320406-3.0676659-.09785935-6.6733809-3.07188394-9.15694343-5.548738C3.08002193 9.9740657.09772497 6.3791404 0 3.3061316v-.024746C0 2.2060575 2.61386252.3152347 2.64082114.2972376c.7110335-.4971705 1.4917101-.3149497 1.80959713.1372281.19320342.2744561 2.19712724 3.2811005 2.42290565 3.6489167.09884826.1608492.14714912.3554431.14714912.5702838 0 .2744561-.07975258.5770327-.23701117.8751101-.1527655.2902036-.65262318 1.1664385-.89862055 1.594995.2673396.3768148.94804468 1.26429792 2.351016 2.66357424 1.39173858 1.39027775 2.28923588 2.07641807 2.67002628 2.34187563.4302146-.2452108 1.3086162-.74238132 1.5972981-.89423205.5447887-.28682915 1.0907006-.31944893 1.4568885-.08661115.3459689.2182151 3.3383754 2.21027167 3.6225641 2.41611376.2695862.19234426.4144887.5399137.4144887.91672846 0 .2969525-.089862.61190215-.2808189.88523346";
const ICONS = {
    join: svg(18, '<path fill="#3ba55c" d="m0 8h14.2l-3.6-3.6 1.4-1.4 6 6-6 6-1.4-1.4 3.6-3.6h-14.2"/>'),
    leave: svg(18, '<path fill="#ed4245" d="m3.8 8 3.6-3.6-1.4-1.4-6 6 6 6 1.4-1.4-3.6-3.6h14.2v-2"/>'),
    call: svg(18, `<path fill="#3ba55c" fill-rule="evenodd" d="${CALL_PATH}"/>`),
    missedCall: svg(18, `<path fill="#ed4245" fill-rule="evenodd" d="${CALL_PATH}"/>`),
    pencil: svg(18, '<path fill="#99aab5" d="m0 14.25v3.75h3.75l11.06-11.06-3.75-3.75zm17.71-10.21c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75z"/>'),
    pin: svg(18, '<path fill="#b9bbbe" d="m16.908 8.39684-8.29587-8.295827-1.18584 1.184157 1.18584 1.18584-4.14834 4.1475v.00167l-1.18583-1.18583-1.185 1.18583 3.55583 3.55502-4.740831 4.74 1.185001 1.185 4.74083-4.74 3.55581 3.555 1.185-1.185-1.185-1.185 4.1475-4.14836h.0009l1.185 1.185z"/>'),
    poll: svg(18, '<path fill="#b9bbbe" d="M2 3h2v2H2V3Zm4 0h10v2H6V3ZM2 8h2v2H2V8Zm4 0h10v2H6V8ZM2 13h2v2H2v-2Zm4 0h10v2H6v-2Z"/>'),
    thread: svg(24, '<path fill="#b9bbbe" d="M5.43309 21C5.35842 21 5.30189 20.9325 5.31494 20.859L5.99991 17H2.14274C2.06819 17 2.01168 16.9327 2.02453 16.8593L2.33253 15.0993C2.34258 15.0419 2.39244 15 2.45074 15H6.34991L7.40991 9H3.55274C3.47819 9 3.42168 8.93274 3.43453 8.85931L3.74253 7.09931C3.75258 7.04189 3.80244 7 3.86074 7H7.75991L8.45234 3.09903C8.46251 3.04174 8.51231 3 8.57049 3H10.3267C10.4014 3 10.4579 3.06746 10.4449 3.14097L9.75991 7H15.7599L16.4523 3.09903C16.4625 3.04174 16.5123 3 16.5705 3H18.3267C18.4014 3 18.4579 3.06746 18.4449 3.14097L17.7599 7H21.6171C21.6916 7 21.7481 7.06725 21.7353 7.14069L21.4273 8.90069C21.4172 8.95811 21.3674 9 21.3091 9H17.4099L17.0495 11.04H15.05L15.4104 9H9.41035L8.35035 15H10.5599V17H7.99991L7.30749 20.901C7.29732 20.9583 7.24752 21 7.18934 21H5.43309Z"/><path fill="#b9bbbe" d="M13.4399 12.96C12.9097 12.96 12.4799 13.3898 12.4799 13.92V20.2213C12.4799 20.7515 12.9097 21.1813 13.4399 21.1813H14.3999C14.5325 21.1813 14.6399 21.2887 14.6399 21.4213V23.4597C14.6399 23.6677 14.8865 23.7773 15.0408 23.6378L17.4858 21.4289C17.6622 21.2695 17.8916 21.1813 18.1294 21.1813H22.5599C23.0901 21.1813 23.5199 20.7515 23.5199 20.2213V13.92C23.5199 13.3898 23.0901 12.96 22.5599 12.96H13.4399Z"/>'),
    boost: svg(18, '<path fill="#ff73fa" d="M9 0 2.5 4.5v9L9 18l6.5-4.5v-9zm0 3.6 3.6 2.5v5.8L9 14.4l-3.6-2.5V6.1z"/>')
};

// assetDir: folder next to the page that media gets downloaded to. Without it, media stays online links
export function buildHtml({ channelId, guildId = "@me", guildName, me, messages, roles, channels }: Export, assetDir?: string) {
    const users = new Map<string, Phoenix.User>();
    for (const m of messages)
        for (const x of m.referenced_message ? [m, m.referenced_message] : [m])
            for (const u of [x.author, ...x.mentions]) users.set(u.id, u);

    const assets: { url: string; file: string; }[] = [];
    // Same URL, same file: avatars repeat on every message
    const refs = new Map<string, string>();
    const local = (url: string) => {
        let ref = refs.get(url);
        if (ref) return ref;
        const file = `${assets.length}_${(url.split(/[?#]/)[0].split("/").pop() || "file").replace(/[^\w.-]/g, "_").slice(-80)}`;
        ref = `${encodeURIComponent(assetDir!)}/${encodeURIComponent(file)}`;
        assets.push({ url, file });
        refs.set(url, ref);
        return ref;
    };
    // Local copy first, the online URL if the download failed
    const src = (url: string) => assetDir && isDiscordUrl(url)
        ? `src="${esc(local(url))}" data-remote="${esc(url)}" onerror="this.onerror=null;this.src=this.dataset.remote"`
        : `src="${esc(url)}"`;

    // Turns raw <@id>, <@&id>, <#id>, <:emoji:id>, <t:unix:style>, @everyone into HTML for markdown()
    const token = (raw: string, links: boolean) => {
        const tag = (label: string, href?: string, style = "") => links && href
            ? `<a class="mention" href="${href}" target="_blank"${style}>${esc(label)}</a>`
            : `<span class="mention"${style}>${esc(label)}</span>`;
        const [, kind, id] = /^<(@!?|@&|#)(\d+)>$/.exec(raw) ?? [];
        if (kind === "@&") {
            const role = roles.find(r => r.id === id);
            return tag(`@${role?.name ?? "unknown-role"}`, undefined, role?.color ? ` style="color:${hex(role.color)};background:${hex(role.color)}26"` : "");
        }
        if (kind === "#") return tag(`#${channels.find(c => c.id === id)?.name ?? "unknown-channel"}`, `https://discord.com/channels/${esc(guildId)}/${id}`);
        if (kind) {
            const u = users.get(id);
            return tag(`@${u ? displayName(u) : id}`, `https://discord.com/users/${id}`);
        }
        let m: RegExpExecArray | null;
        if ((m = /^<(a?):(\w+):(\d+)>$/.exec(raw)))
            return `<img class="emoji" alt=":${m[2]}:" title=":${m[2]}:" src="https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? "gif" : "webp"}?size=48">`;
        if ((m = /^<t:(-?\d+)(?::(\w))?>$/.exec(raw))) {
            const d = new Date(Number(m[1]) * 1000), ahead = d.getTime() - Date.now();
            return `<span class="mention" title="${date(d)}">${m[2] !== "R" ? date(d) : ahead < 0 ? `${duration(ahead)} ago` : `in ${duration(ahead)}`}</span>`;
        }
        return tag(raw);
    };
    const content = (text: string, links = true) => markdown(text, raw => token(raw, links), links);

    const media = (a: Phoenix.Attachment) => {
        const url = a.proxy_url || a.url, type = a.content_type ?? "";
        return type.startsWith("video/") ? `<video controls preload="metadata" ${src(url)}></video>`
            : type.startsWith("audio/") ? `<audio controls ${src(url)}></audio>`
                : type.startsWith("image/") ? `<a href="${esc(url)}" target="_blank"><img class="media" ${src(url)}></a>`
                    : `<a class="file" href="${esc(url)}" target="_blank">${esc(a.filename)}</a>`;
    };

    const embed = (e: Phoenix.Embed) => {
        if (e.type === "gifv" && e.video) return `<video autoplay loop muted ${src(e.video.proxy_url ?? e.video.url)}></video>`;
        if (e.video?.proxy_url) return `<video controls preload="metadata" ${src(e.video.proxy_url)}></video>`;
        const img = e.image ?? e.thumbnail;
        return `<div class="embed" style="border-color:${e.color == null ? "#1e1f22" : hex(e.color)}">
            ${e.provider?.name ? `<div class="sub">${esc(e.provider.name)}</div>` : ""}
            ${e.author ? `<div>${e.author.url ? `<a href="${esc(e.author.url)}" target="_blank">${esc(e.author.name)}</a>` : esc(e.author.name)}</div>` : ""}
            ${e.title ? `<div class="title">${e.url ? `<a href="${esc(e.url)}" target="_blank">${esc(e.title)}</a>` : esc(e.title)}</div>` : ""}
            ${e.description ? `<div>${content(e.description)}</div>` : ""}
            ${img ? `<a href="${esc(e.url || img.url)}" target="_blank"><img class="media" ${src(img.proxy_url ?? img.url)}></a>` : ""}
        </div>`;
    };

    const name = (m: Message) => esc(displayName(m.author));
    const time = (m: Message) => `<span class="sub">${date(new Date(m.timestamp))}</span>`;
    // Jump within the export when the message is in it, otherwise open it in Discord
    const exported = new Set(messages.map(m => m.id));
    const link = (id: string) => exported.has(id) ? `#m-${esc(id)}` : `https://discord.com/channels/${esc(guildId)}/${esc(channelId)}/${esc(id)}" target="_blank`;
    const jump = (id: string | undefined, text: string) => id ? `<a href="${link(id)}">${text}</a>` : text;

    // Texts and icons for system messages ported from DiscordChatExporter (MIT, (c) Oleksii Holub); calls, boosts and follows added
    const system = (m: Message): [keyof typeof ICONS, string, string?] | null => {
        const who = `<b>${name(m)}</b>`;
        const ref = m.message_reference?.message_id;
        const mentioned = m.mentions[0];
        const whom = mentioned ? `<b>${esc(displayName(mentioned))}</b>` : "a recipient";
        switch (m.type) {
            case 1: return ["join", `${who} added ${whom} to the group.`];
            case 2: return ["leave", mentioned?.id === m.author.id ? `${who} left the group.` : `${who} removed ${whom} from the group.`];
            case 3: {
                const ended = m.call?.ended_timestamp;
                const lasted = ended ? ` that lasted ${duration(new Date(ended).getTime() - new Date(m.timestamp).getTime())}` : "";
                return me && m.call?.participants.includes(me)
                    ? ["call", `${who} started a call${lasted}.`]
                    : ["missedCall", `You missed a call from ${who}${lasted}.`];
            }
            case 4: return ["pencil", `${who} changed the channel name: <b>${esc(m.content)}</b>`];
            case 5: return ["pencil", `${who} changed the channel icon.`];
            case 6: return ["pin", `${who} pinned ${jump(ref, "a message")} to this channel.`];
            case 7: return ["join", `${who} joined the server.`];
            case 8: case 9: case 10: case 11: {
                const times = Number(m.content) > 1 ? ` <b>${Number(m.content)} times</b>` : "";
                const level = m.type > 8 ? ` <b>${esc(guildName ?? "The server")}</b> has achieved <b>Level ${m.type - 8}!</b>` : "";
                return ["boost", `${who} just boosted the server${times}!${level}`];
            }
            case 12: return ["join", `${who} has added <b>${esc(m.content)}</b> to this channel. Its most important updates will show up here.`];
            case 18: return ["thread", `${who} started a thread: <b>${esc(m.content)}</b>`];
            case 46: {
                // Field names from DiscordChatExporter's PollResultEmbedProjection
                const fields = m.embeds.flatMap(e => e.fields ?? []);
                const field = (key: string) => fields.find(f => f.name === key)?.value;
                const question = field("poll_question_text");
                const total = Number(field("total_votes") ?? 0), winnerVotes = Number(field("victor_answer_votes") ?? 0);
                const winner = field("victor_answer_id") != null;
                const icon = emoji({ id: field("victor_answer_emoji_id"), name: field("victor_answer_emoji_name"), animated: field("victor_answer_emoji_animated") === "true" });
                const card = `<div class="poll-result">
                    <div>
                        <div class="title">${winner ? `${icon} ${esc(field("victor_answer_text"))} <span class="win">✓</span>` : "Poll closed"}</div>
                        <div class="sub">${winner ? `Winning answer · ${total ? Math.round(winnerVotes / total * 100) : 0}%` : `${total} vote${total === 1 ? "" : "s"}`}</div>
                    </div>
                    ${ref ? `<a class="btn" href="${link(ref)}">View Poll</a>` : ""}
                </div>`;
                return ["poll", question ? `${who}'s poll <b>${jump(ref, esc(question))}</b> has closed.` : `${who}'s poll has closed.`, card];
            }
        }
        return null;
    };

    const reply = (m: Message) => {
        if (m.type !== 19) return "";
        const r = m.referenced_message;
        if (!r) return '<div class="reply sub">Original message was deleted</div>';
        const preview = content(r.content.replace(/\n/g, " ").slice(0, 120), false) || "<i>Click to see attachment</i>";
        return `<div class="reply"><img class="ravatar" ${src(avatar(r.author))}><b>${name(r)}</b> ${jump(r.id, preview)}</div>`;
    };

    const emoji = (e?: { id?: string | null; name?: string | null; animated?: boolean; }) => !e ? ""
        : e.id ? `<img class="emoji" src="https://cdn.discordapp.com/emojis/${esc(e.id)}.${e.animated ? "gif" : "webp"}?size=48">`
            : esc(e.name);
    const poll = (p?: Phoenix.Poll) => {
        if (!p) return "";
        const counts = p.answers.map(a => p.results?.answer_counts.find(c => c.id === a.answer_id)?.count ?? 0);
        const total = counts.reduce((x, y) => x + y, 0);
        const percent = (n: number) => total ? Math.round(n / total * 100) : 0;
        const expiry = p.expiry ? new Date(p.expiry) : null;
        const status = !expiry ? "" : expiry.getTime() < Date.now() ? " · Poll closed" : ` · Ends ${date(expiry)}`;
        return `<div class="poll">
            <div class="title">${esc(p.question.text)}</div>
            <div class="sub">${p.allow_multiselect ? "Select one or more answers" : "Select one answer"}</div>
            ${p.answers.map((a, i) => `
            <div class="answer">
                <div class="bar" style="width:${percent(counts[i])}%"></div>
                <span>${emoji(a.poll_media.emoji)} ${esc(a.poll_media.text)}</span>
                <span class="sub">${counts[i]} vote${counts[i] === 1 ? "" : "s"} · ${percent(counts[i])}%</span>
            </div>`).join("")}
            <div class="sub">${total} vote${total === 1 ? "" : "s"}${status}</div>
        </div>`;
    };

    // Format 3 is Lottie (vector animation JSON), which needs a player library, so it gets a placeholder
    const sticker = (st: Phoenix.StickerItem) => st.format_type === 3
        ? `<div class="sticker-lottie" title="${esc(st.name)}">Sticker: ${esc(st.name)}</div>`
        : `<img class="sticker" alt="${esc(st.name)}" title="${esc(st.name)}" ${src(`https://media.discordapp.net/stickers/${st.id}.${st.format_type === 4 ? "gif" : "png"}?size=160`)}>`;

    const reactions = (list: Phoenix.Reaction[] = []) => list.length
        ? `<div class="reactions">${list.map(r => `<span class="reaction${r.me ? " me" : ""}" title=":${esc(r.emoji.name)}:">${emoji(r.emoji)} ${r.count}</span>`).join("")}</div>`
        : "";

    // What a message and a forwarded copy of one have in common
    const contents = (m: Pick<Message, "content" | "embeds" | "attachments" | "sticker_items">) => `
                ${m.embeds.length && /^https?:\/\/\S+$/.test(m.content.trim()) ? "" : `<div>${content(m.content)}</div>`}
                ${(m.sticker_items ?? []).map(sticker).join("")}
                ${m.attachments.map(media).join("")}
                ${m.embeds.map(embed).join("")}`;

    const body = messages.map(m => {
        const sys = system(m);
        if (sys) return `
        <div class="msg system" id="m-${esc(m.id)}">
            ${ICONS[sys[0]]}
            <div>${sys[1]} ${time(m)}${sys[2] ?? ""}</div>
        </div>`;
        return `
        <div class="msg" id="m-${esc(m.id)}">
            <img class="avatar" ${src(avatar(m.author))}>
            <div>
                ${reply(m)}
                <div><b>${name(m)}</b> ${time(m)}</div>
                ${contents(m)}
                ${(m.message_snapshots ?? []).map(f => `<div class="sub">Forwarded</div><blockquote>${contents(f.message)}</blockquote>`).join("")}
                ${poll(m.poll)}
                ${reactions(m.reactions)}
            </div>
        </div>`;
    }).join("");

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Discord export ${esc(channelId)}</title><style>
body{background:#313338;color:#dbdee1;font:15px/1.4 "gg sans","Noto Sans",sans-serif;margin:0;padding:16px}
a{color:#00a8fc}.sub{color:#949ba4;font-size:12px}.msg{display:flex;gap:16px;padding:8px 0}
.system{align-items:center;color:#949ba4}.system b{color:#dbdee1;font-weight:500}.sysicon{width:18px;height:18px;margin:0 11px;flex:none}
.reply{font-size:13px;color:#b5bac1;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:600px}.reply::before{content:"↱ "}.reply a{color:#b5bac1;text-decoration:none}.reply a:hover{color:#fff}.ravatar{width:16px;height:16px;border-radius:50%;vertical-align:middle;margin-right:4px}
.poll-result{display:flex;align-items:center;justify-content:space-between;gap:16px;background:#2b2d31;border-radius:8px;padding:12px 16px;margin-top:6px;max-width:440px;color:#dbdee1}
.win{color:#23a55a}.btn{background:#4e5058;color:#fff;border-radius:4px;padding:6px 12px;text-decoration:none;font-size:14px;white-space:nowrap}
:target{background:#faa61a1a}
.sticker{display:block;width:160px;height:160px;object-fit:contain;margin-top:6px}.sticker-lottie{display:inline-block;background:#2b2d31;border-radius:8px;padding:10px;margin-top:6px;color:#949ba4}
.reactions{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.reaction{display:inline-flex;align-items:center;gap:4px;background:#2b2d31;border:1px solid transparent;border-radius:8px;padding:2px 6px;font-size:14px}
.reaction.me{background:#5865f226;border-color:#5865f2}.reaction .emoji{width:16px;height:16px}
.poll{background:#2b2d31;border-radius:8px;padding:12px 16px;margin-top:6px;max-width:520px}.poll .sub{margin:2px 0 8px}
.answer{position:relative;display:flex;justify-content:space-between;gap:12px;background:#1e1f22;border-radius:6px;padding:10px 12px;margin:6px 0;overflow:hidden}
.answer span{position:relative}.answer .sub{margin:0}.bar{position:absolute;inset:0 auto 0 0;background:#5865f240}
.avatar{width:40px;height:40px;border-radius:50%;flex:none}.media,video{display:block;max-width:520px;max-height:400px;border-radius:8px;margin-top:6px}
.emoji{width:22px;height:22px;vertical-align:bottom}
code{background:#2b2d31;border-radius:4px;padding:0 3px;font:13px Consolas,"Courier New",monospace}pre{margin:4px 0;max-width:90%}pre code{display:block;padding:8px;border:1px solid #1e1f22;white-space:pre-wrap}
blockquote{margin:0;padding:0 0 0 12px;border-left:4px solid #4e5058}h1,h2,h3{margin:8px 0 4px;line-height:1.2}h1{font-size:24px}h2{font-size:20px}h3{font-size:16px}
.subtext{font-size:12px;color:#949ba4}.li::before{content:"• ";margin-left:-12px}.spoiler{background:#1e1f22;color:transparent;border-radius:3px;cursor:pointer}.spoiler.shown{background:#ffffff1a;color:inherit}.mention{background:#5865f24d;color:#c9cdfb;border-radius:3px;padding:0 2px;text-decoration:none}a.mention:hover{background:#5865f2;color:#fff}
.embed{background:#2b2d31;border-left:4px solid;border-radius:4px;padding:8px 12px;margin-top:6px;max-width:520px}.title{font-weight:600}
.file{display:inline-block;background:#2b2d31;padding:10px;border-radius:8px;margin-top:6px}
</style></head><body>${body}</body></html>`;
    return { html, assets };
}
