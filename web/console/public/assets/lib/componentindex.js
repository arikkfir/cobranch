// The index of the Console's components on both pages of Help (pages/help.js): each by its name in the Figma file, under
// its family, as a link to the section of /help/components that draws it.

import { h } from "./dom.js";
import { revealInPart } from "./scroll.js";
import { base } from "./state.js";
import { sideSection } from "./ui/containers.js";
import { searchField } from "./ui/forms.js";

// componentIndex is the index of families, each { name, sections } with lib/specimens.js section's: search, the Search
// field that keeps the components whose name or code holds the words typed, words at first, list, those it keeps, and
// markSection, which marks the names that a section of the page draws as the ones its reader is at. noneFound draws what
// the list says once no component goes by the words, onSearch hears them, and linkAttrs go on every link.
export function componentIndex(families, { words = "", noneFound, onSearch = () => {}, linkAttrs = {} }) {
  const groups = families.map(({ name, sections }) => {
    const lines = sections.flatMap(({ id, names }) => names.map(([component, code]) => {
      const link = h("a", { class: "component-name", href: base + "help/components#" + id, ...linkAttrs }, component);
      return { sectionID: id, searched: (component + " " + code).toLowerCase(), link, el: h("li", {}, link) };
    }));
    return { lines, el: h("div", { class: "component-family" }, sideSection({ title: name }, h("ul", { class: "component-names" }, lines.map(({ el }) => el)))) };
  });
  const lines = groups.flatMap((group) => group.lines);
  const index = h("div", { class: "component-index" }, groups.map(({ el }) => el));
  const list = h("div", { class: "component-list" });
  const show = (typed) => {
    for (const line of lines) line.el.hidden = !line.searched.includes(typed.toLowerCase());
    for (const group of groups) group.el.hidden = group.lines.every(({ el }) => el.hidden);
    list.replaceChildren(lines.every(({ el }) => el.hidden) ? noneFound(typed) : index);
  };
  show(words);
  return {
    search: searchField("Find a component", (typed) => { show(typed); onSearch(typed); }, { value: words, size: "m", class: "component-search" }),
    list,
    markSection(sectionID) {
      for (const { sectionID: id, link } of lines) {
        if (id === sectionID) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      }
      const first = lines.find((line) => line.sectionID === sectionID && !line.el.hidden);
      if (first?.link.isConnected) revealInPart(first.link, "nearest");
    },
  };
}
