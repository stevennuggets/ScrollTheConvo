/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { SettingsSection } from "@components/settings/tabs/plugins/components/Common";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import type { Message } from "@vencord/discord-types";
import { ChannelStore, GuildRoleStore, GuildStore, IconUtils, MessageStore, moment, ReferencedMessageStore, showToast, useEffect, UserStore, useState } from "@webpack/common";

import { esc, markdown } from "./markdown";
import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer } from "./vendor/mp4-muxer";
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer } from "./vendor/webm-muxer";

const Native = VencordNative.pluginHelpers.ScrollTheConvo as PluginNative<typeof import("./native")>;

const MESSAGE = 'li[id^="chat-messages-"]';
const MAX_CANVAS_SIDE = 32767; // Chromium canvas limit

const settings = definePluginSettings({
    hotkey: {
        type: OptionType.STRING,
        description: "Hotkey that starts selecting messages",
        default: "ctrl+shift+s",
        hidden: true
    },
    hotkeyRecorder: {
        type: OptionType.COMPONENT,
        component: () => {
            const { hotkey } = settings.use(["hotkey"]);
            const [listening, setListening] = useState(false);
            useEffect(() => {
                if (!listening) return;
                recording = true;
                const onKey = (e: KeyboardEvent) => {
                    if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
                    // Stop Discord from acting on the key, e.g. Esc closing the settings
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.key !== "Escape") settings.store.hotkey = comboOf(e);
                    setListening(false);
                };
                document.addEventListener("keydown", onKey, true);
                return () => {
                    recording = false;
                    document.removeEventListener("keydown", onKey, true);
                };
            }, [listening]);
            return (
                <SettingsSection name="Hotkey" id="hotkey" description="Starts selecting messages. Click the button, then press the new key combination (Esc to cancel)">
                    <Button size="small" variant={listening ? "primary" : "secondary"} onClick={() => setListening(!listening)}>
                        {listening ? "Press a key combination…" : hotkey.split("+").map(k => k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)).join(" + ")}
                    </Button>
                </SettingsSection>
            );
        }
    },
    format: {
        type: OptionType.SELECT,
        description: "Save format",
        options: [
            { label: "PNG", value: "png", default: true },
            { label: "JPG", value: "jpg" },
            { label: "WebM video (scrolls through the selection)", value: "webm" },
            { label: "MP4 video (scrolls through the selection)", value: "mp4" },
            { label: "HTML (experimental: clickable links, playable videos)", value: "html" }
        ]
    },
    videoSpeed: {
        type: OptionType.SLIDER,
        description: "Video scroll speed (1x is about 600 pixels per second)",
        markers: [0.25, 0.5, 1, 1.5, 2, 3, 4],
        default: 1,
        stickToMarkers: true,
        hidden() { return this.store.format !== "webm" && this.store.format !== "mp4"; }
    },
    webmCodec: {
        type: OptionType.SELECT,
        description: "WebM codec",
        options: [
            { label: "VP9 (good quality, widely supported)", value: "vp9", default: true },
            { label: "VP8 (oldest, most compatible)", value: "vp8" },
            { label: "AV1 (smallest files, slow without GPU support)", value: "av1" }
        ],
        hidden() { return this.store.format !== "webm"; }
    },
    mp4Codec: {
        type: OptionType.SELECT,
        description: "MP4 codec",
        options: [
            { label: "H.264 (plays everywhere)", value: "h264", default: true },
            { label: "H.265 / HEVC (smaller, needs GPU support)", value: "hevc" },
            { label: "AV1 (smallest files, slow without GPU support)", value: "av1" },
            { label: "VP9", value: "vp9" }
        ],
        hidden() { return this.store.format !== "mp4"; }
    },
    videoEncoder: {
        type: OptionType.SELECT,
        description: "Video encoder",
        options: [
            { label: "Automatic", value: "no-preference", default: true },
            { label: "Hardware (GPU, faster)", value: "prefer-hardware" },
            { label: "Software (CPU, works everywhere)", value: "prefer-software" }
        ],
        hidden() { return this.store.format !== "webm" && this.store.format !== "mp4"; }
    },
    videoBitrate: {
        type: OptionType.SLIDER,
        description: "Video bitrate in Mbit/s (higher is sharper and bigger)",
        markers: [1, 2, 4, 6, 8, 12, 16, 25, 40],
        default: 8,
        stickToMarkers: true,
        hidden() { return this.store.format !== "webm" && this.store.format !== "mp4"; }
    },
    videoFps: {
        type: OptionType.SELECT,
        description: "Video frame rate",
        options: [
            { label: "24 fps", value: 24 },
            { label: "30 fps", value: 30 },
            { label: "60 fps (smoothest)", value: 60, default: true }
        ],
        hidden() { return this.store.format !== "webm" && this.store.format !== "mp4"; }
    },
    videoKeyframes: {
        type: OptionType.SLIDER,
        description: "Seconds between keyframes (lower seeks more precisely, higher makes smaller files)",
        markers: [0.5, 1, 2, 5],
        default: 1,
        stickToMarkers: true,
        hidden() { return this.store.format !== "webm" && this.store.format !== "mp4"; }
    },
    htmlMedia: {
        type: OptionType.SELECT,
        description: "HTML exports: where to keep images, videos and avatars",
        options: [
            { label: "Download into a folder next to the HTML file (keeps working)", value: "folder", default: true },
            { label: "Embed in the HTML file (one file, bigger; files over 25 MB stay online)", value: "embed" },
            { label: "Online links only (small, but media breaks after about a day)", value: "online" }
        ],
        hidden() { return this.store.format !== "html"; }
    },
    htmlSubfolder: {
        type: OptionType.BOOLEAN,
        description: "Save HTML exports in a \"Discord HTML exports\" folder inside the save folder. Only applies to \"Download into a folder next to the HTML file\"",
        default: false,
        hidden() { return this.store.format !== "html"; }
    },
    folder: {
        type: OptionType.STRING,
        description: "Save folder. Empty means your Pictures folder",
        default: "",
        hidden: true
    },
    save: {
        type: OptionType.BOOLEAN,
        description: "Save PNG/JPG screenshots to the folder (videos and HTML are always saved)",
        default: true
    },
    browse: {
        type: OptionType.COMPONENT,
        component: () => {
            const { folder } = settings.use(["folder"]);
            return (
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <Button size="small" onClick={async () => {
                        const dir = await Native.chooseFolder();
                        if (dir) settings.store.folder = dir;
                    }}>Choose folder…</Button>
                    <Button size="small" variant="secondary" onClick={() => settings.store.folder = ""}>Reset to Default</Button>
                    <span style={{ color: "var(--text-muted)" }}>{folder || "Pictures folder"}</span>
                </div>
            );
        }
    },
    clipboard: {
        type: OptionType.BOOLEAN,
        description: "Copy PNG/JPG screenshots to the clipboard",
        default: true
    },
    padding: {
        type: OptionType.NUMBER,
        description: "Background padding above the first and below the last message, in pixels",
        default: 16
    },
    animations: {
        type: OptionType.BOOLEAN,
        description: "Smoothly animate the selection box when hovering and selecting messages",
        default: true
    },
    boxColor: {
        type: OptionType.STRING,
        description: "Selection box fill color",
        default: "#ffffff",
        hidden: true
    },
    boxBorderColor: {
        type: OptionType.STRING,
        description: "Selection box border color",
        default: "#ffffff",
        hidden: true
    },
    boxColors: {
        type: OptionType.COMPONENT,
        component: () => {
            const store = settings.use(["boxColor", "boxBorderColor", "boxOpacity", "boxBorderOpacity", "boxBorderWidth", "boxRadius"]);
            const preset = (fill: string, border: string) => () => {
                settings.store.boxColor = fill;
                settings.store.boxBorderColor = border;
            };
            return (
                <SettingsSection name="Selection box colors" id="boxColors" description="Pick colors that stand out on your Discord theme">
                    <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                        <label style={{ display: "flex", gap: 6, alignItems: "center", color: "var(--text-normal)" }}>
                            Fill <input type="color" value={store.boxColor} onChange={e => settings.store.boxColor = e.currentTarget.value} />
                        </label>
                        <label style={{ display: "flex", gap: 6, alignItems: "center", color: "var(--text-normal)" }}>
                            Border <input type="color" value={store.boxBorderColor} onChange={e => settings.store.boxBorderColor = e.currentTarget.value} />
                        </label>
                        <Button size="small" variant="secondary" onClick={preset("#ffffff", "#ffffff")}>White (dark themes)</Button>
                        <Button size="small" variant="secondary" onClick={preset("#000000", "#000000")}>Black (light themes)</Button>
                        <Button size="small" variant="secondary" onClick={preset("#5865f2", "#5865f2")}>Blurple</Button>
                    </div>
                    <div style={{ marginTop: 10, height: 40, ...boxStyle(store) }} aria-label="Selection box preview" />
                </SettingsSection>
            );
        }
    },
    boxOpacity: {
        type: OptionType.SLIDER,
        description: "Selection box fill opacity (%)",
        markers: [0, 10, 20, 30, 40, 50, 60, 80, 100],
        default: 20,
        stickToMarkers: true
    },
    boxBorderOpacity: {
        type: OptionType.SLIDER,
        description: "Selection box border opacity (%)",
        markers: [0, 25, 50, 70, 85, 100],
        default: 70,
        stickToMarkers: true
    },
    boxBorderWidth: {
        type: OptionType.SLIDER,
        description: "Selection box border width (px)",
        markers: [0, 1, 2, 3, 4, 6, 8],
        default: 2,
        stickToMarkers: true
    },
    boxRadius: {
        type: OptionType.SLIDER,
        description: "Selection box corner roundness (px)",
        markers: [0, 2, 4, 8, 12, 16],
        default: 4,
        stickToMarkers: true
    }
});

