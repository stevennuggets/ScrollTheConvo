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
import { showToast, useEffect, useState } from "@webpack/common";

import { buildHtml } from "./html";
import { esc } from "./markdown";
import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer } from "./vendor/mp4-muxer";
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer } from "./vendor/webm-muxer";

const Native = VencordNative.pluginHelpers.ScrollTheConvo as PluginNative<typeof import("./native")>;

const MESSAGE = 'li[id^="chat-messages-"]';
const MAX_CANVAS_SIDE = 32767; // Chromium canvas limit
const MAX_EMBED_TOTAL = 200 * 1024 * 1024; // characters of embedded media in one HTML file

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
    } else if (!recording && !(box && !selecting) && comboOf(e) === settings.store.hotkey) { // not during the final pulse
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
    aborted = false; // reset here, not in run(), so Esc during the pulse still cancels
    // The box must be gone before capturing, so the pulse finishes first
    (pulse(true)?.finished ?? Promise.resolve()).catch(() => { }).then(() => {
        end();
        if (!aborted) return run(a, b);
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
        let embeddedSize = 0;
        if (htmlMedia !== "online") for (const [i, a] of assets.entries()) {
            if (aborted) throw new Error("Cancelled");
            showProgress(`Downloading media (${i + 1}/${assets.length})`, i / assets.length);
            if (htmlMedia === "folder") failed += await Native.saveAsset(folder, `${name}_files`, a, sub) ? 0 : 1;
            else {
                // Past the cap the rest stay online links: JS strings max out around 512M characters
                const data = embeddedSize < MAX_EMBED_TOTAL ? await Native.fetchAsset(a.url) : null;
                embeddedSize += data?.length ?? 0;
                embedded.push(data);
            }
        }
        if (htmlMedia !== "folder" && assets.length) {
            failed = assets.length - embedded.filter(Boolean).length;
            // One pass: replacing asset by asset copied the whole page each time
            const byRef = new Map(assets.map((a, i) => [a.ref, esc(embedded[i] ?? a.url)]));
            html = html.replace(new RegExp([...byRef.keys()].map(r => r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"), r => byRef.get(r)!);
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
