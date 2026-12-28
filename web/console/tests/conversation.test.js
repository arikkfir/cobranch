// Tests of what people and agents say to each other (lib/ui/conversation.js): the markup of each builder in each of its
// states, with the names and roles that assistive technology hears, and what its keys and presses do. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { ghostButton, primaryButton, secondaryButton } from "../public/assets/lib/ui/actions.js";
import { answering, artifactCard, asMention, markLinked, message, messageAsked, messageBody, messageDeleted, messageForm, statusReply, thread, threadAnchor, threadEnd, threadFold, threadFoot, threadLines,
  threadMessages } from "../public/assets/lib/ui/conversation.js";
import { statusWord } from "../public/assets/lib/ui/status.js";

const glyph = (name) => icon(name).outerHTML;
const named = () => h("a", { class: "principal", href: "/@builder" }, "Builder");
const noa = () => ({ avatar: h("i", {}, "NL"), name: "Noa Levi", label: "Noa Levi", when: h("time", {}, "yesterday") });
const linkedMessage = () => {
  const el = message(noa(), "Hi.");
  markLinked(el, true);
  return el;
};
const header = (rest = "") => `<div class="message-header"><span class="message-author">Noa Levi</span>${rest}</div>`;
const lines = () => threadLines("worker.go:142", { href: "/worker.go#L142", title: "graph/worker.go:142 at 9f3c2e1" });
const linesMarkup = `<a class="thread-lines" href="/worker.go#L142" title="graph/worker.go:142 at 9f3c2e1">${glyph("file")}<code>worker.go:142</code></a>`;
const foldButton = (word, open) => `<button class="button button-ghost button-xs" type="button" aria-expanded="${open}">${word}</button>`;

