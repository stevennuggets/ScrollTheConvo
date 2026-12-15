// Run: node test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import { isDiscordUrl } from "./src/hosts.ts";
import { markdown } from "./src/markdown.ts";

const tok = raw => raw === "<@1>" ? '<span class="mention">@a_b_c</span>' : null;
const md = (s, links) => markdown(s, tok, links);

assert.equal(md("**b** *i* _i_ __u__ ~~s~~ ***bi***"), "<b>b</b> <i>i</i> <i>i</i> <u>u</u> <s>s</s> <b><i>bi</i></b>");
assert.equal(md("```js\nconst a = 1 * 2;\n```"), '<pre><code class="lang-js">const a = 1 * 2;</code></pre>');
assert.equal(md("before\n```\n<x>\n```\nafter"), "before<pre><code>&#60;x&#62;</code></pre>after");
assert.equal(md("`*not bold*`"), "<code>*not bold*</code>");
// URLs and mentions keep their underscores and stars
assert.equal(md("https://x.com/a_b_c *hi* <@1>"), '<a href="https://x.com/a_b_c" target="_blank">https://x.com/a_b_c</a> <i>hi</i> <span class="mention">@a_b_c</span>');
assert.equal(md("[site](https://x.com)"), '<a href="https://x.com" target="_blank">site</a>');
assert.equal(md("[site](https://x.com)", false), "site");
assert.equal(md("> quote\n# Head\n- item\nplain\nline"), '<blockquote>quote</blockquote><h1>Head</h1><div class="li" style="margin-left:16px">item</div>plain<br>line');
assert.equal(md(">>> a\nb"), "<blockquote>a</blockquote><blockquote>b</blockquote>");
assert.equal(md("||secret||"), "<span class=\"spoiler\" onclick=\"this.classList.add('shown')\">secret</span>");
assert.equal(md("<script>&"), "&#60;script&#62;&#38;");
assert.equal(md("snake_case_name 2*3*4"), "snake_case_name 2<i>3</i>4");
console.log("markdown ok");

// Media downloads run with full file access, so only Discord's own HTTPS hosts may pass
assert.ok(isDiscordUrl("https://cdn.discordapp.com/attachments/1/2/a.png"));
assert.ok(isDiscordUrl("https://media.discordapp.net/stickers/1.png"));
assert.ok(!isDiscordUrl("https://evildiscord.com/a.png"));
assert.ok(!isDiscordUrl("https://cdn.discordapp.com.evil.net/a.png"));
assert.ok(!isDiscordUrl("http://cdn.discordapp.com/a.png"));
console.log("hosts ok");

const cache = new DatabaseSync(":memory:");
for (const table of ["guilds", "channels"]) cache.exec(`CREATE TABLE ${table} (k TEXT PRIMARY KEY NOT NULL, v BLOB NOT NULL) WITHOUT ROWID`);
const put = (table, k, v) => cache.prepare(`INSERT INTO ${table} VALUES (?, ?)`).run(k, Buffer.from(JSON.stringify(v)));
const key = id => id.padStart(20, "0");
put("guilds", key("6"), { properties: { name: "Guild" }, roles: [{ id: "7", name: "mods", color: 0xff0000 }] });
put("channels", `${key("6")}:${key("5")}`, { id: "5", guild_id: "6", name: "here" });
put("channels", `${key("6")}:${key("8")}`, { id: "8", guild_id: "6", name: "general" });