const EASE = "180ms cubic-bezier(0.2, 0, 0, 1)";

// #rrggbb (what <input type="color"> stores) + opacity in % -> rgba()
const rgba = (hex: string, percent: number) => {
    const n = parseInt(hex.slice(1), 16) || 0;
    return `rgba(${n >> 16 & 255}, ${n >> 8 & 255}, ${n & 255}, ${percent / 100})`;
};
function boxStyle(s: Pick<typeof settings.store, "boxColor" | "boxBorderColor" | "boxOpacity" | "boxBorderOpacity" | "boxBorderWidth" | "boxRadius">, fillBoost = 0) {
    return {
        background: rgba(s.boxColor, Math.min(100, s.boxOpacity + fillBoost)),
        border: `${s.boxBorderWidth}px solid ${rgba(s.boxBorderColor, s.boxBorderOpacity)}`,
        borderRadius: `${s.boxRadius}px`,
        boxSizing: "border-box" as const
    };
}

let selecting = false;
let start: HTMLElement | null = null;
let hovered: HTMLElement | null = null;
let box: HTMLDivElement | null = null;
let hint: HTMLDivElement | null = null;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function scrollerOf(el: HTMLElement) {
    let fallback: HTMLElement | null = null;
    for (let s = el.parentElement; s; s = s.parentElement) {
        if (!/(auto|scroll)/.test(getComputedStyle(s).overflowY)) continue;
        // Skip containers that are styled scrollable but don't actually scroll
        if (s.scrollHeight > s.clientHeight) return s;
        fallback ??= s;
    }
    if (!fallback) throw new Error("Could not find the message list");
    return fallback;
}

