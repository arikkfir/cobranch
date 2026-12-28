// Tests of what people and agents say to each other (lib/ui/conversation.js): the markup of each builder in each of its
// states, with the names and roles that assistive technology hears, and what its keys and presses do. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { asMention, messageBody, statusReply } from "../public/assets/lib/ui/conversation.js";

const glyph = (name) => icon(name).outerHTML;
const named = () => h("a", { class: "principal", href: "/@builder" }, "Builder");

for (const { name, drawn, markup } of [
  { name: "a Mention of a person", drawn: asMention(named(), false), markup: `<a class="mention principal" href="/@builder">Builder</a>` },
  { name: "a Mention of an agent", drawn: asMention(named(), true), markup: `<a class="mention mention-agent principal" href="/@builder">Builder</a>` },
  { name: "a Message body of Markdown's elements", drawn: messageBody([h("p", {}, "One."), h("p", {}, "Two.")]), markup: `<div class="message-body"><p>One.</p><p>Two.</p></div>` },
  { name: "a Message body of plain words", drawn: messageBody("One.\nTwo.", { plain: true }), markup: `<p class="message-body message-body-plain">One.\nTwo.</p>` },
  { name: "a small Message body that its page lays out", drawn: messageBody("One.", { small: true, class: "fact-row-clamp", title: "One." }),
    markup: `<div class="message-body message-body-small fact-row-clamp" title="One.">One.</div>` },
  { name: "a Status reply where nobody was asked", drawn: statusReply("unasked", "Nobody will answer this."),
    markup: `<div class="status-reply">${glyph("info")}<p class="status-reply-words">Nobody will answer this.</p></div>` },
  { name: "a Status reply on a task that failed, and when", drawn: statusReply("failed", ["Task ", h("a", { href: "/7" }, "#7"), " failed."], h("time", {}, "2 minutes ago")),
    markup: `<div class="status-reply status-reply-failed">${glyph("circle-alert")}<p class="status-reply-words">Task <a href="/7">#7</a> failed. <time>2 minutes ago</time></p></div>` },
  { name: "a Status reply on a task that was cancelled", drawn: statusReply("cancelled", "It was cancelled."),
    markup: `<div class="status-reply">${glyph("circle-slash")}<p class="status-reply-words">It was cancelled.</p></div>` },
  { name: "a Status reply on a task that ended without an answer", drawn: statusReply("succeeded", "It ended."),
    markup: `<div class="status-reply">${glyph("info")}<p class="status-reply-words">It ended.</p></div>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}
