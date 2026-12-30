// What a commit changes, as its page draws it (pages/repo/commit.js): how many files, beside what its viewer chose of how
// their lines show, over a card of each file's change (lib/filechange.js), which they fold to its header, as this browser
// keeps for the commit.

import { api } from "./api.js";
import { keptChoice } from "./choice.js";
import { leftOut, onlyWhitespace, unreadChanges } from "./diff.js";
import { h } from "./dom.js";
import { fileChanges, layoutSwitch } from "./filechange.js";
import { foldedFiles } from "./folds.js";
import { plural } from "./format.js";
import { setOpener } from "./place.js";
import { iconButton, setIcon } from "./ui/actions.js";
import { diffStat, foldDiffCard, markInside } from "./ui/code.js";
import { emptyCard, sectionTitle } from "./ui/containers.js";
import { checkbox, option } from "./ui/forms.js";
import { chosenWhitespace, whitespaceURL } from "./whitespace.js";

// foldsKeyPrefix starts the key under which this browser keeps the files that its viewer folded on a commit's page, before
// the commit's API path, which names its organization, its repository and its SHA.
const foldsKeyPrefix = "cobranch.diff.folded:";

// insideKey is where this browser keeps whether its viewer has the changes inside a line marked: "hide" while they don't.
const insideKey = "cobranch.diff.inside";

// commitChanges reads what the commit of sha changes in the repository at path, and answers the section that shows it. A
// choice of its viewer's shows at once, but for Hide whitespace, which reads the changes again.
export async function commitChanges({ path, at }, sha) {
  const commitPath = path + "/commits/" + sha, folds = foldedFiles(foldsKeyPrefix + commitPath), whitespace = chosenWhitespace(), inside = keptChoice(insideKey, "hide", "show");
  const cards = h("div", { class: "diff-cards" }), head = h("div", { class: "commit-changes-head" }), el = h("section", { class: "commit-changes", "aria-label": "Its changes" });
  let drawCards = () => {};
  const layout = layoutSwitch(() => drawCards());
  const insideBox = checkbox({ checked: !inside.on(), onchange: () => { inside.set(!insideBox.checked); markInside(cards, insideBox.checked); } });
  markInside(cards, insideBox.checked);
  const whitespaceBox = checkbox({ checked: whitespace.ignored(), onchange: () => setWhitespace(whitespaceBox.checked) });
  const insideOption = option(insideBox, "Changes inside a line"), whitespaceOption = option(whitespaceBox, "Hide whitespace");

  // setWhitespace hides changes of whitespace alone, or shows them again, the box held until they are read.
  const setWhitespace = async (on) => {
    const isFocused = document.activeElement === whitespaceBox;
    whitespaceBox.disabled = true;
    whitespace.set(on);
    whitespaceBox.checked = on;
    await read();
    whitespaceBox.disabled = false;
    if (isFocused && whitespaceBox.isConnected) whitespaceBox.focus({ preventScroll: true });
  };
  const show = (d) => {
    const changes = fileChanges({ repo: path, at, d });
    drawCards = () => cards.replaceChildren(...d.files.map((f, i) => foldableCard(f, changes.card(i, { layout: layout.shown() }), folds)));
    drawCards();
    head.replaceChildren(sectionTitle(plural(d.files.length + d.filesLeftOut, "file") + " changed"), diffStat(d.additions, d.deletions),
      h("div", { class: "commit-changes-choices" }, insideOption, whitespaceOption, layout.el));
    el.replaceChildren(...[head, cards, leftOut(d)].filter(Boolean));
  };
  const read = async () => {
    try {
      const d = await api("GET", whitespaceURL(commitPath + "/diff", whitespace.ignored()));
      if (d.files.length) show(d);
      else el.replaceChildren(whitespace.ignored() ? onlyWhitespace("this commit", () => setWhitespace(false))
        : emptyCard("file-code", "It changes no file", "What it brought is in the commits it merged, or it only carries a message."));
    } catch (err) {
      // Changes that can't be read without those of whitespace alone may be readable with them.
      if (whitespace.ignored()) head.replaceChildren(h("div", { class: "commit-changes-choices" }, whitespaceOption));
      el.replaceChildren(...[whitespace.ignored() ? head : null, unreadChanges(err, read)].filter(Boolean));
    }
  };
  await read();
  return el;
}

// foldableCard is the card of file f's change, whose header starts with Collapse: it folds the card to its header, or opens
// it again, and keeps which in folds. A link to the file opens it as a press does.
function foldableCard(f, { el, header }, folds) {
  const fold = (on) => {
    folds.set(f.path, on);
    paint();
  };
  const button = iconButton("chevron-down", "Collapse " + f.path, { onclick: () => fold(!folds.has(f.path)) });
  const paint = () => {
    const isFolded = folds.has(f.path), word = isFolded ? "Expand" : "Collapse";
    foldDiffCard(el, isFolded);
    button.setAttribute("aria-expanded", String(!isFolded));
    setIcon(button, isFolded ? "chevron-right" : "chevron-down", word + " " + f.path, word);
  };
  paint();
  setOpener(el, () => fold(false));
  header.firstChild.prepend(button);
  return el;
}
