// The family Conversation on /help/components (pages/help.js): each builder of lib/ui/conversation.js in each state that
// the section Conversation of Figma's Components page draws, under Figma's names and with its words, so that the two are
// held side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { askBarNotes, conversationGone, messageNodes, noConversation } from "./chat.js";
import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { renderedFrame } from "./markdown.js";
import { principal } from "./principal.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, link, primaryButton, secondaryButton, segmentedLinks, showBusy } from "./ui/actions.js";
import { diffThread, diffThreads } from "./ui/code.js";
import { card, hero } from "./ui/containers.js";
import { answering, artifactCard, askMenu, askMenuNobody, askMenuNote, askMenuRow, asMention, composer, composerAsk, composerNote, composerSend, composerText, conversationColumns, conversationEmpty, conversationFrame, conversationHeading,
  conversationMessages, conversationThreads, markLinked, message, messageAsked, messageBody, messageDeleted, messageForm, openThread, openThreadFoot, openThreadHeader, showAsked, showOnPhone, statusReply, thread, threadAnchor,
  threadCount, threadEnd, threadFold, threadFoot, threadItem, threadLines, threadList, threadMessages, threadRow, threadRows } from "./ui/conversation.js";
import { textArea } from "./ui/forms.js";
import { menuDivider, menuHeading } from "./ui/overlay.js";
import { agentAvatar, personAvatar } from "./ui/people.js";
import { statusWord } from "./ui/status.js";

const noa = { id: "noa", kind: "user", displayName: "Noa Levi" }, builder = { id: "builder", kind: "agent", displayName: "Builder" }, reviewer = { id: "reviewer", kind: "agent", displayName: "Reviewer" };
// ground is the raised surface that a part of a conversation stands on, as wide as Figma draws it, and conversationOn one
// for a whole conversation, which keeps its own distance from it.
const ground = (...parts) => card({ class: "specimens-conversation specimens-conversation-inset" }, parts);
const conversationOn = (conversation) => card({ class: "specimens-conversation" }, conversation);
// onChange is what a Thread on a line of a change holds, in the box that a change stands it in (Diff thread).
const onChange = (...parts) => {
  const threads = diffThreads();
  threads.append(diffThread("", thread({ label: "Thread on worker.go:142", onLine: true }, parts)));
  return conversationOn(threads);
};
const ghost = (words) => ghostButton(words, { size: "xs" });

// mentioned are a Mention of p in a message's text, at rest and in the states that a pointer and the keyboard give it.
const mentioned = (p) => h("p", { class: "specimens-row" }, [null, "hover", "focus"].map((held) => {
  const el = asMention(principal(p), p.kind === "agent");
  if (held) el.setAttribute("data-held", held);
  return el;
}));

// blocks are the blocks of a Message body, by their names. The API writes a task's box, so no builder draws one.
const blocks = () => ({ Words: [h("p", {}, asMention(principal(builder), true), " the push should not return until the branch status is recomputed."), h("p", {}, "Done in ", h("code", {}, "9f3c2e1"), ", which is on ", h("a", { href: "#" }, "#412"), ".")],
  Headings: [h("h1", {}, "What it changes"), h("h2", {}, "Why now"), h("p", {}, "A client that returns early shows the old status.")],
  Lists: [h("ul", {}, h("li", {}, "The worker stores the commits."), h("li", {}, "Then it answers the push.")), h("ol", {}, h("li", {}, "Write the graph."), h("li", {}, "Acknowledge the push."))],
  Tasks: messageNodes('<ul><li><input type="checkbox" checked disabled> A test that crashes between the two</li><li><input type="checkbox" disabled> The design page</li></ul>'),
  Quote: h("blockquote", {}, h("p", {}, "Write the graph first, then acknowledge.")),
  Code: h("pre", {}, h("code", {}, "if err := w.graph.Write(ctx, p); err != nil {\n\treturn err\n}")),
  Table: h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Worker"), h("th", {}, "Pushes a minute"))), h("tbody", {}, h("tr", {}, h("td", {}, "Before"), h("td", {}, "410")), h("tr", {}, h("td", {}, "After"), h("td", {}, "405")))),
  Picture: h("img", { src: "/favicon.svg", alt: "The small mark", width: 64, height: 64 }) });
