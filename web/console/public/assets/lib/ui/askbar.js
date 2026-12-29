// The Ask bar, as the section Getting around of Figma's Components page draws it (ui/askbar.css): the composer at the
// foot of every page, the mark that says who reads what is written there, and the round button that opens it on a phone.
// They draw what they are given and know no page: whose words the bar takes, and where they go, is lib/askbar.js's.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { iconButton } from "./actions.js";
import { notice } from "./containers.js";

let markCount = 0; // the marks drawn so far, which gives each an ID of its own

// askBarMark is an Ask bar mark, for a subject's readers (lib/chat.js): everyone who reads thing, or the viewer alone.
// The name of what it is about is cut where there is no room for it, and who reads never is.
export const askBarMark = ({ thing, name, words }) => h("span", { class: "ask-bar-mark", id: "ask-bar-mark-" + ++markCount }, icon(thing ? "users" : "lock"),
  name ? [h("code", { class: "ask-bar-mark-name" }, name), " "] : null, h("span", { class: "ask-bar-mark-readers" }, words));

// askBar is an Ask bar around form, a Composer (lib/ui/conversation.js), whose text it describes by the mark of readers.
// isAsking is whether an agent may be asked there, which its sparkles say; without them it writes to people alone. close
// takes a narrow one away, which stands over a phone's page, and class is the page's own layout class.
export function askBar(form, { readers, isAsking, close, class: layoutClass }) {
  const mark = askBarMark(readers);
  form.setAttribute("aria-label", "Ask bar");
  form.querySelector("textarea").setAttribute("aria-describedby", mark.id);
  form.prepend(h("div", { class: "ask-bar-lead" + (isAsking ? " ask-bar-lead-agent" : "") }, icon(isAsking ? "sparkles" : "message-square"), mark),
    iconButton("x", "Close", { size: 32, class: "ask-bar-close", onclick: close }));
  return h("div", { class: "ask-bar" + (layoutClass ? " " + layoutClass : "") }, form);
}

// askBarNotice stands over an Ask bar, or in its place, and says what failed, until its × calls close.
export const askBarNotice = (words, close) => h("div", { class: "ask-bar-notice" }, notice("danger", null, words, iconButton("x", "Dismiss", { onclick: close })));

// askButton is an Ask button, the round one beside a phone's bar of places.
export const askButton = (attrs) => h("button", { class: "ask-button", type: "button", "aria-label": "Ask", title: "Ask", ...attrs }, icon("sparkles"));
