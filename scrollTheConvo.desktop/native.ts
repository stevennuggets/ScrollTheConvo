/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as electron from "electron";
import { app, BrowserWindow, clipboard, dialog, IpcMainInvokeEvent, nativeImage, Rectangle, shell } from "electron";
import { createWriteStream } from "fs";
import { mkdir, rm, writeFile } from "fs/promises";
import { basename, join } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";

import { isDiscordUrl } from "./hosts";

// Only files this plugin wrote may be opened, so the renderer can't launch arbitrary paths
const saved = new Set<string>();

// rect is in CSS pixels; capturePage wants window pixels, which differ when Discord is zoomed
export async function capture(e: IpcMainInvokeEvent, rect: Rectangle, cssWidth: number) {
    const k = BrowserWindow.fromWebContents(e.sender)!.getContentBounds().width / cssWidth;
    const x = Math.round(rect.x * k), y = Math.round(rect.y * k);
    const img = await e.sender.capturePage({
        x, y,
        width: Math.round((rect.x + rect.width) * k) - x,
        height: Math.round((rect.y + rect.height) * k) - y
    });
    return new Uint8Array(img.toPNG());
}

export function copyImage(_: IpcMainInvokeEvent, png: Uint8Array<ArrayBuffer>) {
    // Newer Electron (Vesktop) replaced writeImage with the web-style ClipboardItem API
    const { ClipboardItem } = electron as any;
    if (ClipboardItem) (clipboard as any).write([new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) })]);
    else clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(png)));
}

export async function chooseFolder() {
    const r = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : r.filePaths[0];
}

// sub: optional single subfolder name (basename'd so it can't escape the save folder)
const baseDir = (folder: string, sub = "") => join(folder || app.getPath("pictures"), basename(sub));

export async function save(_: IpcMainInvokeEvent, folder: string, name: string, data: Uint8Array | string, sub = "") {
    const dir = baseDir(folder, sub);
    await mkdir(dir, { recursive: true });
    const path = join(dir, basename(name));
    await writeFile(path, data);
    saved.add(path);
    return path;
}

export async function openFile(_: IpcMainInvokeEvent, path: string) {
    if (saved.has(path)) await shell.openPath(path);
}

async function download(url: string) {
    if (!isDiscordUrl(url)) throw new Error("not a Discord URL");
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(String(res.status));
    return res;
}

// Downloads Discord CDN media next to an HTML export so it keeps working after the signed URLs expire
export async function saveAsset(_: IpcMainInvokeEvent, folder: string, dirName: string, asset: { url: string; file: string; }, sub = "") {
    const dir = join(baseDir(folder, sub), basename(dirName));
    await mkdir(dir, { recursive: true });
    const path = join(dir, basename(asset.file));
    try {
        // Streamed to disk, so big videos never sit in memory whole
        await pipeline(Readable.fromWeb((await download(asset.url)).body as any), createWriteStream(path));
        return true;
    } catch {
        await rm(path, { force: true }); // no half-written file; the page falls back to the online link
        return false;
    }
}

const MAX_EMBED = 25 * 1024 * 1024;

// Media as a data: URI for single-file HTML exports; null (keep the online link) on failure or for files over 25 MB
export async function fetchAsset(_: IpcMainInvokeEvent, url: string) {
    try {
        const res = await download(url);
        // Check the announced size first, so huge files aren't downloaded just to be dropped
        if (Number(res.headers.get("content-length")) > MAX_EMBED) {
            await res.body!.cancel();
            return null;
        }
        const data = Buffer.from(await res.arrayBuffer());
        const type = res.headers.get("content-type") ?? "application/octet-stream";
        return data.length > MAX_EMBED ? null : `data:${type};base64,${data.toString("base64")}`;
    } catch {
        return null;
    }
}
