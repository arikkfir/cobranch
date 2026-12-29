// The pane (App/Conversation pane), where a conversation shows whose subject has no other place yet: on the right of the
// page, as high as the window. It follows the page, or stays on a subject that the viewer pins it to, in place of the
// conversations of the pages they move to. This is what the pane alone has, its pin; lib/conversationhost.js shows the
// conversation in it.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { menuButton, menuItem } from "./ui/overlay.js";

// pinnedSubject is the subject the pane stays on while the viewer moves between pages, null while it follows them.
export let pinnedSubject = null;
export const pinTo = (subject) => { pinnedSubject = subject; };

// modes are what modeMenu switches between.
const modes = { following: ["Following", "The conversation follows the page."], pinned: ["Pinned", "The conversation stays while you move to other pages."] };

// modeMenu is the button of the pane's header that says whether it isPinned, and opens the menu that changes it; pin hears
// whether the viewer pins it.
export function modeMenu(isPinned, pin) {
  const [word, title] = modes[isPinned ? "pinned" : "following"];
  const button = h("button", { class: "app-pane-mode", type: "button", title }, isPinned ? icon("pin") : null, h("span", {}, word), icon("chevron-down"));
  return menuButton(button, () => Object.entries(modes).map(([m, [word, title]]) => menuItem(word, { glyph: m === "pinned" ? "pin" : "message-square", checked: isPinned === (m === "pinned"), title, onclick: () => pin(m === "pinned") })),
    { name: "What the conversation follows", align: "end" });
}