let aborted = false;

let bar: HTMLDivElement | null = null;
// fraction undefined = step without measurable progress
function showProgress(label: string, fraction?: number) {
    if (!bar) {
        bar = document.createElement("div");
        bar.setAttribute("role", "progressbar");
        Object.assign(bar.style, {
            position: "fixed", top: "12px", left: "50%", transform: "translateX(-50%)", zIndex: "10001",
            pointerEvents: "none", minWidth: "260px", padding: "8px 12px", borderRadius: "6px",
            background: "var(--background-floating, #111214)", color: "var(--text-normal, #dbdee1)", fontSize: "14px"
        });
        bar.innerHTML = '<div></div><div style="height:4px;margin-top:6px;border-radius:2px;background:#ffffff26;overflow:hidden"><div style="height:100%;width:0;background:#5865f2;transition:width .15s"></div></div>';
        document.body.append(bar);
    }
    const pct = fraction === undefined ? undefined : Math.round(Math.min(1, fraction) * 100);
    bar.setAttribute("aria-label", label);
    if (pct === undefined) bar.removeAttribute("aria-valuenow");
    else bar.setAttribute("aria-valuenow", String(pct));
    bar.firstElementChild!.textContent = `${label}${pct === undefined ? "" : ` ${pct}%`}  (Esc to cancel)`;
    const fill = bar.lastElementChild!.firstElementChild as HTMLDivElement;
    fill.style.width = `${pct ?? 100}%`;
    fill.style.opacity = pct === undefined ? "0.5" : "1";
}
function hideProgress() {
    bar?.remove();
    bar = null;
}

