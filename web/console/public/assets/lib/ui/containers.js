// What holds a page's words where it has something to say or nothing to list, as B's components draw it
// (components.css): a banner over what it is about, and an Empty state or a card's note in place of what isn't there.
// Every page draws them here, so a change to their markup is one change.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// The icon each banner's tone shows.
const glyphs = { info: "info", success: "circle-check", warning: "triangle-alert", danger: "circle-x" };

// banner is a Banner in tone (info, success, warning or danger): its icon, an optional title over the text, and
// actions at its end.
export const banner = (tone, title, text, ...actions) => bannerLedBy(icon(glyphs[tone]), tone, title, text, ...actions);

// bannerLedBy is a banner led by lead in place of its tone's icon: another icon, or the avatar of who it is about.
export const bannerLedBy = (lead, tone, title, text, ...actions) => h("div", { class: "banner banner-" + tone, role: tone === "danger" ? "alert" : "status" },
  lead, h("div", { class: "banner-text" }, title ? h("span", { class: "banner-title" }, title) : null, text ? h("p", {}, text) : null), actions);

// plainBanner is a Banner of text alone, on what went wrong, for where one with an icon would crowd a conversation or a
// card; without text it is hidden, until its page sets some.
export const plainBanner = (text) => h("p", { class: "banner banner-danger banner-plain", hidden: !text }, text);

// failure is a danger banner, hidden until fail(err) shows what went wrong, which it then does until the page draws again;
// a warning instead for an error whose tone says so, such as a refusal that asks to confirm.
export function failure() {
  const el = banner("danger");
  el.hidden = true;
  return { el, fail: (err) => {
    const shown = banner(err.tone === "warning" ? "warning" : "danger", null, err.message);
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
