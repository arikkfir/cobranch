// What holds a page's words where it has something to say or nothing to list, as B's components draw it
// (components.css): a banner over what it is about. Every page draws them here, so a change to their markup is one
// change.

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
