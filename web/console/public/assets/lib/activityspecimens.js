// The family Activity on /help/components (pages/help.js): each builder of lib/ui/activity.js, and what lib/ui/conversation.js
// draws in an activity alone, in the states that the page "Activity and agent chats" of the design's Figma file draws, under
// its names and with its words, so that the two are held side by side.

import { h } from "./dom.js";
import { principal } from "./principal.js";
import { sendKeyGlyphs } from "./shortcuts.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, link, secondaryButton } from "./ui/actions.js";
import { activityChips, activityColumn, activityComment, activityEmpty, activityEntries, activityEntry, activityFold, activityHeading, activityLine, activityList, activityNews, activityPill, activityReview, filterButton, filterMenu, filterRow,
  showChips, showCount, showFiltered } from "./ui/activity.js";
import { codeLines } from "./ui/code.js";
import { askedState, askMenuRow, asMention, cardComposer, composerCardNote, composerReaders, composerSend, composerText, message, messageAsks, messageBody, messageDeleted, messageQuote, messageReaders, messageReply, readerMenu, readerName, showAsked,
  showAskedState, showComposerReaders, showWarning, thread, threadEnd, threadFoot, threadMessages, threadPlace, threadPlaceGone, threadPlaceLines, threadReplies, threadReply, threadResolved } from "./ui/conversation.js";
