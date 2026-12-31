// What people and agents say to each other, as the section Conversation of Figma's Components page draws it
// (ui/conversation.css): a function for each component, which every page calls in place of writing its markup. They answer
// elements and know nothing of the API: who wrote a message, what a press does and what a time says is their caller's.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { aiButton, ghostButton, iconButton, secondaryButton } from "./actions.js";
import { radio } from "./forms.js";
import { pill, statusWord } from "./status.js";

// asMention draws el, who a text names, as a Mention: an agent's name in violet, a person's in the text's own colour. el
// comes from lib/principal.js, whose card it opens, on the page or in a rendered document's frame.
export function asMention(el, agent) {
  el.className = "mention" + (agent ? " mention-agent" : "") + " " + el.className;
  return el;
}

// messageBody is a Message body: what a message, a review or a task's answer says, as elements that its Markdown became
// (lib/chat.js messageNodes), or as plain words, whose line breaks stay. small is its size on a line of a change.
export const messageBody = (content, { plain = false, small = false, class: layoutClass, ...attrs } = {}) =>
  h(plain ? "p" : "div", { class: ["message-body", plain && "message-body-plain", small && "message-body-small", layoutClass].filter(Boolean).join(" "), ...attrs }, content);

// agentMark says beside a name that an agent said it: as a link to the task it said it from, given its href.
export const agentMark = (attrs) => h(attrs.href ? "a" : "span", { class: "message-agent", ...attrs }, icon("sparkles"), "Agent");

// message is a Message. Its author comes as lib/principal.js's principalParts answers one, an avatar and a name, with
// label, what assistive technology calls the message; when is the time it was said, and edited the words that say when
// it was edited since. agent marks an agent's (agentMark), with the attributes of its link, if any. content is its body
// (messageBody, messageDeleted or messageForm) and what goes under it. actions, what the viewer may do with it, float
// over its corner while they point at it or work in it. onLine is its size on a line of a change, and nested its look in an
// activity, where actions stand after the time, and isNew says that it came while its reader read; readers is the mark of one
// for some alone (messageReaders). markLinked marks the message that the page's address names.
export const message = ({ avatar, name, label, when, edited = null, agent = null, actions = [], onLine = false, nested = false, isNew = false, readers = null, ...attrs }, ...content) =>
  h("article", { class: "message" + (onLine ? " message-on-line" : nested ? " message-nested" : ""), "aria-label": label, ...attrs }, avatar, h("div", { class: "message-words" },
    h("div", { class: "message-header" }, h("span", { class: "message-author" }, name), agent ? agentMark(agent) : null, when, edited ? h("span", { title: edited }, "edited") : null, readers,
      isNew ? h("span", { class: "message-new" }, "New") : null, actions.length ? h("span", { class: nested ? "message-tools" : "message-actions" }, actions) : null), content));
export const markLinked = (el, linked) => el.classList.toggle("message-linked", linked);

// messageReply is what answers one Message of an activity, among its actions, and messageQuote stands over a reply that is
// too deep to stand under the message it answers: that message's writer and words, a link to it.
export const messageReply = (attrs) => h("button", { class: "message-reply", type: "button", ...attrs }, "Reply");
export const messageQuote = (name, words, attrs) => h("a", { class: "message-quote", ...attrs }, h("span", { "aria-hidden": "true" }, "\u21b3 "), name + ": " + words);

// messageDeleted stands in the place of a deleted Message's words, and says who deleted it, and when.
export const messageDeleted = (words) => h("p", { class: "message-deleted" }, words);

// messageForm stands there while its author edits it: its text's field over its buttons, which submit sends.
export const messageForm = (field, buttons, submit) => h("form", { class: "message-form", onsubmit: submit }, field, h("div", { class: "message-form-actions" }, buttons));

// messageAsked goes under a Message that asked an agent: who, the link to the task it asked for, and how that stands.
export const messageAsked = (agent, task, state) => h("p", { class: "message-asked" }, h("span", { class: "message-asked-agent" }, icon("sparkles"), "Asked ", agent), task, state);

// messageAsks is the same in an activity: agent, its face and its name, then state, an askedState, a link to its task.
// showAskedState has it say how the task stands, in a word and its tone.
export const messageAsks = (agent, state) => h("p", { class: "message-asks" }, icon("sparkles"), "Asked", agent, state);
export const askedState = (attrs) => h("a", { class: "message-asks-state", hidden: true, ...attrs });
export function showAskedState(el, tone, word, title = null) {
  el.className = "message-asks-state tone-" + tone;
  el.hidden = false;
  if (title) el.title = title;
  el.replaceChildren(word);
}

