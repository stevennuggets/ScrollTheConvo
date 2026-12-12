/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Takes unknown: Discord fields don't always match their types (e.g. embed colors can be numbers)
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;
// Mentions, emoji, timestamps; resolved by the caller
const TOKEN_RE = /<(?:@[!&]?\d+|#\d+|a?:\w+:\d+|t:-?\d+(?::[tTdDfFR])?)>|@everyone|@here/g;

function inline(s: string) {
    return s
        .replace(/\*\*\*(.+?)\*\*\*/g, "<b><i>$1</i></b>")
        .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
        .replace(/__(.+?)__/g, "<u>$1</u>")
        .replace(/\*(?!\s)(.+?)(?<!\s)\*/g, "<i>$1</i>")
        .replace(/(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)/g, "<i>$1</i>")
        .replace(/~~(.+?)~~/g, "<s>$1</s>")
        .replace(/\|\|(.+?)\|\|/g, "<span class=\"spoiler\" onclick=\"this.classList.add('shown')\">$1</span>");
}

/**
 * Discord markdown to HTML. token() turns a raw mention/emoji/timestamp into HTML (null keeps it as text).
 * links=false for text that sits inside another link, since links can't nest.
 */
export function markdown(src: string, token: (raw: string) => string | null, links = true) {
    const saved: string[] = [];
    // Placeholders keep code, URLs and mentions away from escaping and the * _ ~ | rules
    const save = (html: string) => `\0${saved.push(html) - 1}\0`;
    const link = (url: string, text: string) => links ? `<a href="${esc(url)}" target="_blank">${esc(text)}</a>` : esc(text);

    let s = String(src ?? "").replace(/\0/g, "")
        .replace(/```(?:([\w+-]+)\n)?\n?([\s\S]*?)```/g, (_, lang, code) =>
            save(`<pre><code${lang ? ` class="lang-${esc(lang)}"` : ""}>${esc(code.replace(/\n$/, ""))}</code></pre>`))
        .replace(/``([^`]+?)``|`([^`\n]+?)`/g, (_, a, b) => save(`<code>${esc(a ?? b)}</code>`))
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, url) => save(link(url, text)))
        .replace(URL_RE, url => save(link(url, url)))
        .replace(TOKEN_RE, raw => {
            const html = token(raw);
            return html == null ? raw : save(html);
        });

    const isPre = (line: string) => /^\0(\d+)\0$/.test(line) && saved[+line.slice(1, -1)].startsWith("<pre");
    let quoteRest = false;
    const lines = esc(s).split("\n").map(line => {
        let m: RegExpExecArray | null;
        if (!quoteRest && line.startsWith("&#62;&#62;&#62; ")) {
            quoteRest = true;
            line = line.slice(16);
        }
        if (quoteRest) return { html: `<blockquote>${inline(line)}</blockquote>`, block: true };
        if ((m = /^&#62; (.*)$/.exec(line))) return { html: `<blockquote>${inline(m[1])}</blockquote>`, block: true };
        if ((m = /^(#{1,3}) (.+)$/.exec(line))) return { html: `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`, block: true };
        if ((m = /^-# (.+)$/.exec(line))) return { html: `<div class="subtext">${inline(m[1])}</div>`, block: true };
        if ((m = /^(\s*)[-*] (.+)$/.exec(line))) return { html: `<div class="li" style="margin-left:${m[1].length * 8 + 16}px">${inline(m[2])}</div>`, block: true };
        return { html: inline(line), block: isPre(line) };
    });

    s = lines.map((l, i) => l.html + (i < lines.length - 1 && !l.block && !lines[i + 1].block ? "<br>" : "")).join("");
    return s.replace(/\0(\d+)\0/g, (_, i) => saved[+i]);
}
