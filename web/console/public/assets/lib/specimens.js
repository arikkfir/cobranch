// What the families' specimens on /help/components share (lib/codespecimens.js, lib/conversationspecimens.js).

import { h } from "./dom.js";

// states are a component's states: each a name, then what the component's builder draws in it.
export const states = (...drawn) => h("div", { class: "specimens-states" }, drawn.map(([name, ...specimen]) => [h("span", { class: "specimens-head" }, name), h("div", {}, specimen)]));