// artifactCard is an Artifact card, for the artifact called title that a message brought: note is its format and who
// reads it, and href its page, for a viewer who may open it.
export const artifactCard = (title, note, href = null) => h("div", { class: "artifact-card" }, icon("file"),
  h("div", { class: "artifact-card-words" }, h("span", { class: "artifact-card-title", title }, title), h("span", { class: "artifact-card-note" }, note)),
  href ? secondaryButton("Open", { size: "xs", href, "data-nav": "", "aria-label": "Open " + title }) : null);

// answeringDots are the three dots that beat while an agent works, beside the words that say so.
export const answeringDots = () => h("span", { class: "answering-dots", "aria-hidden": "true" }, h("span"), h("span"), h("span"));

// answering is Answering, at a thread's end while an agent works on its answer: face is the agent's avatar, and task the
// attributes of a link to the task it works on, if any.
export const answering = (face, words, task = null) => h("div", { class: "answering" }, h("span", { class: "answering-face" }, face), answeringDots(), h("span", { class: "answering-words" }, words),
  task ? h("a", { class: "answering-task", ...task }, "Watch it work") : null);

// The icon that leads a Status reply, by why nobody answers: nobody was asked, or the task ended so.
const statusGlyphs = { unasked: "info", failed: "circle-alert", cancelled: "circle-slash", succeeded: "info" };

// statusReply is a Status reply: Cobranch's own words at a thread's end, on why nobody will answer (one of statusGlyphs)
// and what to do, then when, a time, if anything happened then. Nobody said it, so it has no face.
export const statusReply = (why, words, when = null) => h("div", { class: "status-reply" + (why === "failed" ? " status-reply-failed" : "") }, icon(statusGlyphs[why]),
  h("p", { class: "status-reply-words" }, words, when ? [" ", when] : null));

// thread is a Thread, of parts: its messages (threadMessages), or the row they fold into (threadFold), its end
// (threadEnd), which holds a Status reply or Answering and reads out what comes there, and what the viewer may do
// (threadFoot). label is what assistive technology calls it, onLine its look on a line of a change, and nested the card it
// is in an activity.
export const thread = ({ label, onLine = false, nested = false, ...attrs }, ...parts) => h("article", { class: "thread" + (onLine ? " thread-on-line" : nested ? " thread-nested" : ""), "aria-label": label, ...attrs }, parts);
export const threadMessages = () => h("div", { class: "thread-messages" });
export const threadEnd = () => h("div", { class: "thread-end", role: "status" });
export const threadFoot = (...actions) => h("div", { class: "thread-foot" }, actions);

// threadReplies holds the replies to one Message of an activity, each a threadReply, which holds that reply's own message
// and what stands under it: its replies, and the Composer that answers it.
export const threadReplies = () => h("div", { class: "thread-replies" });
export const threadReply = () => h("div", { class: "thread-reply" });

// threadLines are the lines of a file that a thread is on, as a link to them; threadAnchor holds them under the thread's
// first message, or in its row (threadFold), with whether a review opened it, and whether its branch changed them since,
// which note explains.
export const threadLines = (words, attrs) => h("a", { class: "thread-lines", ...attrs }, icon("file"), h("code", {}, words));
export const threadAnchor = ({ lines, inReview, outdated, note }) => h("div", { class: "thread-anchor" }, lines,
  inReview ? h("span", { title: "A comment of a review, which opened this thread." }, "From a review") : null, outdated ? statusWord("warning", "history", "Outdated", { size: "s" }) : null,
  note ? h("p", { class: "thread-note" }, note) : null);

// threadFold is the row that a resolved thread's messages fold into, or that those of one on lines a diff doesn't show do:
// why, in words, over its anchor (threadAnchor), and Show, which calls toggle, as Hide does once they are open.
export const threadFold = ({ resolved, words, anchor = null, open, toggle }) => h("div", { class: "thread-fold" + (resolved ? " thread-fold-resolved" : "") }, icon(resolved ? "circle-check" : "clock"),
  h("div", { class: "thread-fold-words" }, h("span", {}, words), anchor), ghostButton(open ? "Hide" : "Show", { size: "xs", "aria-expanded": String(open), onclick: toggle }));

