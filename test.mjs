// Run: node test.mjs
import assert from "node:assert/strict";
import { isDiscordUrl } from "./scrollTheConvo.desktop/hosts.ts";
import { markdown } from "./scrollTheConvo.desktop/markdown.ts";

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
