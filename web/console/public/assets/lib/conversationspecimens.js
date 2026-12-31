// The family Conversation on /help/components (pages/help.js): each builder of lib/ui/conversation.js in each state that
// the section Conversation of Figma's Components page draws, under Figma's names and with its words, so that the two are
// held side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { messageNodes } from "./chat.js";
import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { renderedFrame } from "./markdown.js";
import { principal } from "./principal.js";
import { section, states } from "./specimens.js";
import { ghostButton, iconButton, link, primaryButton, secondaryButton, segmentedLinks, showBusy } from "./ui/actions.js";
import { agentChat, agentChatChoice, agentChatChoices, agentChatFoot, agentChatHeader, agentChatIntro, agentChatMessages, agentChatNotices, showLastWords } from "./ui/agentchat.js";
import { diffThread, diffThreads } from "./ui/code.js";
import { card, hero, notice } from "./ui/containers.js";
import { answering, artifactCard, askMenu, askMenuNote, askMenuRow, asMention, composer, composerAsk, composerNote, composerSend, composerText, conversationColumns, conversationHeading,
  markLinked, message, messageAsked, messageBody, messageDeleted, messageForm, messageTask, openThread, openThreadFoot, openThreadHeader, putTask, showAsked, showMessageTask, showOnPhone, statusReply, thread,
  threadCount, threadEnd, threadFold, threadFoot, threadItem, threadList, threadMessages, threadRow, threadRows } from "./ui/conversation.js";
import { textArea } from "./ui/forms.js";
import { menuHeading } from "./ui/overlay.js";
import { agentAvatar, personAvatar } from "./ui/people.js";
import { statusWord } from "./ui/status.js";