// threadPlace stands over a review comment of an activity: the file it is on, name, whose link attrs has, if any, and note, the
// lines and the commit; isOpen says that it holds the merge. beneath are the lines, or why they don't show.
export const threadPlace = ({ name, attrs = null, note, isOpen }, beneath) => h("div", { class: "thread-place" }, h("div", { class: "thread-place-head" }, icon("file"),
  h("div", { class: "thread-place-words" }, h(attrs ? "a" : "span", { class: "thread-place-name", ...attrs }, h("code", {}, name)), h("p", { class: "thread-place-note" }, note)), isOpen ? pill("Open", { tone: "warning", glyph: "circle-dot" }) : null), beneath);
// threadPlaceLines are those lines (lib/ui/code.js codeLines), and threadPlaceGone says that they changed since, with see, a
// link to them as they were.
export const threadPlaceLines = (lines) => h("div", { class: "thread-place-lines" }, lines);
export const threadPlaceGone = (see) => h("p", { class: "thread-place-gone" }, "These lines changed since. ", see);

// threadResolved is the line that a resolved review comment of an activity folds into: by whom, the lines it is on, place, and
// when, a time; Show calls toggle, as Hide does once it is open.
export const threadResolved = ({ by, place, when, open, toggle }) => h("div", { class: "thread-resolved" }, icon("circle-check"), h("p", { class: "thread-resolved-words" }, h("b", {}, "Resolved"), by ? [" by ", by] : null, " · ", h("code", {}, place)), when,
  ghostButton(open ? "Hide" : "Show", { size: "xs", "aria-expanded": String(open), onclick: toggle }));

// composerText is the text of a Composer, a box that label names and that grows with what is written, up to ten lines
// (fitText, for text that code sets). One that isn't drawn has no height: whoever shows it fits it again.
export function composerText(label, placeholder, attrs = {}) {
  const text = h("textarea", { class: "composer-text", rows: 1, placeholder, "aria-label": label, ...attrs });
  text.addEventListener("input", () => fitText(text));
  return text;
}
export function fitText(text) {
  text.style.height = "auto";
  if (text.scrollHeight) text.style.height = text.scrollHeight + "px";
}

// composer is a Composer, the form that writes a message: its text, a composerText, as field shows it (lib/codemarks.js),
// then what ends it (composerAsk, composerSend). Enter sends it, unless Shift is held or a word is being composed, and
// Escape calls cancel, for one that closes.
export function composer(text, { field = text, end = [], cancel = null, ...attrs } = {}) {
  const form = h("form", { class: "composer", ...attrs }, h("div", { class: "composer-field" }, field), end.length ? h("div", { class: "composer-end" }, end) : null);
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    } else if (e.key === "Escape" && cancel) cancel();
  });
  return form;
}

// composerAsk opens the agents that a Composer's message may ask (askMenu), and composerSend sends it, for one that
// asks nobody or somebody already: words name what it sends, size is its Icon button's, and how says which key does.
export const composerAsk = (attrs) => aiButton("Ask", { size: "m", glyph: "sparkles", "aria-haspopup": "menu", title: "Ask one of the organization's agents", ...attrs });
export function composerSend(words, size = 32, how = " (Enter), in Markdown; Shift+Enter starts a new line") {
  const send = iconButton("arrow-up", words, { type: "inverse", size, class: "composer-send", title: words + how });
  send.setAttribute("type", "submit");
  return send;
}

// cardComposer is the Composer of an activity, a card: its text over marks, who reads the message (composerReaders) and what
// writes in it, and end, what sends it. Its words take more than a line, so Enter starts another, and the Console's shortcut
// for a form sends it (lib/shortcuts.js sendForm). Escape calls cancel, for one that closes.
export function cardComposer(text, { field = text, marks = [], end = [], cancel = null, ...attrs } = {}) {
  text.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !cancel) return;
    e.preventDefault();
    cancel();
  });
  return h("form", { class: "composer-card", ...attrs }, h("div", { class: "composer-field" }, field), h("div", { class: "composer-card-end" }, marks, h("span", { class: "composer-card-sends" }, end)));
}