for (const { name, drawn, markup } of [
  { name: "a Mention of a person", drawn: asMention(named(), false), markup: `<a class="mention principal" href="/@builder">Builder</a>` },
  { name: "a Mention of an agent", drawn: asMention(named(), true), markup: `<a class="mention mention-agent principal" href="/@builder">Builder</a>` },
  { name: "a Message body of Markdown's elements", drawn: messageBody([h("p", {}, "One."), h("p", {}, "Two.")]), markup: `<div class="message-body"><p>One.</p><p>Two.</p></div>` },
  { name: "a Message body of plain words", drawn: messageBody("One.\nTwo.", { plain: true }), markup: `<p class="message-body message-body-plain">One.\nTwo.</p>` },
  { name: "a small Message body that its page lays out", drawn: messageBody("One.", { small: true, class: "fact-row-clamp", title: "One." }),
    markup: `<div class="message-body message-body-small fact-row-clamp" title="One.">One.</div>` },
  { name: "a Message of a person", drawn: message(noa(), messageBody("Hi.", { plain: true })),
    markup: `<article class="message" aria-label="Noa Levi"><i>NL</i><div class="message-words">${header("<time>yesterday</time>")}<p class="message-body message-body-plain">Hi.</p></div></article>` },
  { name: "a Message of an agent, whose mark leads to its task", drawn: message({ ...noa(), agent: { href: "/tasks/7", title: "Task #7" } }, "Hi."),
    markup: `<article class="message" aria-label="Noa Levi"><i>NL</i><div class="message-words">${header(`<a class="message-agent" href="/tasks/7" title="Task #7">${glyph("sparkles")}Agent</a><time>yesterday</time>`)}Hi.</div></article>` },
  { name: "a Message of an agent that worked no task", drawn: message({ ...noa(), agent: {} }, "Hi."),
    markup: `<article class="message" aria-label="Noa Levi"><i>NL</i><div class="message-words">${header(`<span class="message-agent">${glyph("sparkles")}Agent</span><time>yesterday</time>`)}Hi.</div></article>` },
  { name: "a Message that was edited, with what the viewer may do with it", drawn: message({ ...noa(), edited: "Edited 12 December", actions: [ghostButton("Copy"), ghostButton("Edit")] }, "Hi."),
    markup: `<article class="message" aria-label="Noa Levi"><i>NL</i><div class="message-words">${header(`<time>yesterday</time><span title="Edited 12 December">edited</span>` +
      `<span class="message-actions">${ghostButton("Copy").outerHTML}${ghostButton("Edit").outerHTML}</span>`)}Hi.</div></article>` },
  { name: "a Message that a link names", drawn: linkedMessage(), markup: `<article class="message message-linked" aria-label="Noa Levi"><i>NL</i><div class="message-words">${header("<time>yesterday</time>")}Hi.</div></article>` },
  { name: "a Message on a line of a change, with nothing under it", drawn: message({ ...noa(), onLine: true, id: "message-1" }, "Hi.", null),
    markup: `<article class="message message-on-line" aria-label="Noa Levi" id="message-1"><i>NL</i><div class="message-words">${header("<time>yesterday</time>")}Hi.</div></article>` },
  { name: "a deleted Message's words", drawn: messageDeleted("Deleted by Noa Levi."), markup: `<p class="message-deleted">Deleted by Noa Levi.</p>` },
  { name: "a Message being edited", drawn: messageForm(h("textarea"), [ghostButton("Cancel"), primaryButton("Save")], () => {}),
    markup: `<form class="message-form"><textarea></textarea><div class="message-form-actions">${ghostButton("Cancel").outerHTML}${primaryButton("Save").outerHTML}</div></form>` },
  { name: "whom a Message asked", drawn: messageAsked(named(), h("a", { href: "/7" }, "#7"), statusWord("info", "Working")),
    markup: `<p class="message-asked">${glyph("sparkles")}<span>Asked <a class="principal" href="/@builder">Builder</a></span><a href="/7">#7</a><span class="badge-quiet tone-info">Working</span></p>` },
  { name: "an Artifact card, for whom may open it", drawn: artifactCard("Two secrets share a limit", "Markdown · only you", "/artifacts/1"),
    markup: `<div class="artifact-card">${glyph("file")}<div class="artifact-card-words"><span class="artifact-card-title" title="Two secrets share a limit">Two secrets share a limit</span>` +
      `<span class="artifact-card-note">Markdown · only you</span></div>${secondaryButton("Open", { size: "xs", href: "/artifacts/1", "data-nav": "", "aria-label": "Open Two secrets share a limit" }).outerHTML}</div>` },
  { name: "an Artifact card, for whom may not", drawn: artifactCard("Notes", "Document"),
    markup: `<div class="artifact-card">${glyph("file")}<div class="artifact-card-words"><span class="artifact-card-title" title="Notes">Notes</span><span class="artifact-card-note">Document</span></div></div>` },
  { name: "Answering, whose dots say nothing", drawn: answering(h("i", {}, "B"), "Builder is answering you"),
    markup: `<div class="answering"><span class="answering-face"><i>B</i></span><span class="answering-dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="answering-words">Builder is answering you</span></div>` },
  { name: "a Status reply where nobody was asked", drawn: statusReply("unasked", "Nobody will answer this."),
    markup: `<div class="status-reply">${glyph("info")}<p class="status-reply-words">Nobody will answer this.</p></div>` },
  { name: "a Status reply on a task that failed, and when", drawn: statusReply("failed", ["Task ", h("a", { href: "/7" }, "#7"), " failed."], h("time", {}, "2 minutes ago")),
    markup: `<div class="status-reply status-reply-failed">${glyph("circle-alert")}<p class="status-reply-words">Task <a href="/7">#7</a> failed. <time>2 minutes ago</time></p></div>` },
  { name: "a Status reply on a task that was cancelled", drawn: statusReply("cancelled", "It was cancelled."),
    markup: `<div class="status-reply">${glyph("circle-slash")}<p class="status-reply-words">It was cancelled.</p></div>` },
  { name: "a Status reply on a task that ended without an answer", drawn: statusReply("succeeded", "It ended."),
    markup: `<div class="status-reply">${glyph("info")}<p class="status-reply-words">It ended.</p></div>` },
  { name: "a Thread, whose end reads out what comes there", drawn: thread({ label: "Thread", id: "thread-1" }, threadMessages(), threadEnd(), threadFoot(ghostButton("Reply"), null)),
    markup: `<article class="thread" aria-label="Thread" id="thread-1"><div class="thread-messages"></div><div class="thread-end" role="status"></div><div class="thread-foot">${ghostButton("Reply").outerHTML}</div></article>` },
  { name: "a Thread on a line of a change", drawn: thread({ label: "Thread on worker.go:142", onLine: true }, threadMessages()),
    markup: `<article class="thread thread-on-line" aria-label="Thread on worker.go:142"><div class="thread-messages"></div></article>` },
  { name: "the lines a Thread is on, from a review", drawn: threadAnchor({ lines: lines(), inReview: true }),
    markup: `<div class="thread-anchor">${linesMarkup}<span title="A comment of a review, which opened this thread.">From a review</span></div>` },
  { name: "the lines a Thread is on, which changed since", drawn: threadAnchor({ lines: lines(), outdated: true, note: "The lines changed." }),
    markup: `<div class="thread-anchor">${linesMarkup}<span class="badge-quiet tone-warning">Outdated</span><p class="thread-note">The lines changed.</p></div>` },
  { name: "a resolved Thread, folded", drawn: threadFold({ resolved: true, words: "Resolved by Noa · 2 messages", lines: lines(), open: false, toggle() {} }),
    markup: `<div class="thread-fold thread-fold-resolved">${glyph("circle-check")}<div class="thread-fold-words"><span>Resolved by Noa · 2 messages</span>${linesMarkup}</div>${foldButton("Show", false)}</div>` },
  { name: "a Thread on lines that a diff doesn't show, open", drawn: threadFold({ resolved: false, words: "Outdated · 1 message", open: true, toggle() {} }),
    markup: `<div class="thread-fold">${glyph("clock")}<div class="thread-fold-words"><span>Outdated · 1 message</span></div>${foldButton("Hide", true)}</div>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

test("a Message loses its mark once no link names it", () => {
  const el = linkedMessage();
  markLinked(el, false);
  assert.equal(el.className, "message");
});

test("Show opens a folded Thread", () => {
  let toggleCount = 0;
  threadFold({ resolved: true, words: "Resolved", open: false, toggle: () => { toggleCount++; } }).querySelector("button").click();
  assert.equal(toggleCount, 1);
});