const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) => Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} timed out`)), ms))
]);

function notifySaved(path: string, extra = "") {
    showNotification({
        title: "ScrollTheConvo",
        body: `Saved to ${path}${extra}`,
        richBody: (
            <span>
                Saved to <a role="link" style={{ textDecoration: "underline", cursor: "pointer", wordBreak: "break-all" }}>{path}</a>{extra}
            </span>
        ),
        onClick: () => Native.openFile(path)
    });
}

let recording = false;

// "ctrl+shift+s" style; space and plus get names so the string still splits on "+"
function comboOf(e: KeyboardEvent) {
    const key = e.key === " " ? "space" : e.key === "+" ? "plus" : e.key.toLowerCase();
    return [e.ctrlKey && "ctrl", e.shiftKey && "shift", e.altKey && "alt", e.metaKey && "meta", key].filter(Boolean).join("+");
}

// animate is false while scrolling, so the box sticks to the messages instead of trailing behind
function drawBox(animate = true) {
    if (!box) return;
    const smooth = animate && settings.store.animations;
    const a = start ?? hovered, b = hovered ?? start;
    if (!a?.isConnected || !b?.isConnected) {
        box.style.transition = smooth ? `opacity ${EASE}` : "none";
        box.style.opacity = "0";
        return;
    }
    // Coming from hidden: jump into place and only fade in, rather than flying in from the old spot
    box.style.transition = !smooth ? "none"
        : box.style.opacity !== "1" ? `opacity ${EASE}`
            : ["top", "left", "width", "height", "opacity"].map(p => `${p} ${EASE}`).join(", ");
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), view = scrollerOf(a).getBoundingClientRect();
    const top = Math.max(Math.min(ra.top, rb.top), view.top);
    const bottom = Math.min(Math.max(ra.bottom, rb.bottom), view.bottom);
    Object.assign(box.style, {
        opacity: "1",
        left: `${ra.left}px`,
        width: `${ra.width}px`,
        top: `${top}px`,
        height: `${Math.max(0, bottom - top)}px`
    });
}

function begin() {
    selecting = true;
    start = hovered = null;
    box = document.createElement("div");
    Object.assign(box.style, {
        position: "fixed",
        opacity: "0",
        pointerEvents: "none",
        zIndex: "10000",
        ...boxStyle(settings.store)
    });
    hint = document.createElement("div");
    Object.assign(hint.style, {
        position: "fixed",
        top: "12px",
        left: "50%",
        transform: "translateX(-50%)",
        pointerEvents: "none",
        zIndex: "10001",
        padding: "6px 12px",
        borderRadius: "6px",
        background: "var(--background-floating, #111214)",
        color: "var(--text-normal, #dbdee1)",
        fontSize: "14px"
    });
    hint.textContent = "Click the first message (Esc to cancel)";
    document.body.append(box, hint);
    document.body.style.cursor = "crosshair";
}

function end() {
    selecting = false;
    start = hovered = null;
    box?.remove();
    hint?.remove();
    box = hint = null;
    document.body.style.cursor = "";
}

const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") aborted = true;
    if (selecting && e.key === "Escape") {
        e.preventDefault();
        end();
    } else if (!recording && comboOf(e) === settings.store.hotkey) {
        e.preventDefault();
        selecting ? end() : begin();
    }
};

const onMouseMove = (e: MouseEvent) => {
    if (!selecting) return;
    hovered = (e.target as Element).closest?.<HTMLElement>(MESSAGE) ?? hovered;
    drawBox();
};

const onScroll = () => selecting && drawBox(false);

// fadeOut: the final pulse also fades the box away, and stays faded until it's removed
const pulse = (fadeOut = false) => settings.store.animations
    ? box?.animate([
        { background: boxStyle(settings.store, 25).background, opacity: 1 },
        { background: boxStyle(settings.store).background, opacity: fadeOut ? 0 : 1 }
    ], { duration: 350, easing: "ease-out", fill: fadeOut ? "forwards" : "none" })
    : undefined;

const onClick = (e: MouseEvent) => {
    if (!selecting) return;
    const li = (e.target as Element).closest?.<HTMLElement>(MESSAGE);
    if (!li) return;
    e.preventDefault();
    e.stopPropagation();

    if (!start?.isConnected || channelOf(start) !== channelOf(li)) {
        start = li;
        drawBox();
        pulse();
        if (hint) hint.textContent = "Now click the last message (Esc to cancel)";
        return;
    }

    let [a, b] = [start, li];
    if (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING) [a, b] = [b, a];
    hovered = li;
    drawBox();
    selecting = false; // ignore input during the pulse
    // The box must be gone before capturing, so the pulse finishes first
    (pulse(true)?.finished ?? Promise.resolve()).catch(() => { }).then(() => {
        end();
        return run(a, b);
    }).catch(err => {
        console.error("[ScrollTheConvo]", err);
        showToast({ text: `Screenshot failed: ${err.message ?? err}`, variant: "critical" });
    }).finally(hideProgress);
};

const channelOf = (li: HTMLElement) => li.id.split("-")[2];
const messageOf = (li: HTMLElement) => li.id.split("-")[3];

async function run(first: HTMLElement, last: HTMLElement) {
    const { format, folder } = settings.store;
    const name = `discord-${channelOf(first)}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    aborted = false;

    if (format === "html") {
        const { htmlMedia, htmlSubfolder } = settings.store;
        // Embedded and online exports are single files, so they don't need the subfolder
        const sub = htmlSubfolder && htmlMedia === "folder" ? "Discord HTML exports" : "";
        const built = buildHtml(channelOf(first), messageOf(first), messageOf(last), `${name}_files`);
        const { assets } = built;
        let { html } = built;
        let failed = 0;
        // One asset per IPC call so the progress bar can move
        const embedded: (string | null)[] = [];
        if (htmlMedia !== "online") for (const [i, a] of assets.entries()) {
            if (aborted) throw new Error("Cancelled");
            showProgress(`Downloading media (${i + 1}/${assets.length})`, i / assets.length);
            if (htmlMedia === "folder") failed += await Native.saveAssets(folder, `${name}_files`, [a], sub);
            else embedded.push((await Native.fetchAssets([a.url]))[0]);
        }
        if (htmlMedia !== "folder") {
            failed = embedded.filter(d => !d).length;
            assets.forEach((a, i) => html = html.split(a.ref).join(esc(embedded[i] ?? a.url)));
        }
        showProgress("Saving");
        const path = await Native.save(folder, `${name}.html`, html, sub);
        notifySaved(path, failed ? ` (${failed} media kept as online links)` : "");
        return;
    }

    const isVideo = format === "webm" || format === "mp4";
    const saveFile = settings.store.save || isVideo;
    const copy = settings.store.clipboard && !isVideo;
    if (!saveFile && !copy) throw new Error("Saving and copying to clipboard are both turned off in the settings");

    const { canvas, frameHeight } = await stitch(first, last);
    if (!isVideo) showProgress("Encoding image");
    const blob = isVideo
        ? await toVideo(canvas, frameHeight, format)
        : await new Promise<Blob | null>(r => canvas.toBlob(r, format === "jpg" ? "image/jpeg" : "image/png", 0.92));
    if (!blob) throw new Error("Image encoding failed");

    if (copy) {
        // The clipboard only takes PNG, so re-encode JPGs
        const png = format === "png" ? blob : await new Promise<Blob | null>(r => canvas.toBlob(r, "image/png"));
        if (!png) throw new Error("Image encoding failed");
        await Native.copyImage(new Uint8Array(await png.arrayBuffer()));
    }
    if (saveFile) {
        showProgress("Saving");
        const path = await Native.save(folder, `${name}.${format}`, new Uint8Array(await blob.arrayBuffer()));
        notifySaved(path, copy ? " (copied to clipboard)" : "");
    } else {
        showNotification({ title: "ScrollTheConvo", body: "Copied to clipboard" });
    }
}