// composerReaders is a Reader mark, which says in a cardComposer who will read the message: name, the code of what it is about,
// and words, of which a phone shows firstWords, those they start with. With isButton it opens the choice (readerMenu).
// showComposerReaders has it say so of others, and with isOnly that they alone read it. messageReaders is the mark of a message
// for some alone.
export function composerReaders(name, words, firstWords, { isButton = false } = {}) {
  const el = isButton ? h("button", { type: "button", "aria-haspopup": "dialog", "aria-expanded": "false" }) : h("span", {});
  showComposerReaders(el, name, words, firstWords);
  return el;
}
export function showComposerReaders(el, name, words, firstWords = words, { isOnly = false, title = null } = {}) {
  el.className = "composer-readers" + (isOnly ? " composer-readers-only" : "");
  if (title) el.setAttribute("title", title);
  else el.removeAttribute("title");
  el.replaceChildren(...[icon(isOnly ? "lock" : "users"), name ? h("code", {}, name) : null, h("span", {}, firstWords, words === firstWords ? null : h("span", { class: "composer-readers-more" }, words.slice(firstWords.length))),
    el.tagName === "BUTTON" ? icon("chevron-down") : null].filter(Boolean));
}
export function messageReaders(words, title) {
  const el = h("span", {});
  showComposerReaders(el, null, words, words, { isOnly: true, title });
  return el;
}

// readerMenu is a Reader menu, of ID id: whether everyone reads the message, as the words and the note of everyone say, or, with
// isOnly, those named alone, who are chips, a readerName each, over field, which finds more, and list, those it found. pick
// hears which of the two is picked.
export function readerMenu(id, { everyone, isOnly, chips, field, list, pick }) {
  const names = h("div", { class: "reader-menu-names", hidden: !isOnly }, chips, field, list);
  chips.className = "reader-menu-chosen";
  const choice = (words, note, isChecked, value) => h("label", { class: "reader-menu-choice" }, radio({ name: id + "-reads", checked: isChecked, onchange: () => { names.hidden = !value; pick(value); } }), h("span", {}, h("strong", {}, words), h("span", {}, note)));
  return h("div", { class: "reader-menu", role: "dialog", "aria-label": "Who reads this message", tabindex: "-1" }, h("p", { class: "reader-menu-heading" }, "Who reads this message"),
    choice(everyone.words, everyone.note, !isOnly, false), choice("Only those I name", "Nobody else sees that it exists, owners included.", isOnly, true), names, h("p", { class: "reader-menu-note" }, "You can’t change this once it is posted."));
}
export const readerName = (face, name, remove) => h("span", { class: "reader-menu-name" }, face, h("span", {}, name), iconButton("x", "Remove " + name, { size: 24, onclick: remove }));

// showWarning warns before the text of form, a cardComposer, in words, with action, the button that settles it, if any; without
// words it warns of nothing.
export function showWarning(form, words, action = null) {
  const shown = form.querySelector(".composer-warning");
  if (!words) return shown?.remove();
  const el = h("div", { class: "composer-warning", role: "status" }, icon("circle-alert"), h("p", {}, words), action);
  if (shown) shown.replaceWith(el);
  else form.prepend(el);
}

// showAsked shows before form's text the agent that its message asks, by name, whose × calls clear; without a name, that
// it asks nobody. In the Ask bar the name takes from the words' width, so they are fitted again. A cardComposer also says
// what comes of it.
export function showAsked(form, name, clear) {
  form.querySelector(".composer-asked")?.remove();
  if (name && form.classList.contains("composer-card")) {
    form.querySelector(".composer-field").before(h("div", { class: "composer-asked composer-asked-card" },
      h("span", { class: "composer-asked-agent" }, icon("sparkles"), h("span", {}, "Asks " + name), iconButton("x", "Ask nobody", { size: 24, onclick: clear })), h("span", {}, "It answers here, in your name.")));
  } else if (name) form.querySelector(".composer-field").before(h("div", { class: "composer-asked" }, h("span", { class: "composer-asked-agent" }, icon("sparkles"), h("span", {}, name), iconButton("x", "Ask nobody", { size: 24, onclick: clear }))));
  fitText(form.querySelector(".composer-text"));
}

// composerNote stands in a Composer's place for a reader who may not write, and says who may.
export const composerNote = (words) => h("p", { class: "composer-note" }, icon("lock"), h("span", {}, words));
// composerCardNote is the same in a cardComposer's place, and for a visitor, whom action, a button, lets in.
export const composerCardNote = (words, action = null) => h("div", { class: "composer-card-note" + (action ? " composer-card-note-in" : "") }, icon(action ? "message-square" : "lock"), h("p", {}, words), action);

// askMenu is an Ask menu, which lib/menu.js or lib/mentionmenu.js opens over its composer, as wide as it: under each Menu
// heading (lib/ui/overlay.js) an askMenuRow for each agent or person, whose attributes say its role, an item of a menu
// unless it is an option of a list; or an askMenuNote, where there is none. An askMenuNobody after them sends to no agent.
// isWide is for one over the Ask bar (lib/ui/askbar.js), wider than a conversation is.
export const askMenu = (name, rows, { isWide = false, class: layoutClass, ...attrs } = {}) =>
  h("div", { class: ["ask-menu", isWide && "ask-menu-wide", layoutClass].filter(Boolean).join(" "), role: "menu", "aria-label": name, tabindex: "-1", ...attrs }, rows);