const diagramOf = (source) => renderedFrame(`<pre><code class="language-mermaid">${source}</code></pre>`);

// said is a Message of p's, content, that they said when; more says what else is known of it.
const said = (p, when, content, more = {}) => message({ avatar: (p.kind === "agent" ? agentAvatar : personAvatar)(p.displayName, { size: more.onLine ? 24 : 28 }), name: p.displayName, label: p.displayName, when: h("time", {}, when), agent: p.kind === "agent" ? {} : null, ...more },
  ...[content].flat().map((words) => typeof words === "string" ? messageBody(words, { plain: true, small: !!more.onLine }) : words));
const push = "The push should not return until the branch status is recomputed.", graph = "A crash between acknowledging and writing the graph loses the push. Write the graph first.";
const leaks = "A plain == on the hashes leaks how many bytes match, through timing.";
const done = () => said(builder, "14 minutes ago", "Done. The worker recomputes the status, then acknowledges the push.");
const actions = () => [["copy", "Copy"], ["link", "Copy link"], ["pencil", "Edit"], ["x", "Delete"]].map(([glyph, words]) => iconButton(glyph, words, { size: 24 }));
const linked = (el) => { markLinked(el, true); return el; };
// asked is a Message that asked the agent called name.
const asked = (name) => said(noa, "2 minutes ago", ["Move the acknowledgement after the graph write.", messageAsked(principal({ ...builder, displayName: name }), link("#212", "#"), statusWord("ai", "loader-circle", "Working"))]);
function editedMessage() {
  const text = textArea({ value: push, "aria-label": "Message", "data-held": "focus" });
  return said(noa, "yesterday", messageForm(text, [ghost("Cancel"), primaryButton("Save", { size: "xs", type: "submit" })], (e) => e.preventDefault()));
}

// lines are the lines of a file that a Thread is on.
const lines = () => threadLines("worker.go:142", { href: "#", title: "internal/graph/worker.go:142 at 9f3c2e1" });
// messagesOf and endOf are the parts of a Thread that hold messages, and how it stands.
const messagesOf = (...messages) => { const list = threadMessages(); list.append(...messages); return list; };
const endOf = (status) => { const end = threadEnd(); if (status) end.append(status); return end; };
// talk is a Thread of messages, whose foot offers actions, after row, which they fold into, if any, and over reply, the
// Composer that answers it.
const talk = (messages, actionWords, { row = null, end = null, reply = null } = {}) => thread({ label: "Thread" }, row, messagesOf(...messages), endOf(end), threadFoot(actionWords.map(ghost)), reply);
const open = () => talk([said(noa, "yesterday", push), done()], ["Reply", "Resolve"]);
const onLines = (more, options) => talk([said(reviewer, "12 minutes ago", [graph, threadAnchor({ lines: lines(), ...more })])], ["Reply", "Resolve"], options);
const resolved = (shown) => threadFold({ resolved: true, words: ["Resolved by ", principal(reviewer), " · 2 hours ago · 2 messages"], anchor: threadAnchor({ lines: lines(), inReview: true }), open: shown, toggle() {} });
const outdatedNote = ["The lines changed after ", link(h("code", {}, "9f3c2e1"), "#"), "; this thread is about that version."];
const answeringNoa = (size = 28, task = null) => answering(agentAvatar("Builder", { size }), "Builder is answering Noa Levi", task);
const failed = () => statusReply("failed", [principal(builder), " couldn't answer: task ", link("#212", "#", { inSentence: true }), " failed: the model's limit was reached."], h("time", {}, "2 minutes ago"));

// writing is a Composer that holds words, whose buttons are end.
function writing(words, end, { placeholder = "Message, or @mention an agent", asked = null, held = null, ...attrs } = {}) {
  const text = composerText("Message", placeholder, { "data-held": held, ...attrs }), form = composer(text, { field: markCode(text), end, onsubmit: (e) => e.preventDefault() });
  if (words) text.value = words;
  if (asked) showAsked(form, asked, () => {});
  // The browser knows how high the words are once they are on the page.
  if (words) requestAnimationFrame(() => text.dispatchEvent(new Event("input")));
  return form;
}
const busy = (button) => { showBusy(button); return button; };
const send = () => composerSend("Send");

