#!/usr/bin/env node
// ScrollTheConvo installer for Windows, macOS and Linux (experimental, only tested on Linux).
// Builds Vencord from source with the plugin and points Vesktop at the build.
// Usage: node install.mjs [--dir <path to Vencord checkout>] [--yes]

import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const PLUGIN_REPO = "https://github.com/stevennuggets/ScrollTheConvo.git";
const VENCORD_REPO = "https://github.com/Vendicated/Vencord.git";
const PLUGIN = "scrollTheConvo.desktop";
const isWin = platform() === "win32";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const vencordDir = resolve(option("--dir") ?? join(homedir(), "Vencord"));
const yes = flag("--yes");

const step = (msg) => console.log(`\n==> ${msg}`);
const fail = (msg) => { console.error(`\nError: ${msg}`); process.exit(1); };

// shell only on Windows, where npx is a .cmd; callers pass no paths as args there (cwd instead) so spaces are safe
function run(cmd, cmdArgs, cwd, { shell = false, capture = false } = {}) {
    const r = spawnSync(cmd, cmdArgs, { cwd, stdio: capture ? "pipe" : "inherit", shell, encoding: "utf8" });
    if (r.error) fail(`could not run ${cmd}: ${r.error.message}`);
    if (r.status !== 0) fail(`${cmd} ${cmdArgs.join(" ")} failed (exit ${r.status})`);
    return r.stdout;
}
const pnpm = (pnpmArgs) => run("npx", ["-y", "pnpm@10", ...pnpmArgs], vencordDir, { shell: isWin });

async function ask(question) {
    if (yes) return true;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`${question} [Y/n] `);
    rl.close();
    return !/^n/i.test(answer.trim());
}

function vesktopConfigDirs() {
    const home = homedir();
    if (isWin) return [join(process.env.APPDATA ?? join(home, "AppData", "Roaming"), "vesktop")];
    if (platform() === "darwin") return [join(home, "Library", "Application Support", "vesktop")];
    return [
        join(process.env.XDG_CONFIG_HOME ?? join(home, ".config"), "vesktop"),
        join(home, ".var", "app", "dev.vencord.Vesktop", "config", "vesktop") // Flatpak
    ];
}

function vesktopRunning() {
    if (isWin) return /vesktop\.exe/i.test(spawnSync("tasklist", ["/FI", "IMAGENAME eq Vesktop.exe"], { encoding: "utf8" }).stdout ?? "");
    return spawnSync("pgrep", ["-ix", "vesktop"]).status === 0;
}

function editJson(file, edit) {
    const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    // Only the first run backs up, so re-running to update keeps the original settings
    if (existsSync(file) && !existsSync(`${file}.bak`)) copyFileSync(file, `${file}.bak`);
    else mkdirSync(dirname(file), { recursive: true });
    edit(data);
    writeFileSync(file, JSON.stringify(data, null, 4));
}

// --- checks
const [major] = process.versions.node.split(".").map(Number);
if (major < 18) fail(`Node.js 18 or newer is needed (you have ${process.version}). Get it from https://nodejs.org`);
if (spawnSync("git", ["--version"]).status !== 0) fail("git is needed. Get it from https://git-scm.com");

console.log(`ScrollTheConvo installer (experimental)\nVencord will be built in: ${vencordDir}`);

// --- Vencord source
if (existsSync(join(vencordDir, ".git"))) {
    step("Updating Vencord");
    run("git", ["pull", "--ff-only"], vencordDir);
} else if (existsSync(vencordDir)) {
    fail(`${vencordDir} exists but isn't a git checkout. Pick another folder with --dir`);
} else {
    step("Downloading Vencord");
    run("git", ["clone", "--depth", "1", VENCORD_REPO, vencordDir]);
}

step("Installing Vencord's dependencies (this can take a minute)");
pnpm(["install", "--frozen-lockfile"]);

// --- plugin: from this checkout when run inside the repo, else the latest release tag (main if there are none)
step("Adding the ScrollTheConvo plugin");
const here = dirname(fileURLToPath(import.meta.url));
let source = join(here, PLUGIN);
let tmp;
if (!existsSync(source)) {
    const tags = run("git", ["ls-remote", "--tags", "--refs", "--sort=-v:refname", PLUGIN_REPO, "v*"], undefined, { capture: true });
    const latest = tags.split("\n")[0]?.split("refs/tags/")[1]?.trim();
    tmp = mkdtempSync(join(tmpdir(), "scrolltheconvo-"));
    run("git", ["clone", "--depth", "1", ...(latest ? ["--branch", latest] : []), PLUGIN_REPO, tmp]);
    source = join(tmp, PLUGIN);
    console.log(`Using ${latest ?? "the main branch"}`);
}
const dest = join(vencordDir, "src", "userplugins", PLUGIN);
rmSync(dest, { recursive: true, force: true });
// Copy, not symlink: Vencord's import aliases don't resolve through symlinks
cpSync(source, dest, { recursive: true });
if (tmp) rmSync(tmp, { recursive: true, force: true });

step("Building Vencord");
pnpm(["build"]);
const dist = join(vencordDir, "dist");

// --- Vesktop
const configDir = vesktopConfigDirs().find(existsSync);
if (!configDir) {
    console.log(`\nVesktop wasn't found, so nothing else was changed.
- Vesktop: install it, then run this installer again.
- Discord desktop app: run "npx pnpm@10 inject" in ${vencordDir} and follow its prompts.`);
    process.exit(0);
}

step("Setting up Vesktop");
while (vesktopRunning()) {
    if (yes || !await ask("Vesktop is running and has to be closed first (it overwrites its settings on exit). Close it, then continue?"))
        fail(`Vesktop is still running, so it was not changed. Close it and run this again, or set Vesktop's Vencord Location to ${dist} and enable ScrollTheConvo yourself.`);
}
editJson(join(configDir, "state.json"), s => { s.vencordDir = dist; });
editJson(join(configDir, "settings", "settings.json"), s => {
    s.plugins ??= {};
    s.plugins.ScrollTheConvo = { ...s.plugins.ScrollTheConvo, enabled: true };
});
console.log(`Vesktop now loads Vencord from ${dist} with ScrollTheConvo enabled.
Backups of the changed files were saved next to them as .bak.`);
if (configDir.includes("dev.vencord.Vesktop"))
    console.log(`Flatpak Vesktop needs access to that folder: flatpak override --user --filesystem=${vencordDir} dev.vencord.Vesktop`);

console.log("\nDone! Start Vesktop and press Ctrl+Shift+S in a channel.");
