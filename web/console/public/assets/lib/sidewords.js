// A few words that stand at a row's end, and that a phone, which has no room for them there, shows after the row's meta.

import { h } from "./dom.js";
import { rowAside } from "./ui/containers.js";

// sideWords are words, such as "Acted 2 minutes ago", beside meta, a row's own: aside, which stands at its end, and meta, which
// ends in them on a phone (sidewords.css).
export const sideWords = (meta, words) => ({ aside: rowAside(words, { class: "side-words" }), meta: [meta, h("span", { class: "side-words-phone" }, " · " + words.charAt(0).toLowerCase() + words.slice(1))] });
