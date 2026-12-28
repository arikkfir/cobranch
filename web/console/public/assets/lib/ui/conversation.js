// What people and agents say to each other, as the section Conversation of Figma's Components page draws it
// (ui/conversation.css): a function for each component, which every page calls in place of writing its markup. They answer
// elements and know nothing of the API: who wrote a message, what a press does and what a time says is their caller's.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { ghostButton, secondaryButton } from "./actions.js";
import { statusWord } from "./status.js";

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
const agentMark = (attrs) => h(attrs.href ? "a" : "span", { class: "message-agent", ...attrs }, icon("sparkles"), "Agent");

// message is a Message. Its author comes as lib/principal.js's principalParts answers one, an avatar and a name, with
// label, what assistive technology calls the message; when is the time it was said, and edited the words that say when
// it was edited since. agent marks an agent's (agentMark), with the attributes of its link, if any. content is its body
// (messageBody, messageDeleted or messageForm) and what goes under it. actions, what the viewer may do with it, float
// over its corner while they point at it or work in it. onLine is its size on a line of a change; markLinked marks the
// message that the page's address names.
export const message = ({ avatar, name, label, when, edited = null, agent = null, actions = [], onLine = false, ...attrs }, ...content) =>
  h("article", { class: "message" + (onLine ? " message-on-line" : ""), "aria-label": label, ...attrs }, avatar, h("div", { class: "message-words" },
    h("div", { class: "message-header" }, h("span", { class: "message-author" }, name), agent ? agentMark(agent) : null, when, edited ? h("span", { title: edited }, "edited") : null,
      actions.length ? h("span", { class: "message-actions" }, actions) : null), content));
export const markLinked = (el, linked) => el.classList.toggle("message-linked", linked);

// messageDeleted stands in the place of a deleted Message's words, and says who deleted it, and when.
export const messageDeleted = (words) => h("p", { class: "message-deleted" }, words);

// messageForm stands there while its author edits it: its text's field over its buttons, which submit sends.
export const messageForm = (field, buttons, submit) => h("form", { class: "message-form", onsubmit: submit }, field, h("div", { class: "message-form-actions" }, buttons));

// messageAsked goes under a Message that asked an agent: who, the link to the task it asked for, and how that stands.
export const messageAsked = (agent, task, state) => h("p", { class: "message-asked" }, icon("sparkles"), h("span", {}, "Asked ", agent), task, state);

// artifactCard is an Artifact card, for the artifact called title that a message brought: note is its format and who
// reads it, and href its page, for a viewer who may open it.
export const artifactCard = (title, note, href = null) => h("div", { class: "artifact-card" }, icon("file"),
  h("div", { class: "artifact-card-words" }, h("span", { class: "artifact-card-title", title }, title), h("span", { class: "artifact-card-note" }, note)),
  href ? secondaryButton("Open", { size: "xs", href, "data-nav": "", "aria-label": "Open " + title }) : null);

// answering is Answering, at a thread's end while an agent works on its answer: face is the agent's avatar.
export const answering = (face, words) => h("div", { class: "answering" }, h("span", { class: "answering-face" }, face),
  h("span", { class: "answering-dots", "aria-hidden": "true" }, h("span"), h("span"), h("span")), h("span", { class: "answering-words" }, words));

// The icon that leads a Status reply, by why nobody answers: nobody was asked, or the task ended so.
const statusGlyphs = { unasked: "info", failed: "circle-alert", cancelled: "circle-slash", succeeded: "info" };

// statusReply is a Status reply: Cobranch's own words at a thread's end, on why nobody will answer (one of statusGlyphs)
// and what to do, then when, a time, if anything happened then. Nobody said it, so it has no face.
export const statusReply = (why, words, when = null) => h("div", { class: "status-reply" + (why === "failed" ? " status-reply-failed" : "") }, icon(statusGlyphs[why]),
  h("p", { class: "status-reply-words" }, words, when ? [" ", when] : null));

// thread is a Thread, of parts: its messages (threadMessages), or the row they fold into (threadFold), its end
// (threadEnd), which holds a Status reply or Answering and reads out what comes there, and what the viewer may do
// (threadFoot). label is what assistive technology calls it, and onLine its look on a line of a change.
export const thread = ({ label, onLine = false, ...attrs }, ...parts) => h("article", { class: "thread" + (onLine ? " thread-on-line" : ""), "aria-label": label, ...attrs }, parts);
export const threadMessages = () => h("div", { class: "thread-messages" });
export const threadEnd = () => h("div", { class: "thread-end", role: "status" });
export const threadFoot = (...actions) => h("div", { class: "thread-foot" }, actions);

// threadLines are the lines of a file that a thread is on, as a link to them; threadAnchor holds them under the thread's
// first message, with whether a review opened it, and whether its branch changed them since, which note explains.
export const threadLines = (words, attrs) => h("a", { class: "thread-lines", ...attrs }, icon("file"), h("code", {}, words));
export const threadAnchor = ({ lines, inReview, outdated, note }) => h("div", { class: "thread-anchor" }, lines,
  inReview ? h("span", { title: "A comment of a review, which opened this thread." }, "From a review") : null, outdated ? statusWord("warning", "Outdated") : null,
  note ? h("p", { class: "thread-note" }, note) : null);

// threadFold is the row that a resolved thread's messages fold into, or that those of one on lines a diff doesn't show do:
// why, in words, over the lines it is on, and Show, which calls toggle, as Hide does once they are open.
export const threadFold = ({ resolved, words, lines = null, open, toggle }) => h("div", { class: "thread-fold" + (resolved ? " thread-fold-resolved" : "") }, icon(resolved ? "circle-check" : "clock"),
  h("div", { class: "thread-fold-words" }, h("span", {}, words), lines), ghostButton(open ? "Hide" : "Show", { size: "xs", "aria-expanded": String(open), onclick: toggle }));