// Scrolls the selection through the message list one screen at a time and stitches the captures together
async function stitch(first: HTMLElement, last: HTMLElement) {
    const scroller = scrollerOf(first);
    const view = scroller.getBoundingClientRect();
    const left = Math.max(first.getBoundingClientRect().left, view.left);
    const width = Math.min(first.getBoundingClientRect().right, view.right) - left;
    const restoreScroll = scroller.scrollTop;

    // Transparent shield so hover highlights and message toolbars don't end up in the capture
    const shield = document.createElement("div");
    Object.assign(shield.style, { position: "fixed", inset: "0", zIndex: "10000", cursor: "progress" });
    document.body.appendChild(shield);
    // Hide scroll events from Discord so it doesn't load or drop messages (shifting the list) while we scroll
    const blockScroll = (e: Event) => e.target === scroller && e.stopImmediatePropagation();
    window.addEventListener("scroll", blockScroll, true);
    const { id: firstId } = first, { id: lastId } = last;

    // Shrink the capture window past anything Discord draws over the list edges (message box, header shadow)
    const list = first.closest("ol") ?? first.parentElement!;
    const midX = left + width / 2;
    const visible = (y: number) => list.contains(document.elementsFromPoint(midX, y).find(e => e !== shield) ?? null);
    let clearTop = view.top, clearBottom = view.bottom - 1;
    const limit = view.height / 4;
    while (clearTop - view.top < limit && !visible(clearTop)) clearTop++;
    while (view.bottom - clearBottom < limit && !visible(clearBottom)) clearBottom--;
    const clear = { top: clearTop, height: clearBottom + 1 - clearTop };

    const chunks: ImageBitmap[] = [];
    try {
        for (let y = 0, misses = 0, total = Infinity; y < total - 0.5;) {
            if (aborted) throw new Error("Cancelled");
            // Look the messages up again each step, Discord may have re-rendered them
            first = document.getElementById(firstId)!;
            last = document.getElementById(lastId)!;
            if (!first || !last) throw new Error("Discord unloaded the selected messages while capturing. Try a shorter selection");
            if (misses > 30) throw new Error(`Couldn't scroll to the selected messages (offset ${Math.round(first.getBoundingClientRect().top - clear.top + y)}, view ${Math.round(clear.height)})`);
            total = last.getBoundingClientRect().bottom - first.getBoundingClientRect().top;
            // "instant" overrides smooth scrolling, otherwise the list is still moving when captured
            // Aim 2px below the top edge: scrollTop snaps to (sub)pixels and could otherwise land just above it
            scroller.scrollTo({ top: scroller.scrollTop + first.getBoundingClientRect().top - clear.top + y - 2, behavior: "instant" });
            await sleep(150);
            // Re-measure after the wait: Discord may have loaded messages above and shifted the list
            const measured = first.getBoundingClientRect().top - clear.top + y;
            if (measured < -0.5 || measured >= clear.height - 1) {
                misses++;
                continue;
            }
            misses = 0;
            const offset = Math.max(0, measured);
            const h = Math.min(clear.height - offset, total - y);
            showProgress("Capturing", y / total);
            // Keep the progress bar out of the screenshot if it overlaps the captured area
            const r = bar!.getBoundingClientRect();
            const overlaps = r.bottom > clear.top + offset && r.top < clear.top + offset + h && r.right > left && r.left < left + width;
            if (overlaps) {
                bar!.style.visibility = "hidden";
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            }
            const png = await withTimeout(Native.capture({
                x: left,
                y: clear.top + offset,
                width,
                height: Math.round(h)
            }, window.innerWidth), 5000, "Screen capture").finally(() => bar && (bar.style.visibility = ""));
            chunks.push(await createImageBitmap(new Blob([png])));
            y += Math.round(h);
        }
    } finally {
        shield.remove();
        window.removeEventListener("scroll", blockScroll, true);
        scroller.scrollTo({ top: restoreScroll, behavior: "instant" });
    }

    const scale = chunks[0].width / width;
    const canvas = document.createElement("canvas");
    canvas.width = chunks[0].width;
    // Stack by real pixel height: captures can be a pixel off the CSS estimate, which left 1px gaps
    const pad = Math.round(Math.max(0, settings.store.padding) * scale);
    canvas.height = chunks.reduce((s, c) => s + c.height, 2 * pad);
    // shortcut: one canvas caps the height at ~32k px; split into several images if longer selections are needed
    if (canvas.height > MAX_CANVAS_SIDE) throw new Error(`Selection too tall (${canvas.height}px, max ${MAX_CANVAS_SIDE}px). Select fewer messages`);

    const ctx = canvas.getContext("2d")!;
    // The scroller itself is usually transparent, so use the first ancestor with a real background
    let bg = "#000";
    for (let el: HTMLElement | null = scroller; el; el = el.parentElement) {
        const c = getComputedStyle(el).backgroundColor;
        if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) {
            bg = c;
            break;
        }
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let dy = pad;
    for (const bmp of chunks) {
        ctx.drawImage(bmp, 0, dy);
        dy += bmp.height;
        bmp.close();
    }
    return { canvas, frameHeight: Math.round(view.height * scale) };
}

// WebCodecs codec strings, tried in order until one is supported (high profiles/levels first, fallbacks for software encoders)
const CODECS = {
    vp9: { label: "VP9", ids: ["vp09.00.51.08", "vp09.00.41.08"], webm: "V_VP9", mp4: "vp9" },
    vp8: { label: "VP8", ids: ["vp8"], webm: "V_VP8" },
    av1: { label: "AV1", ids: ["av01.0.12M.08", "av01.0.08M.08"], webm: "V_AV1", mp4: "av1" },
    h264: { label: "H.264", ids: ["avc1.640034", "avc1.4d0034", "avc1.42e034"], mp4: "avc" },
    hevc: { label: "H.265 (HEVC)", ids: ["hvc1.1.6.L153.B0", "hvc1.1.6.L123.B0"], mp4: "hevc" }
} as const;