const noa = { id: "noa", kind: "user", displayName: "Noa Levi" }, builder = { id: "builder", kind: "agent", displayName: "Builder" }, reviewer = { id: "reviewer", kind: "agent", displayName: "Reviewer" };
// ground is the raised surface that a part of a conversation stands on, as wide as Figma draws it.
const ground = (...parts) => card({ class: "specimens-conversation specimens-conversation-inset" }, parts);
// onChange is what a Thread on a line of a change holds, in the box that a change stands it in (Diff thread).
const onChange = (...parts) => {
  const threads = diffThreads();
  threads.append(diffThread("", thread({ label: "Thread on worker.go:142", onLine: true }, parts)));
  return card({ class: "specimens-conversation" }, threads);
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
const push = "The push should not return until the branch status is recomputed.";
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

// worked is a Message of an agent's over the task that it said it in, state its Task line's parts.
function worked(words, state, number) {
  const el = said(builder, "14:21", words), line = messageTask();
  showMessageTask(line, state, link("Task #" + number, "#"));
  putTask(el, line);
  return el;
}
const answered = { tone: "success", glyph: "circle-check", words: "Answered", note: "$0.09" }, working = { tone: "ai", glyph: "loader-circle", words: "Working", note: "turn 2" };
// messagesOf and endOf are the parts of a Thread that hold messages, and how it stands.
const messagesOf = (...messages) => { const list = threadMessages(); list.append(...messages); return list; };
const endOf = (status) => { const end = threadEnd(); if (status) end.append(status); return end; };
// talk is a Thread of messages, whose foot offers actions, after row, which they fold into, if any, and over reply, the
// Composer that answers it.
const talk = (messages, actionWords, { row = null, end = null, reply = null } = {}) => thread({ label: "Thread" }, row, messagesOf(...messages), endOf(end), threadFoot(actionWords.map(ghost)), reply);
const open = () => talk([said(noa, "yesterday", push), done()], ["Reply", "Resolve"]);
const resolved = (shown) => threadFold({ resolved: true, words: ["Resolved by ", principal(reviewer), " · 2 hours ago · 2 messages"], open: shown, toggle() {} });
const answeringNoa = (size = 28) => answering(agentAvatar("Builder", { size }), "Builder is answering Noa Levi");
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

// queue and tests are the chats of an agent's list, and rowOf the Thread row of one.
const queue = { title: "What is in your queue?", words: "One task runs: the failed check of #412. Two wait behind it: KF-61, where I need your answer on the grace period, and KF-66.", people: "Only you and Builder", when: "14:44" };
const tests = { title: "Always add a test that fails first", words: "Understood. I added it to my instructions, so every task follows it.", people: "Only you and Builder", when: "11 Dec" };
const rowOf = ({ when, ...said }, attrs) => threadRow({ ...said, when: h("time", {}, when), href: "#", ...attrs });
// listOf is a Thread list whose first chat shows or, with isNew, whose viewer starts another; older is its button for older
// ones, if any.
function listOf({ isNew = false, older = null } = {}) {
  const count = threadCount(), rows = threadRows();
  count.textContent = older ? "The latest 2 chats" : "2 chats";
  rows.append(...[rowOf(queue, { isCurrent: !isNew }), rowOf(tests)].map((row) => { const item = threadItem(); item.append(row); return item; }));
  return threadList(count, secondaryButton("New chat", { size: "s" }), rows, older, "What you ask from the island on any page is in this list too.");
}
// opened is an Open thread under header, which holds content over the composer that answers it.
function opened(header, content) {
  const foot = openThreadFoot();
  foot.append(writing("", [send()], { placeholder: "Message Builder" }));
  return openThread(header, content, foot);
}
const chatHeader = (title) => openThreadHeader({ back: ghostButton("Chats", { size: "s", glyph: "arrow-left", href: "#" }), title, people: "Only you and Builder" });
const inChat = (...messages) => thread({ label: "Chat", inChat: true }, messagesOf(...messages), endOf(null));
const intro = () => agentChatIntro(agentAvatar("Builder", { size: 40 }), "Ask Builder anything", "Only you two read it. Name what you mean, like KF-42 or #412.");
const openedStates = () => [
  ["Open", opened(chatHeader(queue.title), inChat(said(noa, "14:43", queue.title), worked(queue.words, answered, 218)))],
  ["New chat", opened(chatHeader("New chat"), intro())],
  ["No chat yet", opened(null, intro())]];
// onPage is the page of the chats with an agent, as wide as the narrowest window that shows its list and a chat side by
// side: its heading over them, of which a phone shows one or the other.
function onPage() {
  const columns = conversationColumns([], listOf(), openedStates()[0][1]);
  showOnPhone(columns, true);
  return h("div", { class: "specimens-scrolled" }, h("div", { class: "specimens-page" }, conversationHeading(segmentedLinks("Whose chats, a specimen", ["Builder", "Reviewer", "Release notes"].map((words) => ({ words, glyph: "bot", href: "#", isShown: words === "Builder" }))),
    hero("Your chats with Builder.")), columns));
}

// tools are what the header of an Agent chat offers beside its agent, chatOf one of parts with the agent Builder, and
// besideForm its foot. held is the Composer's state.
const tools = () => [["plus", "New chat"], ["maximize-2", "All your chats with Builder"], ["x", "Close"]].map(([glyph, words]) => iconButton(glyph, words, { size: 32 }));
const chatOf = (parts, isChoosing = false) => h("div", { class: "specimens-agent-chat" }, agentChat(agentChatHeader({ face: agentAvatar("Builder", { size: 32 }), name: "Builder", "aria-expanded": String(isChoosing) }, tools()), parts));
function besideForm(held = null) {
  const foot = agentChatFoot();
  foot.append(writing("", [composerSend("Send", 36)], { placeholder: "Message Builder", held }));
  return foot;
}
const talkedTo = (name, last, when, attrs = {}) => {
  const choice = agentChatChoice(agentAvatar(name, { size: 28 }), name, attrs);
  showLastWords(choice, last, when && h("time", {}, when));
  return choice;
};
const chatStates = () => [
  ["Talking", chatOf([agentChatMessages(inChat(said(noa, "14:20", "What did the last three deliveries to production have in common?"), worked("All three changed infra, and two failed on settings.tier.", answered, 218),
    said(noa, "14:24", "Open an issue for it, and take it."), worked("Filed KF-71 and started. Its plan will be on the issue.", working, 219))), besideForm()])],
  ["New", chatOf([agentChatMessages(agentChatIntro(agentAvatar("Builder", { size: 40 }), "Ask Builder anything", "Only you two read it. It isn’t about the page you are on, so name what you mean, like KF-42 or #412.")), besideForm("focus")])],
  ["Another agent", chatOf([agentChatChoices([talkedTo("Builder", "Filed KF-71 and started.", "14:25", { isCurrent: true }), talkedTo("Reviewer", "The two findings are the same bug.", "yesterday"), talkedTo("Release notes", "Not talked to yet", null)], "Every agent of Kfirs that you may ask.")], true)],
  ["No agent to ask", h("div", { class: "specimens-agent-chat" }, agentChat(agentChatHeader({}, iconButton("x", "Close", { size: 32 })),
    agentChatIntro(agentAvatar("", { size: 40, state: "free" }), "No agent to ask", "Kfirs has no agent yet, or none that you may ask. Whoever manages agents can add one.")))],
  ["Not read", h("div", { class: "specimens-agent-chat" }, agentChat(agentChatHeader({}, iconButton("x", "Close", { size: 32 })), agentChatNotices(notice("danger", null, "The chat couldn’t be read: the server didn’t answer."))))]];

// conversationSpecimens are the family's sections on the page.
export const conversationSpecimens = () => [
  section("Messages", "What people and agents say, and what Cobranch says of an answer. A message's actions show while the pointer or the focus is on it, and one on a line of a change is a size smaller.",
    [["Mention", "asMention()"], ["Message body", "messageBody()"], ["Message", "message() markLinked() messageAsked() messageDeleted() messageForm()"], ["Task line", "messageTask() putTask() showMessageTask()"], ["Artifact card", "artifactCard()"], ["Answering", "answering()"],
      ["Status reply", "statusReply()"]],
    () => [states(["Mention", ground(mentioned(builder), mentioned(noa))], ...Object.entries(blocks()).map(([name, block]) => [name, ground(messageBody(block))]),
      ["Diagram", ground(messageBody(diagramOf("flowchart LR\n  A[Graph] --> B[Answer]")))]),
    states(["Person", ground(said(noa, "yesterday", push))], ["Agent", ground(done())], ["Pointed at", ground(said(noa, "yesterday", push, { actions: actions(), "data-held": "hover" }))], ["Linked", ground(linked(said(noa, "yesterday", push)))],
      ["Edited", ground(said(noa, "yesterday", push, { edited: "Edited 12 December 2026 at 15:40" }))], ["Being edited", ground(editedMessage())],
      ["Deleted", ground(said(noa, "yesterday", messageDeleted("Deleted by Noa Levi, 12 December 2026 at 15:40.")))],
      ["Asked an agent", ground(asked("Builder"))], ["Asked one with a long name", ground(asked("Builder of the storefront's translated pages"))],
      ["Its task answered", ground(worked("All three changed infra, and two failed on settings.tier.", answered, 218))], ["Its task works", ground(worked("Filed KF-71 and started.", working, 219))],
      ["On a line", onChange(messagesOf(said(reviewer, "15:31", leaks, { onLine: true })))],
      ["On a line, pointed at", onChange(messagesOf(said(reviewer, "15:31", leaks, { onLine: true, actions: actions(), "data-held": "hover" })))],
      ["On a line, linked", onChange(messagesOf(linked(said(reviewer, "15:31", leaks, { onLine: true }))))]),
    states(["May open it", ground(artifactCard("Two secrets share a limit", "Markdown · only you", "#"))], ["May not open it", ground(artifactCard("Two secrets share a limit", "Document"))],
      ["Answering", ground(answeringNoa())],
      ["Asks nobody", ground(statusReply("unasked", "Nobody will answer this: it asks no agent. Pick one with Ask, or type @, to give it a task in this thread."))],
      ["In a chat, no longer working", ground(statusReply("unasked", [principal(builder), " isn’t working on this. Write again, and it answers."]))],
      ["No agents", ground(statusReply("unasked", ["Nobody will answer this: the organization has no agents yet. ", link("Create one", "#", { inSentence: true }), " to ask it here."]))],
      ["A plan waits", ground(statusReply("unasked", [principal(builder), " still waits: a comment doesn't answer its plan. ", link("Answer the plan", "#", { inSentence: true })]))],
      ["Failed", ground(failed())],
      ["Cancelled", ground(statusReply("cancelled", [principal(builder), " won't answer: task ", link("#212", "#", { inSentence: true }), " was cancelled by ", principal(noa), "."], h("time", {}, "2 minutes ago")))],
      ["Ended, no answer", ground(statusReply("succeeded", [principal(builder), " ended task ", link("#212", "#", { inSentence: true }), " without answering here."], h("time", {}, "2 minutes ago")))],
      ["On a line", onChange(endOf(failed()))])]),
  section("Threads", "A thread holds its messages, how it stands and what its reader may do; a resolved one folds into a row.",
    [["Thread", "thread() threadMessages() threadEnd() threadFoot() threadFold()"]],
    () => states(["Open", ground(open())], ["Being replied to", ground(talk([said(noa, "yesterday", push), done()], ["Reply", "Resolve"], { reply: writing("", [composerAsk()], { placeholder: "Reply", held: "focus" }) }))], ["Resolved", ground(thread({ label: "Thread" }, resolved(false)))],
      ["Resolved, shown", ground(talk([said(noa, "yesterday", push), done()], ["Reply", "Reopen"], { row: resolved(true) }))],
      ["On a line", onChange(messagesOf(said(reviewer, "15:31", [leaks, artifactCard("Two secrets share a limit", "Markdown · only you", "#")], { onLine: true })), endOf(answeringNoa(24)), threadFoot(["Reply", "Resolve"].map(ghost)), writing("", [send()], { placeholder: "Reply" }))])),
  section("Agent chat", "A chat with an agent, over any page: the island’s Chat, a phone’s round button and ⌘J open it. Only its viewer and the agent read it, and it knows nothing of the page. A window under 768 is all its.",
    [["Agent chat", "agentChat() agentChatHeader() agentChatNotices() agentChatMessages() agentChatFoot() agentChatIntro() agentChatChoices() agentChatChoice() showLastWords()"]], () => states(...chatStates())),
  section("The chats with an agent", "All the viewer’s chats with an agent, on a page of their own: a list, the newest first, beside the one that shows, whole, over the composer that answers it. A phone shows the list or the chat.",
    [["Thread row", "threadRow()"], ["Thread list", "threadList() threadCount() threadRows() threadItem()"], ["Open thread", "openThread() openThreadHeader() openThreadFoot()"], ["Segmented links", "segmentedLinks()"], ["The page", "conversationHeading() conversationColumns() showOnPhone()"]],
    () => [states(["At rest", rowOf(queue)], ["Pointed at", rowOf(queue, { "data-held": "hover" })], ["Focus", rowOf(queue, { "data-held": "focus" })], ["Shown", rowOf(queue, { isCurrent: true })], ["One message", rowOf({ ...queue, words: "" })]),
    states(["Chats", listOf()], ["A new chat shows", listOf({ isNew: true })], ["Older chats", listOf({ older: ghost("Older chats") })]),
    states(...openedStates()), states(["The page", onPage()])]),
  section("Composer", "The box that writes a message, and the menus that pick whom it asks: Ask's, and the one an @ opens. Enter sends it, and Shift+Enter starts a new line.",
    [["Composer", "composer() composerText() composerAsk() composerSend() showAsked() composerNote()"], ["Ask menu", "askMenu() askMenuRow() askMenuNote()"]],
    () => [states(["At rest", ground(writing("", [composerAsk()]))], ["Focus", ground(writing("", [composerAsk()], { held: "focus" }))],
      ["Many lines", ground(writing(push + " A client that returns early shows the old status, and nobody can tell why.", [composerAsk()]))], ["Asks an agent", ground(writing("The push should not return early.", [send()], { asked: "Builder" }))],
      ["Asks nobody", ground(writing("", [send()], { placeholder: "Comment on the issue" }))], ["Sending", ground(writing("The push should not return early.", [busy(composerAsk())]))],
      ["In a review", ground(writing("", [secondaryButton("Add to review", { size: "xs" }), send()], { placeholder: "Reply" }))],
      ["Read-only", ground(writing("", [], { placeholder: "Read-only: the branch was archived", disabled: true }))], ["Not a member", ground(composerNote("Only members of Acme write here."))]),
    states(["Ask", menuOf(menuHeading("Ask an agent"), agentRow("Builder", "Writes the change an issue asks for", { "data-held": "hover" }), agentRow("Reviewer", "Reviews every push"))],
      ["Ask, focus", menuOf(menuHeading("Ask an agent"), agentRow("Builder", "Writes the change an issue asks for", { "data-held": "focus" }), agentRow("Reviewer", "Reviews every push"))],
      ["An @", menuOf(menuHeading("Agents"), agentRow("Builder", "@builder", { "data-held": "hover" }), menuHeading("People"), askMenuRow(personAvatar("Noa Levi", { size: 24 }), "Noa Levi", "@noa"))],
      ["No agents yet", menuOf(menuHeading("Ask an agent"), askMenuNote("The organization has no agents yet."))])]),
];
