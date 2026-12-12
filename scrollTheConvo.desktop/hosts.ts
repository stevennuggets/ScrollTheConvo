/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Kept free of Electron imports so `node test.mjs` can test it
export function isDiscordUrl(url: string) {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(discordapp\.com|discordapp\.net|discord\.com)$/.test(u.hostname);
}
