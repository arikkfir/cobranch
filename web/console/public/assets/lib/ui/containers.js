// What holds a page's words and its lists, as Figma's Components page draws it (ui/containers.css): a Notice over what it
// is about, and an Empty state or a card's note in place of what isn't there. Every page draws them here, so a change to
// their markup is one change.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// noticeGlyphs are the icon each tone of a Notice shows.
const noticeGlyphs = { neutral: "lightbulb", info: "info", success: "circle-check", warning: "triangle-alert", danger: "circle-x", ai: "sparkles" };

// notice is a Notice in tone, neutral, info, success, warning, danger, or ai, for what an agent says or asks: its icon, an
// optional title over the text, and actions at its end. A danger one interrupts whoever listens; the others wait.
export const notice = (tone, title, text, ...actions) => noticeWith({ tone, title, text }, ...actions);

// noticeWith is a notice led by lead in place of its tone's icon, another icon or the avatar of who it is about, and
// with beneath, such as its buttons, an error's own words or a form, under the text.
export const noticeWith = ({ tone, lead = icon(noticeGlyphs[tone]), title, text, beneath }, ...actions) => h("div", { class: "notice notice-" + tone, role: tone === "danger" ? "alert" : "status" },
  lead, h("div", { class: "notice-text" }, title ? h("span", { class: "notice-title" }, title) : null, text ? h("p", {}, text) : null,
    beneath ? h("div", { class: "notice-beneath" }, beneath) : null), actions);

// failure is a danger notice, hidden until fail(err) shows what went wrong, which it then does until the page draws again;
// a warning instead for an error whose tone says so, such as a refusal that asks to confirm.
export function failure() {
  const el = notice("danger");
  el.hidden = true;
  return { el, fail: (err) => {
    const shown = notice(err.tone === "warning" ? "warning" : "danger", null, err.message);
    el.className = shown.className;
    el.setAttribute("role", shown.getAttribute("role"));
    el.replaceChildren(...shown.children);
    el.hidden = false;
  } };
}

// emptyState is an Empty state, for a list or a page with nothing to show: its icon in a sunken circle, a title, text on
// what would fill it, and the action that does, if any. titleTag is h1 where it stands for the whole page.
export const emptyState = (glyph, title, text, action, titleTag = "h2") => h("div", { class: "empty" }, h("div", { class: "empty-icon" }, icon(glyph)),
  h(titleTag, { class: "empty-title" }, title), h("p", { class: "empty-description" }, text), action);

// cardNote is the muted line a card shows in place of what it would list, or under it; className sets it apart where
// a card spaces it otherwise.
export const cardNote = (content, className) => h("p", { class: "card-body card-note" + (className ? " " + className : "") }, content);
