// What holds a page's words and its lists, as Figma's Components page draws it (ui/containers.css): a Notice over what it
// is about, an Empty state or a card's note in place of what isn't there, the headers of a page and of its sections, and
// the Panel of a page that stands alone. Every page draws them here, so a change to their markup is one change.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// pageTitle is the title of a page, its one h1; code sets a branch's name in code type.
export const pageTitle = (content, { code = false } = {}) => h("h1", { class: "page-header-title" + (code ? " page-header-code" : "") }, content);

// pageHeader is a Page header, the top of a page's content: its title, a line on what the page holds, and its actions at
// the end, primary last. lead is the avatar of whom the page is about, before an icon that stands ahead of the title, and
// mark what stands after it, such as a Pill. With cut, a description longer than its line is cut, and its whole is its
// tooltip.
export function pageHeader({ lead, before, title, code, mark, description, cut = false, actions }) {
  const words = description ? h("p", { class: "page-header-description" + (cut ? " page-header-cut" : "") }, description) : null;
  if (cut) words.setAttribute("title", words.textContent);
  return h("header", { class: "page-header" + (lead ? " page-header-led" : "") }, lead, h("div", { class: "page-header-text" }, h("div", { class: "page-header-line" }, before, pageTitle(title, { code }), mark), words),
    actions ? h("div", { class: "page-header-actions" }, actions) : null);
}

// sectionTitle is the title of a section of a page, an h2, whose id names what the title labels.
export const sectionTitle = (content, attrs) => h("h2", { class: "section-header-title", ...attrs }, content);

// sectionHeader is a Section header: what the cards under it have in common, a line on them, and their actions at the end.
export const sectionHeader = (title, description, ...actions) => h("header", { class: "section-header" },
  h("div", { class: "section-header-text" }, sectionTitle(title), description ? h("p", { class: "section-header-description" }, description) : null),
  actions.some(Boolean) ? h("div", { class: "section-header-actions" }, actions) : null);

// panel is a Panel, the main of a page without a shell around it, such as signing in: lead, such as the logo, over the
// page's title and a text under it, then what the page asks.
export const panel = ({ lead, title, text }, ...body) => h("main", { class: "panel" }, lead,
  h("div", { class: "panel-text" }, h("h1", { class: "panel-title" }, title), text ? h("p", {}, text) : null), body);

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