// Runs the built plugin against a fake Discord: pick two messages, look at what reaches the native library
async function capture(messages, from, to, values = {}, { allowed = true, refuse = false } = {}) {
    const actions = {}, notes = [], calls = [];
    let job;
    const phoenix = {
        settings: { define: specs => ({ ...Object.fromEntries(Object.entries(specs).map(([k, v]) => [k, v.default])), ...values }) },
        ui: {
            addMessageAccessory: () => Object.assign(() => { }, { update() { } }),
            addMessageAction: a => actions[a.label] = a,
            notify: n => (notes.push(n), () => { }),
            toast() { }
        },
        log: { error() { }, warn: text => assert.fail(text) },
        sleep: async () => { },
        native: {
            load: async (url, sha256) => (assert.match(sha256, /^[0-9a-f]{64}$/), 1),
            call: (_, name, arg) => name === "stc_start" ? void (job = arg) : "done\t/pictures/x\t0"
        },
        stores: {
            // A real SQLite, so the queries themselves are tested
            sql: async (query, ...args) => cache.prepare(query).all(...args)
        },
        discord: {
            me: async () => ({ id: "1", username: "ann" }),
            get: async path => {
                calls.push(path);
                const after = /messages\?limit=100&after=(\d+)/.exec(path);
                if (refuse) return { ok: false, status: 403, text: () => '{"message": "Missing Access"}' };
                assert.ok(after, `unexpected request ${path}`);
                const body = messages.filter(m => BigInt(m.id) > BigInt(after[1])).slice(0, 100).reverse();
                return { ok: true, status: 200, json: () => body };
            }
        }
    };
    if (!allowed) delete phoenix.native;
    vm.runInNewContext(readFileSync("dist/scroll-the-convo.js", "utf8"), { phoenix });
    actions["Capture from here"].onPress({ channelId: "5", messageId: from });
    if (!allowed) return { notes, calls };
    assert.ok(actions["Capture to here"].visible({ channelId: "5" }));
    assert.ok(!actions["Capture to here"].visible({ channelId: "9" }));
    await actions["Capture to here"].onPress({ channelId: "5", messageId: to });
    return { job, notes, calls };
}

const author = { id: "2", username: "ann", global_name: "Ann <3", avatar: "abc" };
const message = (id, extra) => ({ id: String(id), channel_id: "5", type: 0, author, content: `text ${id}`, timestamp: "2026-12-15T12:00:00Z", mentions: [], attachments: [], embeds: [], ...extra });
const ids = html => [...html.matchAll(/id="m-(\d+)"/g)].map(m => Number(m[1]));

const many = Array.from({ length: 300 }, (_, i) => message(i + 1));
// Two pages of messages, picked bottom to top, come out complete and in order
const long = await capture(many, "260", "10");
assert.deepEqual(ids(long.job), many.slice(9, 260).map(m => Number(m.id)));
assert.equal(long.calls.filter(c => c.includes("messages?")).length, 3);

const file = { id: "1", filename: "a.png", size: 1, content_type: "image/png", url: "https://cdn.discordapp.com/a.png?ex=1", proxy_url: "https://media.discordapp.net/a.png?ex=1" };
const rich = [
    message(1, { content: "hi <@3> <@&7> <#8> <script>", mentions: [{ id: "3", username: "bob" }], attachments: [file] }),
    message(2, { type: 19, referenced_message: message(1) }),
    message(3, { type: 3, content: "", call: { participants: ["2"], ended_timestamp: "2026-12-15T13:30:00Z" } }),
    message(4, { content: "", message_snapshots: [{ message: { content: "passed on", attachments: [], embeds: [] } }] }),
    message(5, { embeds: [{ title: "T", color: 255, image: { url: "https://evil.example/x.png" } }], reactions: [{ count: 4, me: true, emoji: { id: null, name: "👍" } }] }),
    message(6, { poll: { question: { text: "Q?" }, answers: [{ answer_id: 1, poll_media: { text: "Yes" } }], results: { answer_counts: [{ id: 1, count: 2 }] } } })
];
const { job, notes } = await capture(rich, "1", "6", { format: "html" });
for (const part of ["@bob", "@mods", "#general", "&#60;script&#62;", "Ann &#60;3", 'href="#m-1"', "You missed a call from", "1 hour", "passed on", "#0000ff", "👍 4", "2 votes · 100%"]) assert.ok(job.includes(part), part);
const [format, , , ...rest] = job.split("\n");
assert.equal(format, "html");
// The avatar and the attachment once each, and nothing from outside Discord
assert.deepEqual(rest.slice(0, rest.indexOf("")).map(l => l.split("\t")[0]), ["https://cdn.discordapp.com/avatars/2/abc.webp?size=64", file.proxy_url]);
assert.match(notes.at(-1).body, /Saved to \/pictures\/x$/);

// Images load everything online, so there's nothing to download
assert.ok((await capture(rich, "1", "6")).job.split("\n")[3] === "");
assert.match((await capture(Array.from({ length: 1200 }, (_, i) => message(i + 1)), "1", "1200")).notes.at(-1).body, /more than 1000/);
// Without native code it says what to do before anything is picked or fetched
const refused = await capture(rich, "1", "6", {}, { allowed: false });
assert.match(refused.notes[0].body, /Restart Discord/);
assert.equal(refused.calls.length, 0);
assert.match((await capture(rich, "1", "6", {}, { refuse: true })).notes.at(-1).body, /using the account ann,/);
console.log("plugin ok");