const menuOf = (...rows) => askMenu("Ask an agent", rows, { class: "specimens-conversation" });
const agentRow = (name, note, attrs) => askMenuRow(agentAvatar(name, { size: 24 }), name, note, attrs);
// talking is a Conversation of threads, with a button for older ones, if any.
function talking(threads, older = null) {
  const list = conversationThreads();
  list.append(...threads);
  return conversationFrame([], conversationMessages(older, list), writing("", [composerAsk()]));
}

// slow, retry and queue are the threads of a Conversation page's list, and rowOf the Thread row of one.
const slow = { title: "Why is ci/test slower since Monday?", words: "Open a branch.", people: "You and Builder", when: "4 minutes ago" };
const retry = { title: "Where is the push worker's retry policy?", words: "In internal/pushworker/retry.go: five tries, backing off from 1 s to 30 s, then the push fails with a message.", people: "You", when: "yesterday", isResolved: true };
const queue = { title: "Summarize what changed in the merge queue this month", words: "Three changes: a stuck copy now times out, a failed delivery takes the branch out, and the queue's place shows on the branch.", people: "You and Researcher", when: "20 Dec", isResolved: true };
const rowOf = ({ when, ...said }, attrs) => threadRow({ ...said, when: h("time", {}, when), href: "#", ...attrs });
// listOf is a Thread list whose first thread shows or, with isNew, whose viewer starts another; older is its button for
// older threads, if any.
function listOf({ isNew = false, older = null } = {}) {
  const count = threadCount(), rows = threadRows();
  count.textContent = older ? "The latest 3 threads" : "3 threads";
  rows.append(...[rowOf(slow, { isCurrent: !isNew }), rowOf(retry), rowOf(queue)].map((row) => { const item = threadItem(); item.append(row); return item; }));
  return threadList(count, secondaryButton("New thread", { size: "xs", glyph: "plus" }), rows, older, askBarNotes.repository);
}
// opened is an Open thread under header, which holds content over the composer that says placeholder.
function opened(header, content, placeholder) {
  const foot = openThreadFoot();
  foot.append(writing("", [composerAsk()], { placeholder }));
  return openThread(header, content, foot);
}
const threadHeader = (attrs) => openThreadHeader({ back: ghostButton("Threads", { size: "s", glyph: "arrow-left", href: "#" }), ...attrs });
const spoken = (end = null) => thread({ label: "Thread" }, messagesOf(said(noa, "yesterday", push), done()), endOf(end));
const startsOne = "Ask one of the organization's agents with Ask or @ to get an answer here; a message that asks none is a note only you read.";
const openedStates = () => [
  ["Open", opened(threadHeader({ title: push, people: "You and Builder", action: secondaryButton("Resolve", { size: "s", glyph: "circle-check" }) }), spoken(answeringNoa(28, { href: "#" })), "Reply")],
  ["Resolved", opened(threadHeader({ title: push, people: "You and Builder", resolved: "Resolved by you", action: secondaryButton("Reopen", { size: "s" }) }), spoken(), "Reply")],
  ["New thread", opened(threadHeader({ title: "New thread" }), noConversation({ none: startsOne }, true), "Message cobranch, or @mention an agent")],
  ["No threads yet", opened(null, noConversation({ title: "cobranch", code: true, none: startsOne }), "Message cobranch, or @mention an agent")]];
// onPage is a Conversation page's own part of the page, as wide as the narrowest window that shows its threads side by
// side: its heading over them, of which a phone shows one or all.
function onPage() {
  const columns = conversationColumns([], listOf(), openedStates()[0][1]);
  showOnPhone(columns, true);
  return h("div", { class: "specimens-scrolled" }, h("div", { class: "specimens-page" }, conversationHeading(segmentedLinks("Whose conversation, a specimen", [{ words: "Repository", note: "cobranch", glyph: "folder-git-2", href: "#", isShown: true }, { words: "Agent", note: "Builder", glyph: "bot", href: "#" }]),
    hero("Your conversation with cobranch.", "Only you see it. Branches and issues have their own.")), columns));
}

