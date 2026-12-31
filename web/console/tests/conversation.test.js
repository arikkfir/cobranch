// Tests of what people and agents say to each other (lib/ui/conversation.js): the markup of each builder in each of its
// states, with the names and roles that assistive technology hears, and what its keys and presses do. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { aiButton, ghostButton, iconButton, primaryButton, secondaryButton } from "../public/assets/lib/ui/actions.js";
import { answering, artifactCard, askedState, asMention, askMenu, askMenuNote, askMenuRow, cardComposer, composer, composerAsk, composerCardNote, composerNote, composerReaders, composerSend, composerText, conversationColumns, conversationEmpty, conversationFrame, conversationHeading,
  conversationMessages, conversationThreads, fitText, markLinked, message, messageAsked, messageAsks, messageBody, messageDeleted, messageForm, messageQuote, messageReply, openThread, openThreadFoot, openThreadHeader, showAsked, showAskedState, showOnPhone, statusReply, thread, threadAnchor, threadCount,
  threadEnd, threadFold, threadFoot, threadLines, threadList, threadMessages, threadReplies, threadReply, threadRow, threadRows } from "../public/assets/lib/ui/conversation.js";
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
const textMarkup = `<textarea class="composer-text" rows="1" placeholder="Message Acme" aria-label="New thread"></textarea>`;
// asking is a Composer whose message asks the agents called names, one after the other.
const asking = (...names) => {
  const form = composer(composerText("New thread", "Message Acme"), { end: [composerSend("Send")] });
  names.forEach((name) => showAsked(form, name, () => {}));
  return form;
};
// answers is a Composer of an activity, which asks the agent called asks, if any, and taskAt a message's task there, once it
// stands so.
const answers = (asks = null) => {
  const form = cardComposer(composerText("New thread", "Message Acme"), { marks: [composerReaders("KF-42", "everyone who reads it", "everyone")], end: [composerSend("Send")] });
  if (asks) showAsked(form, asks, () => {});
  return form;
};
const taskAt = (tone, word) => { const el = askedState({ href: "/7" }); showAskedState(el, tone, word, "Task #7"); return el; };
const readersMarkup = `<span class="composer-readers">${glyph("users")}<code>KF-42</code><span>everyone<span class="composer-readers-more"> who reads it</span></span></span>`;
const answersMarkup = (asked = "") => `<form class="composer-card">${asked}<div class="composer-field">${textMarkup}</div><div class="composer-card-end">${readersMarkup}<span class="composer-card-sends">${composerSend("Send").outerHTML}</span></div></form>`;
const foldButton = (word, open) => `<button class="button button-ghost button-xs" type="button" aria-expanded="${open}">${word}</button>`;