export const askMenuRow = (face, name, note, attrs = {}) => h(attrs.role === "option" ? "div" : "button", { class: "ask-menu-row", ...(attrs.role === "option" ? {} : { type: "button", role: "menuitem" }), ...attrs },
  face, h("span", { class: "ask-menu-words" }, h("strong", {}, name), note ? h("span", {}, note) : null));
export const askMenuNobody = (words, note, attrs) => askMenuRow(h("span", { class: "ask-menu-nobody" }, icon("message-square")), words, note, attrs);
export const askMenuNote = (words) => h("p", { class: "ask-menu-note" }, words);

// conversationFrame is a Conversation, in the room of whatever holds it: notices on how it stands, then its messages, which
// scroll, over foot, its composer or what stands in its place. conversationMessages holds the threads
// (conversationThreads), the oldest first, or conversationEmpty, an Empty state, until there is one.
export const conversationFrame = (notices, messages, foot) => h("div", { class: "conversation" }, h("div", { class: "conversation-notices" }, notices), messages, foot ? h("div", { class: "conversation-foot" }, foot) : null);
export const conversationMessages = (...parts) => h("div", { class: "conversation-messages" }, parts);
export const conversationThreads = () => h("div", { class: "conversation-threads" });
export const conversationEmpty = (state) => h("div", { class: "conversation-empty" }, state);

// threadRow is a Thread row, one thread of a list of them, a link to it: its title, words, what was said last in it, unless
// the title says it all, who takes part, and when it was last written in, a time. isCurrent is whether the thread shows.
export const threadRow = ({ title, words = "", isResolved = false, people, when, isCurrent = false, ...attrs }) => h("a", { class: "thread-row", "aria-current": isCurrent ? "true" : null, ...attrs },
  h("span", { class: "thread-row-title" }, title), words ? h("span", { class: "thread-row-words" }, words) : null,
  h("span", { class: "thread-row-foot" }, isResolved ? resolvedWord() : null, h("span", { class: "thread-row-people" }, people), when));
const resolvedWord = (attrs) => statusWord("success", "circle-check", "Resolved", { size: "s", ...attrs });

// threadList is a Thread list, a conversation's threads beside the one that shows: how many, in words, with start, the
// button that starts one, then rows, an item for each (threadItem), more, the button that reads older ones, and note,
// words on where else its viewer writes, if any.
export const threadList = (count, start, rows, more, note = null) => h("nav", { class: "thread-list", "aria-label": "Threads" }, h("div", { class: "thread-list-head" }, count, start), rows, more,
  note ? h("p", { class: "thread-list-note" }, note) : null);
export const threadCount = () => h("p", { class: "thread-list-count" });
export const threadRows = () => h("ul", { class: "thread-list-rows" });
export const threadItem = () => h("li", {});

// openThread is an Open thread, the card that shows one thread whole: its header (openThreadHeader), if it has one, then
// its body, and at its foot, which stays in the window, its composer.
export const openThread = (header, body, foot) => h("section", { class: "open-thread" }, header, h("div", { class: "open-thread-body" }, body), foot);
export const openThreadFoot = () => h("div", { class: "open-thread-foot" });
// openThreadHeader says what the thread is about, who takes part, and how it was resolved, in resolved, over what the
// viewer may do with it. back is the link to the list on a phone, which shows one of the two at a time.
export const openThreadHeader = ({ back, title, people = "", resolved = null, action = null }) => h("header", { class: "open-thread-header" }, back,
  h("h2", { class: "open-thread-title", tabindex: "-1" }, title), resolved ? resolvedWord({ title: resolved }) : null, people ? h("span", { class: "open-thread-people" }, people) : null, action);

// conversationHeading is a Conversation page's heading: places, the switch between conversations, over line, its Hero.
export const conversationHeading = (places, line) => h("div", { class: "conversation-heading" }, places, line);

// conversationColumns is a Conversation page's own arrangement: notices on how the conversation stands, then the list of its
// threads beside the one that shows. showsThread says which of them a phone shows (showOnPhone).
export const conversationColumns = (notices, list, card) => h("div", { class: "conversation-columns" }, h("div", { class: "conversation-columns-notices" }, notices), list, card);
export const showOnPhone = (columns, showsThread) => columns.classList.toggle("conversation-columns-thread", showsThread);