// Encodes frame by frame with WebCodecs (faster than real time, no dropped frames) and muxes with
// a proper duration and seek index, which MediaRecorder output lacks
async function toVideo(src: HTMLCanvasElement, frameHeight: number, format: "webm" | "mp4") {
    const { videoFps: fps, videoBitrate, videoKeyframes, videoEncoder, videoSpeed } = settings.store;
    const codec = CODECS[format === "webm" ? settings.store.webmCodec : settings.store.mp4Codec];
    const muxCodec = codec[format as keyof typeof codec] as string;
    // Even sizes only: YUV 4:2:0 video can't have odd dimensions, and players reject such files
    const width = src.width & ~1, height = Math.min(frameHeight, src.height) & ~1;

    let config: VideoEncoderConfig | undefined;
    for (const id of codec.ids) {
        const candidate: VideoEncoderConfig = { codec: id, width, height, bitrate: videoBitrate * 1e6, framerate: fps, hardwareAcceleration: videoEncoder as HardwareAcceleration };
        if ((await VideoEncoder.isConfigSupported(candidate)).supported) {
            config = candidate;
            break;
        }
    }
    if (!config) throw new Error(`${codec.label} encoding isn't available${videoEncoder === "no-preference" ? "" : ` with the ${videoEncoder === "prefer-hardware" ? "hardware" : "software"} encoder`}. Try another codec or encoder in the settings`);

    const target = format === "webm" ? new WebmTarget() : new Mp4Target();
    const muxer = format === "webm"
        ? new WebmMuxer({ target: target as WebmTarget, video: { codec: muxCodec, width, height, frameRate: fps } })
        : new Mp4Muxer({ target: target as Mp4Target, video: { codec: muxCodec as any, width, height, frameRate: fps }, fastStart: "in-memory" });
    let failure: DOMException | null = null;
    const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: e => failure = e
    });
    encoder.configure(config);

    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d")!;
    const travel = src.height - height;
    const hold = Math.round(fps / 2); // half a second still at the start and end
    const scrollFrames = Math.max(fps, Math.round(travel / (600 * videoSpeed) * fps));
    const keyEvery = Math.max(1, Math.round(fps * videoKeyframes));
    const frames = hold * 2 + scrollFrames;

    for (let i = 0; i < frames; i++) {
        if (failure) throw failure;
        if (i % 10 === 0) {
            if (aborted) throw new Error("Cancelled");
            showProgress(`Encoding ${format.toUpperCase()}`, i / frames);
            await sleep(0); // let the progress bar repaint
        }
        ctx.drawImage(src, 0, -travel * Math.min(1, Math.max(0, (i - hold) / scrollFrames)));
        const frame = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
        frame.close();
        // Backpressure: don't queue the whole video in memory
        while (encoder.encodeQueueSize > 8) await new Promise(r => encoder.addEventListener("dequeue", r, { once: true }));
    }
    await encoder.flush();
    encoder.close();
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([target.buffer], { type: `video/${format}` });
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

