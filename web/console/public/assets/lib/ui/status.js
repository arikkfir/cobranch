// How a thing stands and what it is, as Figma's Components page draws them (ui/status-and-people.css): a Pill, a Status
// word, a Status icon, a Status disc, a Code chip and a Key. Every page draws them here, so a change to their markup is
// one change. A tone is one of the status language's: neutral, info, success, warning, danger, ai, which is agents' alone,
// or merged, which is final. The attributes a builder takes are its element's own, such as title, and class for what its
// page's layout says of it.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// spoken is an element of classes that says something: a link where its attributes hold an href, a button where they
// hold an onclick or it opens a menu, and words alone otherwise.
function spoken(classes, { class: layoutClass, ...attrs }, ...children) {
  const tag = attrs.href ? "a" : attrs.onclick || attrs["aria-haspopup"] ? "button" : "span";
  return h(tag, { class: layoutClass ? classes + " " + layoutClass : classes, ...(tag === "button" ? { type: "button" } : {}), ...attrs }, ...children);
}

// pill is a Pill, a status or a label: its content, words or elements, on the tint of tone, after the icon glyph names,
// if any. tone may also be quiet, for a label on the page's own ground.
export const pill = (content, { tone = "neutral", glyph, ...attrs } = {}) => spoken(`pill pill-${tone}`, attrs, glyph ? icon(glyph) : null, content);

// statusWord is a Status word: how a thing stands in a row or a line of facts, by an icon, a word and a colour. size is
// m, or s among captions. In a row whose Status disc has the icon already, it has no glyph, and is heavier.
export const statusWord = (tone, glyph, word, { size = "m", ...attrs } = {}) =>
  spoken(`status-word status-word-${glyph ? size : "alone"} status-word-${tone}`, attrs, glyph ? icon(glyph) : null, word);

// statusIcon is a Status icon: how an issue or a branch stands, by an icon before its name, whose word shows under the
// pointer and is its accessible name. In amber, too faint to stand alone, the word stands beside it. Without a word, or
// without a glyph, whose room it then keeps, it says nothing. size is 16, or 14 within a text.
export function statusIcon(tone, glyph, word, { size = 16, ...attrs } = {}) {
  const worded = tone === "warning" && word;
  return spoken(`status-icon status-icon-${size} status-icon-${tone}`, attrs, glyph ? icon(glyph, worded ? null : word) : null,
    worded ? h("span", { class: "status-icon-word" }, word) : null);
}

// statusDisc is a Status disc: the icon glyph names in a circle of tone, at the head of a row whose words say what it
// means. size is 24, 32, 40 or 64.
export const statusDisc = (tone, glyph, { size = 32, ...attrs } = {}) => spoken(`status-disc status-disc-${size} status-disc-${tone}`, attrs, icon(glyph));

// codeChip is a Code chip: the name of a branch, a file, a commit or a key.
export const codeChip = (name, { class: layoutClass, ...attrs } = {}) => h("code", { class: "code-chip" + (layoutClass ? " " + layoutClass : ""), ...attrs }, name);

// key is a Key: a keyboard shortcut, such as ⌘K.
export const key = (keys, { class: layoutClass, ...attrs } = {}) => h("kbd", { class: "key" + (layoutClass ? " " + layoutClass : ""), ...attrs }, keys);
