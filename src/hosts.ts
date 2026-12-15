/*
 * ScrollTheConvo
 * Copyright (c) 2026 the ScrollTheConvo authors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Media is only downloaded from Discord's own hosts. QuickJS has no URL class, so this is one anchored pattern
export const isDiscordUrl = (url: string) => /^https:\/\/(?:[\w-]+\.)*(?:discordapp\.com|discordapp\.net|discord\.com)\//.test(url);
