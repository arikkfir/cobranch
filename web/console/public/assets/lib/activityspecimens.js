// The family Activity on /help/components (pages/help.js): each builder of lib/ui/activity.js, and what lib/ui/conversation.js
// draws in an activity alone, in the states that the page "Activity and agent chats" of the design's Figma file draws, under
// its names and with its words, so that the two are held side by side.

import { h } from "./dom.js";
import { principal } from "./principal.js";
import { sendKeyGlyphs } from "./shortcuts.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, secondaryButton } from "./ui/actions.js";
import { activityChips, activityColumn, activityEmpty, activityEntries, activityEntry, activityFold, activityHeading, activityLine, activityList, activityNews, activityPill, filterButton, filterMenu, filterRow, showChips, showCount,
  showFiltered } from "./ui/activity.js";
import { askedState, asMention, cardComposer, composerCardNote, composerReaders, composerSend, composerText, message, messageAsks, messageBody, messageDeleted, messageQuote, messageReply, showAsked, showAskedState, thread, threadEnd,
  threadFoot, threadMessages, threadReplies, threadReply } from "./ui/conversation.js";
import { agentAvatar, personAvatar } from "./ui/people.js";
import { key } from "./ui/status.js";

const noa = { id: "noa", kind: "user", displayName: "Noa Levi" }, dan = { id: "dan", kind: "user", displayName: "Dan Cohen" }, builder = { id: "builder", kind: "agent", displayName: "Builder" }, reviewer = { id: "reviewer", kind: "agent", displayName: "Reviewer" };
const faceOf = (p, size) => (p.kind === "agent" ? agentAvatar : personAvatar)(p.displayName, { size });
// column is as wide as Figma draws a part of an activity, on the page's own ground.
const column = (...parts) => h("div", { class: "specimens-activity" }, parts);

// said is what p says in an activity, content, when they did; replyTo names whom its Reply answers, on a reply.
const said = (p, when, content, { size = 28, replyTo = null, ...more } = {}) => message({ avatar: faceOf(p, size), name: p.displayName, label: p.displayName, when: h("time", {}, when), agent: p.kind === "agent" ? {} : null, nested: true,
  actions: replyTo ? [messageReply({ "aria-label": "Reply to " + replyTo })] : [], ...more }, ...[content].flat().map((words) => (typeof words === "string" ? messageBody(words, { plain: true }) : words)));
// answered is a reply, said, over what stands under it: replies, and the composer that answers it.
function answered(said, { quote = null, replies = [], reply = null } = {}) {
  const el = threadReply(), under = threadReplies();
  under.append(...replies);
  el.append(...[quote, said, replies.length ? under : null, reply].filter(Boolean));
  return el;
}
// talk is an Activity thread: its first message, what leaves out the earlier replies, if any, and those that show.
function talk(first, { earlier = null, replies = [], reply = null, foot = ghostButton("Reply", { size: "xs" }) } = {}) {
  const list = threadMessages(), under = threadReplies();
  under.append(...replies);
  list.append(...[first, earlier, replies.length ? under : null].filter(Boolean));
  return thread({ label: "Thread", nested: true }, list, threadEnd(), reply, foot ? threadFoot(foot) : null);
}
const needs = () => said(noa, "4 hours ago", "The worker needs the annotation API to recompute the status.");
const waits = (more) => answered(said(dan, "3 hours ago", "Then we wait for it. Nothing else holds this.", { size: 24, ...more }));
const done = (more) => answered(said(builder, "2 minutes ago", "Done. The answer is in the review.", { size: 24, ...more }));
// asked is a message that asks Builder, whose task stands as word says, in tone.
function asked(tone, word) {
  const state = askedState({ href: "#" });
  showAskedState(state, tone, word);
  return said(dan, "5 minutes ago", [messageBody([asMention(principal(builder), true), " help me with the review comments on the branch."], { plain: true }), messageAsks(principal(builder), state)]);
}
// deep are the replies that move in four times, and the one after them, which quotes what it answers.
const deep = () => answered(said(dan, "3 hours ago", "Can it ship without the recompute?", { size: 24 }), { replies: [answered(said(noa, "3 hours ago", "Only if the page may show an old status for a minute.", { size: 24 }), {
  replies: [answered(said(builder, "2 hours ago", "It may. The page reads the status again each minute.", { size: 24 }), { replies: [answered(said(dan, "1 hour ago", "Then ship it.", { size: 24 })),
    answered(said(noa, "just now", "Agreed. I’ll watch the first hour.", { size: 24, isNew: true }), { quote: messageQuote("Dan Cohen", "Then ship it.", { href: "#" }) })] })] })] });

// writing is an Activity composer that holds words, which asks the agent called asks, if any.
function writing(words, { placeholder = "Write a message, or @mention someone", asks = null, held = null } = {}) {
  const text = composerText("Message", placeholder, { "data-held": held });
  const form = cardComposer(text, { marks: [composerReaders("KF-42", "everyone who reads it", "everyone"), iconButton("at-sign", "Mention someone")], end: [key(sendKeyGlyphs()), composerSend("Send", 32, "")], onsubmit: (e) => e.preventDefault() });
  if (words) text.value = words;
  if (asks) showAsked(form, asks, () => {});
  if (words) requestAnimationFrame(() => text.dispatchEvent(new Event("input")));
  return form;
}