for (const { name, drawn, markup } of [
  { name: "a Mention of a person", drawn: asMention(named(), false), markup: `<a class="mention principal" href="/@builder">Builder</a>` },
  { name: "a Mention of an agent", drawn: asMention(named(), true), markup: `<a class="mention mention-agent principal" href="/@builder">Builder</a>` },
  { name: "a Message body of Markdown's elements", drawn: messageBody([h("p", {}, "One."), h("p", {}, "Two.")]), markup: `<div class="message-body"><p>One.</p><p>Two.</p></div>` },
  { name: "a Message body of plain words", drawn: messageBody("One.\nTwo.", { plain: true }), markup: `<p class="message-body message-body-plain">One.\nTwo.</p>` },
  { name: "a small Message body that its page lays out", drawn: messageBody("One.", { small: true, class: "agent-event", title: "One." }),
    markup: `<div class="message-body message-body-small agent-event" title="One.">One.</div>` },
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
  { name: "whom a Message asked", drawn: messageAsked(named(), h("a", { href: "/7" }, "#7"), statusWord("ai", "loader-circle", "Working")),
    markup: `<p class="message-asked"><span class="message-asked-agent">${glyph("sparkles")}Asked <a class="principal" href="/@builder">Builder</a></span><a href="/7">#7</a>${statusWord("ai", "loader-circle", "Working").outerHTML}</p>` },
  { name: "an Artifact card, for whom may open it", drawn: artifactCard("Two secrets share a limit", "Markdown · only you", "/artifacts/1"),
    markup: `<div class="artifact-card">${glyph("file")}<div class="artifact-card-words"><span class="artifact-card-title" title="Two secrets share a limit">Two secrets share a limit</span>` +
      `<span class="artifact-card-note">Markdown · only you</span></div>${secondaryButton("Open", { size: "xs", href: "/artifacts/1", "data-nav": "", "aria-label": "Open Two secrets share a limit" }).outerHTML}</div>` },
  { name: "an Artifact card, for whom may not", drawn: artifactCard("Notes", "Document"),
    markup: `<div class="artifact-card">${glyph("file")}<div class="artifact-card-words"><span class="artifact-card-title" title="Notes">Notes</span><span class="artifact-card-note">Document</span></div></div>` },
  { name: "Answering, whose dots say nothing", drawn: answering(h("i", {}, "B"), "Builder is answering you"),
    markup: `<div class="answering"><span class="answering-face"><i>B</i></span><span class="answering-dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="answering-words">Builder is answering you</span></div>` },
  { name: "Answering, whose task a link opens", drawn: answering(h("i", {}, "B"), "Builder is answering you", { href: "/tasks/7", title: "Task #7" }),
    markup: `<div class="answering"><span class="answering-face"><i>B</i></span><span class="answering-dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="answering-words">Builder is answering you</span>` +
      `<a class="answering-task" href="/tasks/7" title="Task #7">Watch it work</a></div>` },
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
    markup: `<div class="thread-anchor">${linesMarkup}${statusWord("warning", "history", "Outdated", { size: "s" }).outerHTML}<p class="thread-note">The lines changed.</p></div>` },
  { name: "a resolved Thread, folded", drawn: threadFold({ resolved: true, words: "Resolved by Noa · 2 messages", anchor: threadAnchor({ lines: lines() }), open: false, toggle() {} }),
    markup: `<div class="thread-fold thread-fold-resolved">${glyph("circle-check")}<div class="thread-fold-words"><span>Resolved by Noa · 2 messages</span><div class="thread-anchor">${linesMarkup}</div></div>${foldButton("Show", false)}</div>` },
  { name: "a Thread on lines that a diff doesn't show, open", drawn: threadFold({ resolved: false, words: "Outdated · 1 message", open: true, toggle() {} }),
    markup: `<div class="thread-fold">${glyph("clock")}<div class="thread-fold-words"><span>Outdated · 1 message</span></div>${foldButton("Hide", true)}</div>` },
  { name: "a Composer that asks an agent", drawn: composer(composerText("New thread", "Message Acme"), { end: [composerAsk()] }),
    markup: `<form class="composer"><div class="composer-field">${textMarkup}</div><div class="composer-end">` +
      `${aiButton("Ask", { size: "m", glyph: "sparkles", "aria-haspopup": "menu", title: "Ask one of the organization's agents" }).outerHTML}</div></form>` },
  { name: "a Composer that can't be written in", drawn: composer(composerText("New thread", "Read-only", { disabled: true }), { "aria-disabled": "true" }),
    markup: `<form class="composer" aria-disabled="true"><div class="composer-field"><textarea class="composer-text" rows="1" placeholder="Read-only" aria-label="New thread" disabled></textarea></div></form>` },
  { name: "what sends a Composer's message, and says how", drawn: composerSend("Send"),
    markup: `<button class="icon-button icon-button-inverse icon-button-32 composer-send" type="submit" aria-label="Send" title="Send (Enter), in Markdown; Shift+Enter starts a new line">${glyph("arrow-up")}</button>` },
  { name: "the last agent a Composer's message asks, alone", drawn: asking("Reviewer", "Builder"),
    markup: `<form class="composer"><div class="composer-asked"><span class="composer-asked-agent">${glyph("sparkles")}<span>Builder</span>${iconButton("x", "Ask nobody", { size: 24 }).outerHTML}</span></div>` +
      `<div class="composer-field">${textMarkup}</div><div class="composer-end">${composerSend("Send").outerHTML}</div></form>` },
  { name: "a Composer whose message asks nobody again", drawn: asking("Builder", null),
    markup: `<form class="composer"><div class="composer-field">${textMarkup}</div><div class="composer-end">${composerSend("Send").outerHTML}</div></form>` },
  { name: "a note in a Composer's place", drawn: composerNote("Only members write here."), markup: `<p class="composer-note">${glyph("lock")}<span>Only members write here.</span></p>` },
  { name: "an activity's reply, which came while its reader read", drawn: message({ ...noa(), nested: true, isNew: true, actions: [messageReply({ "aria-label": "Reply to Noa Levi" })] }, "Hi."),
    markup: `<article class="message message-nested" aria-label="Noa Levi"><i>NL</i><div class="message-words">${header(`<time>yesterday</time><span class="message-new">New</span><span class="message-tools">` +
      `<button class="message-reply" type="button" aria-label="Reply to Noa Levi">Reply</button></span>`)}Hi.</div></article>` },
  { name: "what a deep reply quotes", drawn: messageQuote("Noa Levi", "Ship it.", { href: "#message-m1" }), markup: `<a class="message-quote" href="#message-m1"><span aria-hidden="true">↳ </span>Noa Levi: Ship it.</a>` },
  { name: "whom a Message of an activity asks, until its task is read", drawn: messageAsks(named(), askedState({ href: "/7" })),
    markup: `<p class="message-asks">${glyph("sparkles")}Asked<a class="principal" href="/@builder">Builder</a><a class="message-asks-state" href="/7" hidden></a></p>` },
  { name: "how that task stands", drawn: taskAt("ai", "Working"), markup: `<a class="message-asks-state tone-ai" href="/7" title="Task #7">Working</a>` },
  { name: "a thread of an activity, and where its replies go", drawn: thread({ label: "Thread", nested: true }, threadReplies(), threadReply()),
    markup: `<article class="thread thread-nested" aria-label="Thread"><div class="thread-replies"></div><div class="thread-reply"></div></article>` },
  { name: "a Composer of an activity, which says who reads what it sends", drawn: answers(), markup: answersMarkup() },
  { name: "a Composer of an activity that asks an agent", drawn: answers("Builder"),
    markup: answersMarkup(`<div class="composer-asked composer-asked-card"><span class="composer-asked-agent">${glyph("sparkles")}<span>Asks Builder</span>${iconButton("x", "Ask nobody", { size: 24 }).outerHTML}</span><span>It answers here, in your name.</span></div>`) },
  { name: "a note in its place", drawn: composerCardNote("You read this."), markup: `<div class="composer-card-note">${glyph("lock")}<p>You read this.</p></div>` },
  { name: "a visitor's, with the way in", drawn: composerCardNote("Members write here.", "Sign in"), markup: `<div class="composer-card-note composer-card-note-in">${glyph("message-square")}<p>Members write here.</p>Sign in</div>` },
  { name: "an Ask menu", drawn: askMenu("Ask an agent", "Builder"), markup: `<div class="ask-menu" role="menu" aria-label="Ask an agent" tabindex="-1">Builder</div>` },
  { name: "an Ask menu that is a list, for a text that keeps the focus", drawn: askMenu("Mention", [], { role: "listbox", id: "l1" }), markup: `<div class="ask-menu" role="listbox" aria-label="Mention" tabindex="-1" id="l1"></div>` },
  { name: "an item of an Ask menu", drawn: askMenuRow(h("i", {}, "B"), "Builder", "Writes changes"),
    markup: `<button class="ask-menu-row" type="button" role="menuitem"><i>B</i><span class="ask-menu-words"><strong>Builder</strong><span>Writes changes</span></span></button>` },
  { name: "an item of an Ask menu for an agent without a description", drawn: askMenuRow(h("i", {}, "B"), "Builder", ""),
    markup: `<button class="ask-menu-row" type="button" role="menuitem"><i>B</i><span class="ask-menu-words"><strong>Builder</strong></span></button>` },
  { name: "an option of an Ask menu, for a text that keeps the focus", drawn: askMenuRow(h("i", {}, "NL"), "Noa Levi", "@noa", { role: "option", id: "o1", "aria-selected": "true" }),
    markup: `<div class="ask-menu-row" role="option" id="o1" aria-selected="true"><i>NL</i><span class="ask-menu-words"><strong>Noa Levi</strong><span>@noa</span></span></div>` },
  { name: "an Ask menu's note", drawn: askMenuNote("No agents yet."), markup: `<p class="ask-menu-note">No agents yet.</p>` },
  { name: "a Conversation", drawn: conversationFrame([h("p", {}, "Reconnecting…"), null], conversationMessages(conversationThreads()), composerNote("Members write here.")),
    markup: `<div class="conversation"><div class="conversation-notices"><p>Reconnecting…</p></div><div class="conversation-messages"><div class="conversation-threads"></div></div>` +
      `<div class="conversation-foot">${composerNote("Members write here.").outerHTML}</div></div>` },
  { name: "a Conversation without threads, where nobody writes", drawn: conversationFrame([], conversationMessages(conversationEmpty("Nothing yet.")), null),
    markup: `<div class="conversation"><div class="conversation-notices"></div><div class="conversation-messages"><div class="conversation-empty">Nothing yet.</div></div></div>` },
  { name: "a Thread row, of the thread that shows", drawn: threadRow({ title: "Two secrets", words: "They share a limit.", people: "You and Builder", when: h("time", {}, "yesterday"), isCurrent: true, href: "#thread-t1" }),
    markup: `<a class="thread-row" aria-current="true" href="#thread-t1"><span class="thread-row-title">Two secrets</span><span class="thread-row-words">They share a limit.</span>` +
      `<span class="thread-row-foot"><span class="thread-row-people">You and Builder</span><time>yesterday</time></span></a>` },
  { name: "a Thread row of a resolved thread, whose title says all of it", drawn: threadRow({ title: "Two secrets", isResolved: true, people: "You", when: h("time", {}, "yesterday"), href: "#thread-t1" }),
    markup: `<a class="thread-row" href="#thread-t1"><span class="thread-row-title">Two secrets</span>` +
      `<span class="thread-row-foot">${statusWord("success", "circle-check", "Resolved", { size: "s" }).outerHTML}<span class="thread-row-people">You</span><time>yesterday</time></span></a>` },
  { name: "a Thread list", drawn: threadList(threadCount(), ghostButton("New thread"), threadRows(), ghostButton("Older threads"), "The ask bar writes here too."),
    markup: `<nav class="thread-list" aria-label="Threads"><div class="thread-list-head"><p class="thread-list-count"></p>${ghostButton("New thread").outerHTML}</div><ul class="thread-list-rows"></ul>${ghostButton("Older threads").outerHTML}<p class="thread-list-note">The ask bar writes here too.</p></nav>` },
  { name: "an Open thread, resolved", drawn: openThread(openThreadHeader({ back: ghostButton("Threads"), title: "Two secrets", people: "You and Builder", resolved: "Resolved by you", action: secondaryButton("Reopen") }), "Words.", openThreadFoot()),
    markup: `<section class="open-thread"><header class="open-thread-header">${ghostButton("Threads").outerHTML}<h2 class="open-thread-title" tabindex="-1">Two secrets</h2>` +
      `${statusWord("success", "circle-check", "Resolved", { size: "s", title: "Resolved by you" }).outerHTML}<span class="open-thread-people">You and Builder</span>${secondaryButton("Reopen").outerHTML}</header>` +
      `<div class="open-thread-body">Words.</div><div class="open-thread-foot"></div></section>` },
  { name: "an Open thread that is still to start, where nobody writes", drawn: openThread(openThreadHeader({ title: "New thread" }), "Nothing yet.", null),
    markup: `<section class="open-thread"><header class="open-thread-header"><h2 class="open-thread-title" tabindex="-1">New thread</h2></header><div class="open-thread-body">Nothing yet.</div></section>` },
  { name: "a Conversation page's heading and its columns", drawn: h("div", {}, conversationHeading("Places", "Line"), conversationColumns("Reconnecting…", "List", "Card")),
    markup: `<div><div class="conversation-heading">PlacesLine</div><div class="conversation-columns"><div class="conversation-columns-notices">Reconnecting…</div>ListCard</div></div>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

test("a Conversation page says which of its two parts a phone shows", () => {
  const columns = conversationColumns(null, "List", "Card");
  showOnPhone(columns, true);
  assert.equal(columns.className, "conversation-columns conversation-columns-thread");
  showOnPhone(columns, false);
  assert.equal(columns.className, "conversation-columns");
});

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

test("a Composer's keys", async (t) => {
  const cases = [
    { name: "Enter sends", key: { key: "Enter" }, want: ["kept from the text", "sent"] },
    { name: "Shift and Enter start a line", key: { key: "Enter", shiftKey: true }, want: [] },
    { name: "Enter that ends a composed word sends nothing", key: { key: "Enter", isComposing: true }, want: [] },
    { name: "Escape closes one that closes", key: { key: "Escape" }, want: ["closed"] },
    { name: "Escape leaves one that doesn't", key: { key: "Escape" }, stays: true, want: [] },
    { name: "another key is the text's", key: { key: "a" }, want: [] },
  ];
  for (const { name, key, stays, want } of cases) {
    await t.test(name, () => {
      const done = [], text = composerText("Reply", "Reply");
      const form = composer(text, { cancel: stays ? null : () => done.push("closed") });
      form.requestSubmit = () => done.push("sent");
      text.dispatchEvent({ type: "keydown", preventDefault: () => done.push("kept from the text"), ...key });
      assert.deepEqual(done, want);
    });
  }
});

test("a Composer's text grows with what is written", () => {
  const text = composerText("Reply", "Reply");
  text.scrollHeight = 56;
  text.dispatchEvent({ type: "input" });
  assert.equal(text.style.height, "56px");
  text.scrollHeight = 0;
  fitText(text);
  assert.equal(text.style.height, "auto", "one that isn't drawn has no height to take");
});

test("a Composer's text is as high as its words take beside the agent they ask", () => {
  const form = asking(), text = form.querySelector(".composer-text");
  for (const [name, height] of [["Builder", 76], [null, 54]]) {
    text.scrollHeight = height;
    showAsked(form, name, () => {});
    assert.equal(text.style.height, height + "px", String(name));
  }
});

test("the × beside the agent a message asks clears it", () => {
  const form = asking();
  let clearedCount = 0;
  showAsked(form, "Builder", () => { clearedCount++; });
  form.querySelector(".icon-button-24").click();
  assert.equal(clearedCount, 1);
});