import { textField } from "./ui/forms.js";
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
// talk is an Activity thread: place, over a review comment, the lines it is on, its first message, what leaves out the earlier replies, if any, and those that show.
function talk(first, { place = null, earlier = null, replies = [], reply = null, foot = ghostButton("Reply", { size: "xs" }) } = {}) {
  const list = threadMessages(), under = threadReplies();
  under.append(...replies);
  list.append(...[first, earlier, replies.length ? under : null].filter(Boolean));
  return thread({ label: "Thread", nested: true }, place, list, threadEnd(), reply, foot ? threadFoot(foot) : null);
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
function writing(words, { placeholder = "Write a message, or @mention someone", asks = null, held = null, only = null, warns = null } = {}) {
  const text = composerText("Message", placeholder, { "data-held": held });
  const readers = composerReaders("KF-42", "everyone who reads it", "everyone", { isButton: true });
  if (only) showComposerReaders(readers, null, only, only, { isOnly: true });
  const form = cardComposer(text, { marks: [readers, iconButton("at-sign", "Mention someone")], end: [key(sendKeyGlyphs()), composerSend("Send", 32, "")], onsubmit: (e) => e.preventDefault() });
  if (words) text.value = words;
  if (asks) showAsked(form, asks, () => {});
  if (warns) showWarning(form, ...warns);
  if (words) requestAnimationFrame(() => text.dispatchEvent(new Event("input")));
  return form;
}

// readsMenu is a Reader menu, of those named alone, if any.
let menuCount = 0;
const readsMenu = (named = null, found = []) => readerMenu("readers-" + ++menuCount, { everyone: { words: "Everyone who reads KF-42", note: "Now and later. KF-42 is private to Kfirs." }, isOnly: !!named, pick() {},
  chips: h("div", {}, (named ?? []).map((p) => readerName(faceOf(p, 20), p.displayName, () => {}))), field: textField({ placeholder: "Add someone who reads KF-42", "aria-label": "Add a reader" }),
  list: h("div", { hidden: !found.length }, found.map((p) => askMenuRow(faceOf(p, 24), p.displayName, "@" + p.displayName.split(" ")[0].toLowerCase()))) });

const when = (words) => h("time", {}, words);
const lines = () => [activityLine({ glyph: "git-commit-horizontal", words: [principal(builder), " pushed 2 commits, up to ", h("code", {}, "a41c0de")], when: when("9 minutes ago") }),
  activityLine({ glyph: "rocket", tone: "success", words: [h("b", {}, "Delivery 215"), " brought ", h("code", {}, "a41c0de"), " to production"], when: when("2 minutes ago") }),
  activityLine({ glyph: "circle-x", tone: "danger", words: [h("code", {}, "ci/test"), " failed after 2 min 14 s"], when: when("14 minutes ago") }),
  activityLine({ glyph: "bot", tone: "ai", words: [principal(builder), " started on it, asked by ", principal(dan)], when: when("20 minutes ago") }),
  activityLine({ glyph: "pencil", words: [principal(dan), " set the priority to ", h("b", {}, "Urgent"), " and the size to ", h("b", {}, "L")], when: when("2 Nov") })];

const commit = (sha) => h("code", {}, link(sha, "#"));
// remark is a comment that Reviewer left on three lines of a file, over beneath, and settled what Builder answered, if anything:
// one that nobody answered was opened from its row, and has Hide.
const remark = (beneath, settled) => talk(said(reviewer, "12 minutes ago", "A crash between acknowledging and writing the graph loses the push. Write the graph first."), { replies: settled ? [answered(said(builder, "2 minutes ago", settled, { size: 24 }))] : [],
  place: threadPlace({ name: "internal/pushworker/worker.go", attrs: { href: "#" }, note: ["Lines 141 to 143, reviewed at ", commit("9f3c2e1")], isOpen: true }, beneath), foot: [ghostButton("Reply", { size: "xs" }), ghostButton("Resolve", { size: "xs" }), settled ? null : ghostButton("Hide", { size: "xs" })] });
const remarkLines = () => threadPlaceLines(codeLines(["func (w *Worker) Finalize(ctx context.Context, p Push) error {", "\tif err := w.ack(ctx, p); err != nil {", '\t\treturn fmt.Errorf("acknowledge push: %w", err)', "\t}"], null, { firstNumber: 140, commented: [141, 143] }).el);
const resolvedRemark = () => threadResolved({ by: principal(reviewer), place: "queue.go:12", when: h("time", {}, "1 minute ago"), toggle() {} });
// result is how p's review of a commit, on, ended, as verdict says, over content.
const result = (p, when, on, [tone, glyph, word], content = {}) => activityReview({ avatar: faceOf(p, 28), name: p.displayName, label: p.displayName, agent: p.kind === "agent", when: h("time", {}, when), on: commit(on), verdict: { tone, glyph, word } }, content);

// menuOf is the menu of a filter that shows types, all but those locked, of the review comments the open ones alone if isOpenOnly,
// and what authors wrote.
const typeCounts = { Messages: 4, "Review comments": 3, "Review results": 2, Actions: 5, Changes: 4 };
const menuOf = (types, authors, { locked = [], isOpenOnly = false, note = null, held = null } = {}) => filterMenu(Object.entries(typeCounts).map(([words, count]) => filterRow(words, { count, isChecked: types.includes(words), isLocked: locked.includes(words) })).toSpliced(2, 0, filterRow("Only open ones", { count: 2, isChecked: isOpenOnly, isUnder: true })),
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
    states(["Everything", menuOf(Object.keys(typeCounts), [])], ["One type", menuOf(["Review comments"], [], { held: "hover" })], ["Only open ones", menuOf(["Review comments"], [], { isOpenOnly: true })],
      ["One author", menuOf(["Messages", "Review comments", "Review results"], [reviewer], { locked: ["Actions", "Changes"], note: "Actions and changes hide, because nobody writes them." })]),
    states(["Activity", activityOf([lines()[2], talk(needs(), { replies: [done()] }), lines()[4]], "18")], ["New activity", activityOf([talk(needs())], "18", { news: activityPill("2 new, from Noa and Builder", () => {}) })],
      ["Filtered", activityOf([talk(needs())], "3 of 18", { asks: ["Written by Noa Levi", "Messages"] })], ["Nothing passes", activityOf([], "0 of 18", { asks: ["Changes"] })])]),
  section("Reviews in an activity", "What a review brings to its branch's activity. Its result holds a row for each comment it left. One that somebody answered has a card of its own too, over the lines it is on, as they were at the commit it was written at.",
    [["Activity review result", "activityReview() activityComment()"], ["Activity review comment", "threadPlace() threadPlaceLines() threadPlaceGone() threadResolved()"]],
    () => [states(["Changes requested", column(result(reviewer, "12 minutes ago", "9f3c2e1", ["warning", "circle-alert", "Changes requested"], { content: ["The worker acknowledges the push before it writes the commit graph."], commentsNote: "3 comments, 2 open",
      comments: [activityComment({ place: "worker.go:141", note: "1 reply", words: "A crash between acknowledging and writing the graph loses the push.", isResolved: false }), activityComment({ place: "worker_test.go:88", note: "No reply yet", words: "No test covers a worker that dies here.", isResolved: false }),
        activityComment({ place: "queue.go:12", note: "Resolved", words: "This name says how it is used, not what it holds.", isResolved: true })] }))],
    ["Approved", column(result(noa, "8 minutes ago", "9f3c2e1", ["success", "circle-check", "Approved"], { content: ["Reads well, and the tests cover a slow worker."] }))],
    ["Commented", column(result(dan, "1 hour ago", "9f3c2e1", ["neutral", "message-square", "Commented"], { commentsNote: "1 comment, 1 open", comments: [activityComment({ place: "worker.go:150", note: "No reply yet", words: "Is the retry count a limit or a delay?", isResolved: false })] }))],
    ["No longer counts", column(result(noa, "yesterday", "41d0b6e", ["neutral", "history", "No longer counts"], { note: ["Approved, before ", commit("9f3c2e1"), " was pushed."] }))]),
    states(["Open", column(remark(remarkLines(), "Agreed. Moving the acknowledgement after the graph write."))], ["Opened from its row", column(remark(remarkLines()))], ["Outdated", column(remark(threadPlaceGone(link("See them as they were", "#")), "Fixed in a41c0de."))], ["Resolved", column(thread({ label: "Thread", nested: true }, resolvedRemark(), Object.assign(threadMessages(), { hidden: true })))])]),
  section("Activity threads", "A message and its replies, each under what it answers. After four levels a reply moves in no more, and quotes what it answers. Reply shows while the pointer or the focus is on a message, and always on a phone.",
    [["Activity message", "message() messageReply() messageAsks() askedState() showAskedState() messageQuote()"], ["Activity thread", "thread() threadReplies() threadReply()"],
      ["Activity composer", "cardComposer() composerReaders() showComposerReaders() showAsked() showWarning() composerCardNote()"], ["Reader mark", "messageReaders()"], ["Reader menu", "readerMenu() readerName()"]],
    () => [states(["One message", column(talk(needs()))], ["With replies", column(talk(needs(), { replies: [waits(), done()] }))], ["Pointed at", column(talk(needs(), { replies: [waits({ replyTo: "Dan Cohen", "data-held": "hover" }), done()] }))],
      ["Long", column(talk(needs(), { earlier: ghostButton("Show 9 earlier replies", { size: "xs" }), replies: [waits(), done()] }))], ["Four levels", column(talk(needs(), { replies: [deep()] }))],
      ["Being answered", column(talk(needs(), { replies: [done()], reply: writing("Then I wait for it.", { held: "focus" }), foot: null }))],
      ["For some alone", column(talk(said(noa, "4 hours ago", "The customer who reported this is Acme.", { readers: messageReaders("Only Dan and you", "Only Dan Cohen and you read it.") })))], ["Asked an agent", column(talk(asked("ai", "Working")))], ["Answered", column(talk(asked("success", "Answered")))], ["Deleted", column(talk(said(noa, "4 hours ago", messageDeleted("Deleted by Noa Levi, 12 December 2026 at 15:40.")), { replies: [done()] }))]),
    states(["At rest", column(writing(""))], ["Focus", column(writing("The push should not return until the branch status is recomputed.", { held: "focus" }))], ["Asks an agent", column(writing("@Builder help me with the review comments on the branch.", { asks: "Builder", held: "focus" }))],
      ["For those named", column(writing("The customer who reported this is Acme.", { only: "Only Noa and you", held: "focus" }))], ["Names someone who won’t read it", column(writing("@Dan the customer is Acme.", { only: "Only Noa and you", held: "focus", warns: ["Dan Cohen won’t read this.", secondaryButton("Let Dan read it", { size: "xs" })] }))],
      ["May only read", column(composerCardNote("You read this. Writing here takes the permission to post messages in cobranch."))], ["Visitor", column(composerCardNote("Members of Kfirs write here.", secondaryButton("Sign in", { size: "xs" })))]),
    states(["Everyone reads it", readsMenu()], ["Those named", readsMenu([noa, builder])], ["Finding one", readsMenu([noa], [dan])])]),
];
