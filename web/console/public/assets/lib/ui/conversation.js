// What people and agents say to each other, as the section Conversation of Figma's Components page draws it
// (ui/conversation.css): a function for each component, which every page calls in place of writing its markup. They answer
// elements and know nothing of the API: who wrote a message, what a press does and what a time says is their caller's.

import { h } from "../dom.js";
import { icon } from "../icons.js";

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

// The icon that leads a Status reply, by why nobody answers: nobody was asked, or the task ended so.
const statusGlyphs = { unasked: "info", failed: "circle-alert", cancelled: "circle-slash", succeeded: "info" };

// statusReply is a Status reply: Cobranch's own words at a thread's end, on why nobody will answer (one of statusGlyphs)
// and what to do, then when, a time, if anything happened then. Nobody said it, so it has no face.
export const statusReply = (why, words, when = null) => h("div", { class: "status-reply" + (why === "failed" ? " status-reply-failed" : "") }, icon(statusGlyphs[why]),
  h("p", { class: "status-reply-words" }, words, when ? [" ", when] : null));
