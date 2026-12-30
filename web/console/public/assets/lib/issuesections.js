// The sections of an issue's page, under its description (Figma "Issue"): its relations (lib/issuerelations.js), its files
// (lib/issuefiles.js) and what happened to it (lib/issueevents.js), each of which the side panel has in a section of its own.

import { h } from "./dom.js";
import { sectionTitle } from "./ui/containers.js";

// issueSection is a section of an issue's page: its title, with meta, a few quiet words such as how many things it holds, and
// action, the button at its end, over content.
export const issueSection = ({ title, meta, action }, ...content) => h("section", { class: "issue-section" },
  h("header", { class: "issue-section-head" }, sectionTitle(title), meta ? h("span", { class: "issue-section-meta" }, meta) : null, action ? h("div", { class: "issue-section-action" }, action) : null), content);

// sectionNote is what a section says in its rows' place while it has none.
export const sectionNote = (words) => h("p", { class: "issue-section-note" }, words);