const when = (words) => h("time", {}, words);
const lines = () => [activityLine({ glyph: "git-commit-horizontal", words: [principal(builder), " pushed 2 commits, up to ", h("code", {}, "a41c0de")], when: when("9 minutes ago") }),
  activityLine({ glyph: "rocket", tone: "success", words: [h("b", {}, "Delivery 215"), " brought ", h("code", {}, "a41c0de"), " to production"], when: when("2 minutes ago") }),
  activityLine({ glyph: "circle-x", tone: "danger", words: [h("code", {}, "ci/test"), " failed after 2 min 14 s"], when: when("14 minutes ago") }),
  activityLine({ glyph: "bot", tone: "ai", words: [principal(builder), " started on it, asked by ", principal(dan)], when: when("20 minutes ago") }),
  activityLine({ glyph: "pencil", words: [principal(dan), " set the priority to ", h("b", {}, "Urgent"), " and the size to ", h("b", {}, "L")], when: when("2 Nov") })];

// menuOf is the menu of a filter that shows types, all but those locked, and what authors wrote.
const typeCounts = { Messages: 4, "Review comments": 3, "Review results": 2, Actions: 5, Changes: 4 };
const menuOf = (types, authors, { locked = [], note = null, held = null } = {}) => filterMenu(Object.entries(typeCounts).map(([words, count]) => filterRow(words, { count, isChecked: types.includes(words), isLocked: locked.includes(words) })),
  [filterRow("Anyone", { isChecked: !authors.length, isLocked: !authors.length }), ...[[noa, 3], [dan, 2], [reviewer, 3], [builder, 1]].map(([p, count]) => filterRow(p.displayName, { face: faceOf(p, 20), count, isChecked: authors.includes(p) }))]
    .map((row, i) => { if (held && i === 1) row.setAttribute("data-held", held); return row; }), { clear: authors.length || types.length < 5 ? () => {} : null, note });

// activityOf is a whole Activity of entries, whose heading says count, and whose filter asks for asks, in words.
function activityOf(entries, count, { asks = [], news = null } = {}) {
  const filter = filterButton(), heading = activityHeading(filter), chips = activityChips(), list = activityEntries(), pill = activityNews();
  showCount(heading, count);
  showFiltered(filter, asks.length);
  showChips(chips, asks.map((words) => ({ words, remove() {} })), () => {});
  if (news) pill.append(news);
  list.append(...entries.map((entry) => activityEntry(entry)));
  return column(activityColumn(heading, chips, writing(""), activityList(pill, list, entries.length ? null : activityEmpty("Nothing here passes this filter", "KF-42 has no changes."), entries.length ? ghostButton("Older activity", { size: "s" }) : null)));
}

// activitySpecimens are the family's sections on the page.
export const activitySpecimens = () => [
  section("Activity", "What happened to an issue and what was said about it, newest first, at the right of its page. Actions of a kind in a row fold into one line, and what comes while its reader reads waits behind New activity.",
    [["Activity line", "activityLine() activityFold()"], ["Activity filter", "filterButton() filterMenu() filterRow() activityChips() showChips() showFiltered()"], ["New activity", "activityNews() activityPill()"],
      ["Activity column", "activityColumn() activityHeading() showCount() activityList() activityEntries() activityEntry() activityEmpty()"]],
    () => [states(["Activity line", column(lines())], ["Folded", column(activityFold("5 more actions by Builder and 3 others", false, () => {}))], ["Opened", column(activityFold("5 more actions by Builder and 3 others", true, () => {}))]),
    states(["Everything", menuOf(Object.keys(typeCounts), [])], ["One type", menuOf(["Review comments"], [], { held: "hover" })],
      ["One author", menuOf(["Messages", "Review comments", "Review results"], [reviewer], { locked: ["Actions", "Changes"], note: "Actions and changes hide, because nobody writes them." })]),
    states(["Activity", activityOf([lines()[2], talk(needs(), { replies: [done()] }), lines()[4]], "18")], ["New activity", activityOf([talk(needs())], "18", { news: activityPill("2 new, from Noa and Builder", () => {}) })],
      ["Filtered", activityOf([talk(needs())], "3 of 18", { asks: ["Written by Noa Levi", "Messages"] })], ["Nothing passes", activityOf([], "0 of 18", { asks: ["Changes"] })])]),
  section("Activity threads", "A message and its replies, each under what it answers. After four levels a reply moves in no more, and quotes what it answers. Reply shows while the pointer or the focus is on a message, and always on a phone.",
    [["Activity message", "message() messageReply() messageAsks() askedState() showAskedState() messageQuote()"], ["Activity thread", "thread() threadReplies() threadReply()"],
      ["Activity composer", "cardComposer() composerReaders() showAsked() composerCardNote()"]],
    () => [states(["One message", column(talk(needs()))], ["With replies", column(talk(needs(), { replies: [waits(), done()] }))], ["Pointed at", column(talk(needs(), { replies: [waits({ replyTo: "Dan Cohen", "data-held": "hover" }), done()] }))],
      ["Long", column(talk(needs(), { earlier: ghostButton("Show 9 earlier replies", { size: "xs" }), replies: [waits(), done()] }))], ["Four levels", column(talk(needs(), { replies: [deep()] }))],
      ["Being answered", column(talk(needs(), { replies: [done()], reply: writing("Then I wait for it.", { held: "focus" }), foot: null }))],
      ["Asked an agent", column(talk(asked("ai", "Working")))], ["Answered", column(talk(asked("success", "Answered")))], ["Deleted", column(talk(said(noa, "4 hours ago", messageDeleted("Deleted by Noa Levi, 12 December 2026 at 15:40.")), { replies: [done()] }))]),
    states(["At rest", column(writing(""))], ["Focus", column(writing("The push should not return until the branch status is recomputed.", { held: "focus" }))], ["Asks an agent", column(writing("@Builder help me with the review comments on the branch.", { asks: "Builder", held: "focus" }))],
      ["May only read", column(composerCardNote("You read this. Writing here takes the permission to post messages in cobranch."))], ["Visitor", column(composerCardNote("Members of Kfirs write here.", secondaryButton("Sign in", { size: "xs" })))])]),
];
