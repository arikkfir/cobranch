// The pane (App/Conversation pane), where a conversation shows whose subject has no other place yet: on the right of the
// page, as high as the window. It follows the page, or stays on a subject that the viewer pins it to. This is what the
// pane alone has, its header and its pin; lib/conversationhost.js shows the conversation in it.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { iconButton } from "./ui/actions.js";
import { menuButton, menuItem } from "./ui/overlay.js";

// pinnedSubject is the subject the pane stays on while the viewer moves between pages, null while it follows them.
export let pinnedSubject = null;
export const pinTo = (subject) => { pinnedSubject = subject; };

// modes are what the header's mode menu switches between.
const modes = { following: ["Following", "The conversation follows the page."], pinned: ["Pinned", "The conversation stays while you move to other pages."] };

// paneHeader is the pane's header: Conversation, or the agent that every message there asks, then its subject's title,
// the mode it is in (unless the subject may not be pinned, as a visitor's, whose other pages have no pane) and, while it
// lies over the content, the button that closes it; then who sees it. pin hears whether the viewer pins it.
export function paneHeader(s, { isPinned, pin, close }) {
  const [word, title] = modes[isPinned ? "pinned" : "following"];
  const button = h("button", { class: "app-pane-mode", type: "button", title }, isPinned ? icon("pin") : null, h("span", {}, word), icon("chevron-down"));
  const mode = menuButton(button, () => Object.entries(modes).map(([m, [word, title]]) => menuItem(word, { glyph: m === "pinned" ? "pin" : "message-square", checked: isPinned === (m === "pinned"), title, onclick: () => pin(m === "pinned") })),
    { name: "What the conversation follows", align: "end" });
  return h("header", { class: "app-pane-header" },
    h("div", { class: "app-pane-title" }, h("strong", {}, s.asks ? s.title : "Conversation"),
      s.title && !s.asks ? h(s.code ? "code" : "span", { class: "app-pane-subject" }, s.title) : null, s.pin === false ? null : mode,
      iconButton("x", "Close the conversation", { class: "app-pane-close", title: "Close", onclick: close })),
    h("p", { class: "app-pane-scope" }, s.scope || ""));
}