// conversationSpecimens are the family's sections on the page.
export const conversationSpecimens = () => [
  section("Messages", "What people and agents say, and what Cobranch says of an answer. A message's actions show while the pointer or the focus is on it, and one on a line of a change is a size smaller.",
    [["Mention", "asMention()"], ["Message body", "messageBody()"], ["Message", "message() markLinked() messageAsked() messageDeleted() messageForm()"], ["Artifact card", "artifactCard()"], ["Answering", "answering()"],
      ["Status reply", "statusReply()"]],
    () => [states(["Mention", ground(mentioned(builder), mentioned(noa))], ...Object.entries(blocks()).map(([name, block]) => [name, ground(messageBody(block))]),
      ["Diagram", ground(messageBody(diagramOf("flowchart LR\n  A[Graph] --> B[Answer]")))]),
    states(["Person", ground(said(noa, "yesterday", push))], ["Agent", ground(done())], ["Pointed at", ground(said(noa, "yesterday", push, { actions: actions(), "data-held": "hover" }))], ["Linked", ground(linked(said(noa, "yesterday", push)))],
      ["Edited", ground(said(noa, "yesterday", push, { edited: "Edited 12 December 2026 at 15:40" }))], ["Being edited", ground(editedMessage())],
      ["Deleted", ground(said(noa, "yesterday", messageDeleted("Deleted by Noa Levi, 12 December 2026 at 15:40.")))],
      ["Asked an agent", ground(asked("Builder"))], ["Asked one with a long name", ground(asked("Builder of the storefront's translated pages"))],
      ["On a line", onChange(messagesOf(said(reviewer, "15:31", leaks, { onLine: true })))],
      ["On a line, pointed at", onChange(messagesOf(said(reviewer, "15:31", leaks, { onLine: true, actions: actions(), "data-held": "hover" })))],
      ["On a line, linked", onChange(messagesOf(linked(said(reviewer, "15:31", leaks, { onLine: true }))))]),
    states(["May open it", ground(artifactCard("Two secrets share a limit", "Markdown · only you", "#"))], ["May not open it", ground(artifactCard("Two secrets share a limit", "Document"))],
      ["Answering", ground(answeringNoa())], ["Answering, with its task", ground(answeringNoa(28, { href: "#" }))],
      ["Asks nobody", ground(statusReply("unasked", "Nobody will answer this: it asks no agent. Pick one with Ask, or type @, to give it a task in this thread."))],
      ["May not ask", ground(statusReply("unasked", "Nobody will answer this: only you read this conversation, and asking an agent takes the Assign tasks permission."))],
      ["No agents", ground(statusReply("unasked", ["Nobody will answer this: the organization has no agents yet. ", link("Create one", "#", { inSentence: true }), " to ask it here."]))],
      ["A plan waits", ground(statusReply("unasked", [principal(builder), " still waits: a comment doesn't answer its plan. ", link("Answer the plan", "#", { inSentence: true })]))],
      ["Failed", ground(failed())],
      ["Cancelled", ground(statusReply("cancelled", [principal(builder), " won't answer: task ", link("#212", "#", { inSentence: true }), " was cancelled by ", principal(noa), "."], h("time", {}, "2 minutes ago")))],
      ["Ended, no answer", ground(statusReply("succeeded", [principal(builder), " ended task ", link("#212", "#", { inSentence: true }), " without answering here."], h("time", {}, "2 minutes ago")))],
      ["On a line", onChange(endOf(failed()))])]),
  section("Threads and conversations", "A thread holds its messages, how it stands and what its reader may do; a resolved one folds into a row. A conversation holds its threads, the oldest first, over its composer.",
    [["Thread", "thread() threadMessages() threadEnd() threadFoot() threadAnchor() threadLines() threadFold()"], ["Conversation", "conversationFrame() conversationMessages() conversationThreads() conversationEmpty()"]],
    () => states(["Open", ground(open())], ["Being replied to", ground(talk([said(noa, "yesterday", push), done()], ["Reply", "Resolve"], { reply: writing("", [composerAsk()], { placeholder: "Reply", held: "focus" }) }))], ["On lines", ground(onLines({ inReview: true }))], ["Outdated", ground(onLines({ outdated: true, note: outdatedNote }))], ["Resolved", ground(thread({ label: "Thread" }, resolved(false)))],
      ["Resolved, shown", ground(talk([said(noa, "yesterday", push), done()], ["Reply", "Reopen"], { row: resolved(true) }))],
      ["On a line", onChange(messagesOf(said(reviewer, "15:31", [leaks, artifactCard("Two secrets share a limit", "Markdown · only you", "#")], { onLine: true })), endOf(answeringNoa(24)), threadFoot(["Reply", "Resolve"].map(ghost)), writing("", [send()], { placeholder: "Reply" }))],
      ["Threads", conversationOn(talking([open(), onLines({ inReview: true }, { end: answeringNoa() })]))], ["Older threads", conversationOn(talking([open()], ghost("Older threads")))], ["No threads yet", conversationOn(conversationFrame([], conversationMessages(conversationEmpty(noConversation({ chat: "#", title: "orch-6-gift-notes", code: true, none: "Start a thread here, or on lines of a file from its page on this branch." }))), writing("", [composerAsk()])))],
      ["Gone", conversationOn(conversationGone())])),
  section("A conversation's own page", "The threads of a conversation that has a page of its own: a list, the newest first, beside the one that shows, whole, over the composer that answers it. A phone shows the list or the thread.",
    [["Thread row", "threadRow()"], ["Thread list", "threadList() threadCount() threadRows() threadItem()"], ["Open thread", "openThread() openThreadHeader() openThreadFoot()"], ["Segmented links", "segmentedLinks()"], ["The page", "conversationHeading() conversationColumns() showOnPhone()"]],
    () => [states(["At rest", rowOf(slow)], ["Pointed at", rowOf(slow, { "data-held": "hover" })], ["Focus", rowOf(slow, { "data-held": "focus" })], ["Shown", rowOf(slow, { isCurrent: true })], ["Resolved", rowOf(retry)], ["One message", rowOf({ ...slow, words: "" })]),
    states(["Threads", listOf()], ["A new thread shows", listOf({ isNew: true })], ["Older threads", listOf({ older: ghost("Older threads") })]),
    states(...openedStates()), states(["The page", onPage()])]),
  section("Composer", "The box that writes a message, and the menus that pick whom it asks: Ask's, and the one an @ opens. Enter sends it, and Shift+Enter starts a new line.",
    [["Composer", "composer() composerText() composerAsk() composerSend() showAsked() composerNote()"], ["Ask menu", "askMenu() askMenuRow() askMenuNobody() askMenuNote()"]],
    () => [states(["At rest", ground(writing("", [composerAsk()]))], ["Focus", ground(writing("", [composerAsk()], { held: "focus" }))],
      ["Many lines", ground(writing(push + " A client that returns early shows the old status, and nobody can tell why.", [composerAsk()]))], ["Asks an agent", ground(writing("The push should not return early.", [send()], { asked: "Builder" }))],
      ["Asks nobody", ground(writing("", [send()], { placeholder: "Comment on the issue" }))], ["Sending", ground(writing("The push should not return early.", [busy(composerAsk())]))],
      ["In a review", ground(writing("", [secondaryButton("Add to review", { size: "xs" }), send()], { placeholder: "Reply" }))],
      ["Read-only", ground(writing("", [], { placeholder: "Read-only: the branch was archived", disabled: true }))], ["Not a member", ground(composerNote("Only members of Acme write here."))]),
    states(["Ask", menuOf(menuHeading("Ask an agent"), agentRow("Builder", "Writes the change an issue asks for", { "data-held": "hover" }), agentRow("Reviewer", "Reviews every push"))],
      ["Ask, focus", menuOf(menuHeading("Ask an agent"), agentRow("Builder", "Writes the change an issue asks for", { "data-held": "focus" }), agentRow("Reviewer", "Reviews every push"))],
      ["An @", menuOf(menuHeading("Agents"), agentRow("Builder", "@builder", { "data-held": "hover" }), menuHeading("People"), askMenuRow(personAvatar("Noa Levi", { size: 24 }), "Noa Levi", "@noa"))],
      ["No agents yet", menuOf(menuHeading("Ask an agent"), askMenuNote("The organization has no agents yet."))],
      ["Which agent", askMenu("Ask which agent?", [menuHeading("Ask which agent?"), agentRow("Builder", "Writes the change an issue asks for"), agentRow("Reviewer", "Reviews every push"), menuDivider(),
        askMenuNobody("No agent, just post it", "Everyone who reads this branch sees it")], { isWide: true, "data-held": "focus" })])]),
];
