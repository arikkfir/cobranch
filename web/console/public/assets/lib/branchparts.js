// What the parts of a branch's page share (lib/branch.js): a part's title, with how it stands beside it, words with links
// in them, a text that shows its first paragraph until it is unfolded, and what several parts read.

import { api } from "./api.js";
import { linkDialog } from "./branchissues.js";
import { messageNodes } from "./chat.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { readTagged } from "./live.js";
import { writtenFrame } from "./markdown.js";
import { arrival } from "./place.js";
import { base } from "./state.js";
import { ghostButton, link, showBusy, showReady } from "./ui/actions.js";
import { sectionTitle } from "./ui/containers.js";

// branchPart is a part of the page: its title, with note, how it stands, beside it, and tool, what can be done with all of
// it, at the end; then what it holds.
export const branchPart = (title, { note, tool } = {}, ...content) => h("section", { class: "branch-part" },
  h("header", { class: "branch-part-head" }, sectionTitle(title), note?.length ? h("p", { class: "branch-part-note" }, note) : null, tool ? h("div", { class: "branch-part-tool" }, tool) : null), content);

// partNote is a paragraph in place of what a part would hold, or under it.
export const partNote = (...words) => h("p", { class: "branch-note" }, words);

// sentenceAction is an action that a sentence's words name, such as link one.
export const sentenceAction = (words, act) => link(words, "#", { inSentence: true, onclick: (e) => { e.preventDefault(); act(); } });

// reviewTaskLink links an agent's review task.
const reviewTaskLink = (org, { taskNumber }) => link("task #" + taskNumber, base + org.slug + "/tasks/" + taskNumber, { inSentence: true, "data-nav": "" });

// said are parts of the page's sentences about b (lib/sentences/branch.js) as the page shows them: { code } in code, and
// { words, opens } as the link, or the action, that opens what they name.
export const said = (ctx, b, parts) => [parts].flat().map((part) => {
  if (part.code !== undefined) return h("code", {}, part.code);
  if (part.words === undefined) return part;
  if (part.opens === "issue") return sentenceAction(part.words, () => linkDialog(ctx, b));
  return part.opens === "task" ? reviewTaskLink(ctx.org, { taskNumber: part.number }) : link(part.words, ctx.at.run(part.number), { inSentence: true, "data-nav": "" });
});

// openTexts are the keys of what the viewer unfolded since the page's arrival (lib/place.js), which stays so while the page is
// drawn again.
let openTexts = { arrival: null, keys: new Set() };
const isUnfolded = (key) => openTexts.arrival === arrival && openTexts.keys.has(key);
function keepUnfolded(key, isOpen) {
  if (openTexts.arrival !== arrival) openTexts = { arrival, keys: new Set() };
  openTexts.keys[isOpen ? "add" : "delete"](key);
}

// foldedText is the text that html renders, by its first paragraph, which a button unfolds to the whole, where there is more;
// key names it among the page's. actions are what can be done with the whole.
export function foldedText(key, html, ...actions) {
  const nodes = messageNodes(html), isBlank = (node) => node.nodeType === Node.TEXT_NODE && !node.data.trim();
  const first = nodes.find((node) => node.tagName === "P") ?? nodes.find((node) => node.textContent.trim());
  const isWhole = nodes.every((node) => node === first || isBlank(node));
  const lead = h("p", { class: "branch-text-lead" }, first?.tagName === "P" ? [...first.childNodes] : first?.textContent);
  if (isWhole) return lead;
  const el = h("div", { class: "branch-text" });
  const paint = (isOpen) => {
    const fold = ghostButton(isOpen ? "Show less" : "Read all of it", { size: "xs", glyph: isOpen ? "chevron-down" : "chevron-right", "aria-expanded": String(isOpen), onclick: () => {
      keepUnfolded(key, !isOpen);
      paint(!isOpen);
      el.querySelector("[aria-expanded]").focus({ preventScroll: true });
    } });
    el.replaceChildren(isOpen ? writtenFrame(html, { onCanvas: true }) : lead, h("div", { class: "branch-text-foot" }, fold, isOpen ? actions : null));
  };
  paint(isUnfolded(key));
  return el;
}

// foldOf is a button, called words, that unfolds what load answers under itself, read as it opens first, and folds it again.
export function foldOf(words, load, fail) {
  const held = h("div", { class: "branch-fold-held", hidden: true });
  const button = ghostButton(words, { glyph: "chevron-right", "aria-expanded": "false", onclick: async () => {
    if (!held.firstChild) {
      showBusy(button);
      try {
        held.append(...(await load()).filter(Boolean));
      } catch (err) {
        return fail(err);
      } finally {
        showReady(button);
      }
    }
    held.hidden = !held.hidden;
    button.setAttribute("aria-expanded", String(!held.hidden));
    button.firstChild.replaceWith(icon(held.hidden ? "chevron-right" : "chevron-down"));
  } });
  return h("div", { class: "branch-fold" }, button, held);
}

// branchReads are what several parts of b's page read, each once, when the first of them asks: commit, b's head, with who
// pushed it, and as what it landed on its base; previews and lives, the environments of b and of its base, each { path, tag,
// environments }; and failedRun, the run that had the merge queue take b out, if a run did.
export function branchReads({ path }, b) {
  const once = (read) => { let answer; return () => (answer ??= read()); };
  const environmentsOf = (name) => once(async () => {
    const environmentsPath = path + "/environments?" + new URLSearchParams({ branch: name });
    const { data, tag } = await readTagged(environmentsPath);
    return { path: environmentsPath, tag, environments: data.environments };
  });
  const ended = !b.autoMerge && b.autoMergeEnded;
  return {
    commit: once(() => api("GET", path + "/commits/" + b.head)),
    previews: environmentsOf(b.name), lives: environmentsOf(b.base ?? b.name),
    failedRun: once(async () => {
      if (ended?.reason !== "ejected" || !ended.candidate || !ended.annotation) return undefined;
      const { runs } = await api("GET", path + "/runs?" + new URLSearchParams({ sha: ended.candidate.commit, limit: "100" }));
      return runs.find((r) => r.job.displayName === ended.annotation);
    }),
  };
}
