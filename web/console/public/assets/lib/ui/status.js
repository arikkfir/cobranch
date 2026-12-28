// How a status shows, as B's components draw it (components.css): a status word in rows and lists, a pill beside a
// title. Every page draws them here, so a change to their markup is one change. A tone is one of the status language's:
// neutral, info, success, warning, danger or ai, and inverse for a pill alone.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// statusWord is a Badge/Quiet: word after a dot in tone, for where a pill would shout; title says more under the
// pointer.
export const statusWord = (tone, word, title) => h("span", { class: "badge-quiet tone-" + tone, title: title || null }, word);

// pill is a Badge: word after its icon, on tone's tint; title says more under the pointer.
export const pill = (tone, glyph, word, title) => h("span", { class: "badge tone-" + tone, title: title || null }, icon(glyph), word);