function buildHtml(channelId: string, firstId: string, lastId: string, assetDir: string) {
    const all = MessageStore.getMessages(channelId)._array;
    const i = all.findIndex(m => m.id === firstId), j = all.findIndex(m => m.id === lastId);
    if (i < 0 || j < 0) throw new Error("Selected messages are not loaded");
    const messages = all.slice(Math.min(i, j), Math.max(i, j) + 1);

    // ref is the exact local path written into the HTML, so other media modes can swap it out
    const assets: { url: string; file: string; ref: string; }[] = [];
    const local = (url: string) => {
        const file = `${assets.length}_${(new URL(url).pathname.split("/").pop() || "file").replace(/[^\w.-]/g, "_").slice(-80)}`;
        const ref = `${encodeURIComponent(assetDir)}/${encodeURIComponent(file)}`;
        assets.push({ url, file, ref });
        return ref;
    };
    // Local copy first, the online URL if the download failed
    const src = (rawUrl: string) => {
        const url = new URL(rawUrl, location.href).href;
        return `src="${esc(local(url))}" data-remote="${esc(url)}" onerror="this.onerror=null;this.src=this.dataset.remote"`;
    };

    // Turns raw <@id>, <@&id>, <#id>, <:emoji:id>, <t:unix:style>, @everyone into HTML for markdown()
    const token = (raw: string, links: boolean) => {
        const tag = (label: string, href?: string, style = "") => links && href
            ? `<a class="mention" href="${href}" target="_blank"${style}>${esc(label)}</a>`
            : `<span class="mention"${style}>${esc(label)}</span>`;
        let m: RegExpExecArray | null;
        if ((m = /^<@!?(\d+)>$/.exec(raw))) {
            const u = UserStore.getUser(m[1]) as any;
            return tag(`@${u?.globalName ?? u?.username ?? m[1]}`, `https://discord.com/users/${m[1]}`);
        }
        if ((m = /^<@&(\d+)>$/.exec(raw))) {
            const role = GuildRoleStore.getRole(guildId, m[1]);
            return tag(`@${role?.name ?? "unknown-role"}`, undefined, role?.colorString ? ` style="color:${esc(role.colorString)};background:${esc(role.colorString)}26"` : "");
        }
        if ((m = /^<#(\d+)>$/.exec(raw))) {
            const c = ChannelStore.getChannel(m[1]);
            return tag(`#${c?.name ?? "unknown-channel"}`, `https://discord.com/channels/${esc(c?.guild_id ?? "@me")}/${m[1]}`);
        }
        if ((m = /^<(a?):(\w+):(\d+)>$/.exec(raw)))
            return `<img class="emoji" alt=":${m[2]}:" title=":${m[2]}:" src="https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? "gif" : "webp"}?size=48">`;
        if ((m = /^<t:(-?\d+)(?::(\w))?>$/.exec(raw))) {
            const d = new Date(Number(m[1]) * 1000);
            return `<span class="mention" title="${esc(d.toLocaleString())}">${esc(m[2] === "R" ? moment(d).fromNow() : d.toLocaleString())}</span>`;
        }
        return tag(raw);
    };
    const content = (text: unknown, links = true) => markdown(String(text ?? ""), raw => token(raw, links), links);

    const media = (url: string, type = "") =>
        type.startsWith("video/") ? `<video controls preload="metadata" ${src(url)}></video>`
            : type.startsWith("audio/") ? `<audio controls ${src(url)}></audio>`
                : type.startsWith("image/") ? `<a href="${esc(url)}" target="_blank"><img class="media" ${src(url)}></a>`
                    : `<a class="file" href="${esc(url)}" target="_blank">${esc(decodeURIComponent(url.split("?")[0].split("/").pop() ?? url))}</a>`;

    const embed = (e: Message["embeds"][number]) => {
        if (e.type === "gifv" && e.video) return `<video autoplay loop muted ${src(e.video.proxyURL ?? e.video.url)}></video>`;
        if (e.video?.proxyURL) return `<video controls preload="metadata" ${src(e.video.proxyURL)}></video>`;
        const img = e.image ?? e.thumbnail;
        return `<div class="embed" style="border-color:${esc(typeof e.color === "number" ? `#${(e.color as number).toString(16).padStart(6, "0")}` : e.color || "#1e1f22")}">
            ${e.provider ? `<div class="sub">${esc(e.provider.name)}</div>` : ""}
            ${e.author ? `<div>${e.author.url ? `<a href="${esc(e.author.url)}" target="_blank">${esc(e.author.name)}</a>` : esc(e.author.name)}</div>` : ""}
            ${e.rawTitle ? `<div class="title">${e.url ? `<a href="${esc(e.url)}" target="_blank">${esc(e.rawTitle)}</a>` : esc(e.rawTitle)}</div>` : ""}
            ${e.rawDescription ? `<div>${content(e.rawDescription)}</div>` : ""}
            ${img ? `<a href="${esc(e.url || img.url)}" target="_blank"><img class="media" ${src(img.proxyURL ?? img.url)}></a>` : ""}
        </div>`;
    };

    const name = (m: Message) => esc((m.author as any).globalName ?? m.author.username);
    const time = (m: Message) => `<span class="sub">${esc(new Date(m.timestamp as any).toLocaleString())}</span>`;
    const me = UserStore.getCurrentUser()?.id;
    const user = (id?: string) => {
        const u = id ? UserStore.getUser(id) : null;
        return `<b>${u ? esc((u as any).globalName ?? u.username) : "someone"}</b>`;
    };
    // Jump within the export when the message is in it, otherwise open it in Discord
    const exported = new Set(messages.map(m => m.id));
    const guildId = ChannelStore.getChannel(channelId)?.guild_id ?? "@me";
    const link = (id: string) => exported.has(id) ? `#m-${esc(id)}` : `https://discord.com/channels/${esc(guildId)}/${esc(channelId)}/${esc(id)}" target="_blank`;
    const jump = (id: string | undefined, text: string) => id ? `<a href="${link(id)}">${text}</a>` : text;

    // Texts and icons for system messages ported from DiscordChatExporter (MIT, (c) Oleksii Holub); calls, boosts and follows added
    const system = (m: Message): [keyof typeof ICONS, string, string?] | null => {
        const who = `<b>${name(m)}</b>`;
        const ref = m.messageReference?.message_id;
        const mentioned = m.mentions?.[0];
        switch (m.type as number) {
            case 1: return ["join", mentioned ? `${who} added ${user(mentioned)} to the group.` : `${who} added a recipient.`];
            case 2: return ["leave", !mentioned ? `${who} removed a recipient.`
                : mentioned === m.author.id ? `${who} left the group.` : `${who} removed ${user(mentioned)} from the group.`];
            case 3: {
                const { endedTimestamp, participants = [] } = m.call ?? {};
                const lasted = endedTimestamp
                    ? ` that lasted ${esc(moment.duration(new Date(endedTimestamp as any).getTime() - new Date(m.timestamp as any).getTime()).humanize())}`
                    : "";
                return participants.includes(me)
                    ? ["call", `${who} started a call${lasted}.`]
                    : ["missedCall", `You missed a call from ${who}${lasted}.`];
            }
            case 4: return ["pencil", `${who} changed the channel name: <b>${esc(m.content)}</b>`];
            case 5: return ["pencil", `${who} changed the channel icon.`];
            case 6: return ["pin", `${who} pinned ${jump(ref, "a message")} to this channel.`];
            case 7: return ["join", `${who} joined the server.`];
            case 8: case 9: case 10: case 11: {
                const times = Number(m.content) > 1 ? ` <b>${Number(m.content)} times</b>` : "";
                const guild = GuildStore.getGuild(ChannelStore.getChannel(channelId)?.guild_id)?.name ?? "The server";
                const level = (m.type as number) > 8 ? ` <b>${esc(guild)}</b> has achieved <b>Level ${(m.type as number) - 8}!</b>` : "";
                return ["boost", `${who} just boosted the server${times}!${level}`];
            }
            case 12: return ["join", `${who} has added <b>${esc(m.content)}</b> to this channel. Its most important updates will show up here.`];
            case 18: return ["thread", `${who} started a thread: <b>${esc(m.content)}</b>`];
            case 46: {
                // Field names from DiscordChatExporter's PollResultEmbedProjection
                const fields = m.embeds.flatMap(e => e.fields ?? []);
                const field = (key: string) => fields.find(f => f.rawName === key)?.rawValue;
                const question = field("poll_question_text");
                const total = Number(field("total_votes") ?? 0), winnerVotes = Number(field("victor_answer_votes") ?? 0);
                const winner = field("victor_answer_id") != null;
                const emoji = pollEmoji({ id: field("victor_answer_emoji_id"), name: field("victor_answer_emoji_name"), animated: field("victor_answer_emoji_animated") === "true" });
                const card = `<div class="poll-result">
                    <div>
                        <div class="title">${winner ? `${emoji} ${esc(field("victor_answer_text"))} <span class="win">✓</span>` : "Poll closed"}</div>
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
        if ((m.type as number) !== 19 || !m.messageReference) return "";
        const { channel_id, message_id } = m.messageReference;
        // Older replied-to messages aren't in MessageStore, Discord keeps them in ReferencedMessageStore
        const r = MessageStore.getMessage(channel_id, message_id) ?? ReferencedMessageStore.getMessageByReference(m.messageReference)?.message;
        if (!r) return `<div class="reply sub">${jump(message_id, "Original message was deleted or isn't loaded")}</div>`;
        const preview = content(String(r.content ?? "").replace(/\n/g, " ").slice(0, 120), false) || "<i>Click to see attachment</i>";
        return `<div class="reply"><img class="ravatar" ${src(IconUtils.getUserAvatarURL(r.author, false, 32))}><b>${name(r)}</b> ${jump(r.id, preview)}</div>`;
    };

    const pollEmoji = (e?: { id?: string | null; name?: string; animated?: boolean; }) => !e ? ""
        : e.id ? `<img class="emoji" src="https://cdn.discordapp.com/emojis/${esc(e.id)}.${e.animated ? "gif" : "webp"}?size=48">`
            : esc(e.name ?? "");
    const poll = (m: Message) => {
        const p = m.poll as any;
        if (!p) return "";
        // Counts come from the API shape (results.answer_counts) or, in Discord's client, vote "reactions" keyed by answer id
        const votes = (id: number) => p.results?.answer_counts?.find((c: any) => c.id === id)?.count
            ?? (m as any).reactions?.find((r: any) => !r.emoji?.id && r.emoji?.name === String(id))?.count ?? 0;
        const counts = p.answers.map((a: any) => votes(a.answer_id));
        const total = counts.reduce((x: number, y: number) => x + y, 0);
        const expiry = p.expiry ? new Date(p.expiry) : null;
        const status = !expiry ? "" : expiry.getTime() < Date.now() ? " · Poll closed" : ` · Ends ${esc(expiry.toLocaleString())}`;
        return `<div class="poll">
            <div class="title">${esc(p.question?.text)}</div>
            <div class="sub">${p.allow_multiselect ? "Select one or more answers" : "Select one answer"}</div>
            ${p.answers.map((a: any, i: number) => `
            <div class="answer">
                <div class="bar" style="width:${total ? Math.round(counts[i] / total * 100) : 0}%"></div>
                <span>${pollEmoji(a.poll_media?.emoji)} ${esc(a.poll_media?.text)}</span>
                <span class="sub">${counts[i]} vote${counts[i] === 1 ? "" : "s"} · ${total ? Math.round(counts[i] / total * 100) : 0}%</span>
            </div>`).join("")}
            <div class="sub">${total} vote${total === 1 ? "" : "s"}${status}</div>
        </div>`;
    };

    // Format 3 is Lottie (vector animation JSON), which needs a player library, so it gets a placeholder
    const stickers = (m: Message) => (m.stickerItems ?? []).map(st => (st.format_type as number) === 3
        ? `<div class="sticker-lottie" title="${esc(st.name)}">Sticker: ${esc(st.name)}</div>`
        : `<img class="sticker" alt="${esc(st.name)}" title="${esc(st.name)}" ${src(`https://media.discordapp.net/stickers/${st.id}.${(st.format_type as number) === 4 ? "gif" : "png"}?size=160`)}>`
    ).join("");

    const reactions = (m: Message) => {
        const answerIds = new Set(((m.poll as any)?.answers ?? []).map((a: any) => String(a.answer_id)));
        // Poll votes live in reactions too, keyed by answer id without an emoji id
        const list = ((m as any).reactions ?? []).filter((r: any) => r.emoji?.id || !answerIds.has(r.emoji?.name));
        if (!list.length) return "";
        return `<div class="reactions">${list.map((r: any) => `<span class="reaction${r.me ? " me" : ""}" title=":${esc(r.emoji?.name)}:">${pollEmoji(r.emoji)} ${esc(r.count)}</span>`).join("")}</div>`;
    };

    const body = messages.map(m => {
        const sys = system(m);
        if (sys) return `
        <div class="msg system" id="m-${esc(m.id)}">
            ${ICONS[sys[0]]}
            <div>${sys[1]} ${time(m)}${sys[2] ?? ""}</div>
        </div>`;
        return `
        <div class="msg" id="m-${esc(m.id)}">
            <img class="avatar" ${src(IconUtils.getUserAvatarURL(m.author, true, 64))}>
            <div>
                ${reply(m)}
                <div><b>${name(m)}</b> ${time(m)}</div>
                ${m.embeds.length && /^https?:\/\/\S+$/.test(m.content.trim()) ? "" : `<div>${content(m.content)}</div>`}
                ${poll(m)}
                ${stickers(m)}
                ${m.attachments.map(a => media(a.proxy_url || a.url, a.content_type)).join("")}
                ${m.embeds.filter(e => e.type !== "poll_result").map(embed).join("")}
                ${reactions(m)}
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

export default definePlugin({
    name: "ScrollTheConvo",
    description: "Screenshot a range of messages (press the hotkey, click the first and last message) and save it as PNG, JPG, WebM, MP4 or HTML",
    authors: [{ name: "steven", id: 0n }],
    settings,

    start() {
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("mousemove", onMouseMove, true);
        document.addEventListener("click", onClick, true);
        document.addEventListener("scroll", onScroll, true);
    },

    stop() {
        end();
        document.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("mousemove", onMouseMove, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("scroll", onScroll, true);
    }
});
