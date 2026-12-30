import { askBarSpecimens } from "../lib/askbarspecimens.js";
import { logo, mark, markSmall } from "../lib/brand.js";
import { containerSpecimens } from "../lib/containerspecimens.js";
import { h } from "../lib/dom.js";
import { markCode } from "../lib/codemarks.js";
import { codeSpecimens } from "../lib/codespecimens.js";
import { componentIndex } from "../lib/componentindex.js";
import { conversationSpecimens } from "../lib/conversationspecimens.js";
import { dataSpecimens } from "../lib/dataspecimens.js";
import { icon } from "../lib/icons.js";
import { agentStateWord } from "../lib/issues.js";
import { overlaySpecimens } from "../lib/overlayspecimens.js";
import { paletteSpecimens } from "../lib/palettespecimens.js";
import { answerLine, planAsks } from "../lib/plan.js";
import { onScroll, shows, viewport } from "../lib/scroll.js";
import { shellSpecimens } from "../lib/shellspecimens.js";
import { grid, section } from "../lib/specimens.js";
import { base } from "../lib/state.js";
import { branchStatusIcon, issueStatuses, issueStatusIcon } from "../lib/statusicons.js";
import { statusSpecimens } from "../lib/statusspecimens.js";
import { subjectLine } from "../lib/subjectline.js";
import { onThemeChange, setTheme, theme, themes } from "../lib/theme.js";
import { aiButton, changeNote, chooseSegment, chooseTile, dangerButton, destructiveButton, facet, facets, filterChip, ghostButton, iconButton, inverseButton, link, linkCards, primaryButton, secondaryButton,
  segmentedControl, settingButton, settingsTiles, showBusy, softButton, tile, tiles, titleMenu, valueButton } from "../lib/ui/actions.js";
import { card, cardBody, emptyState, fact, factsOf, hero, notice, pageHeader, sectionTitle } from "../lib/ui/containers.js";
import { checkbox, clearSearch, copyField, dateField, editableWord, fieldRow, formField, groupField, option, optionsField, pickField, radio, searchField, select, selectBox, sentence, sentences, showError, showPicked, showRefusal, swatches, switchControl, textArea, textField, wordPanel } from "../lib/ui/forms.js";
import { menuGroup, menuItem, popover } from "../lib/ui/overlay.js";
import { agentAvatar } from "../lib/ui/people.js";
import { pill } from "../lib/ui/status.js";

// Help: the Console's reference pages, behind the sign-in. /help is the index of every component by its name in the Figma
// file, a family at a time, and /help/components draws them all and the brand's marks, in the file's order and under its
// names, so a reviewer holds the page beside the file's Components page, in either theme, and a designer finds which code a
// component is. A family with builders (lib/ui/) is drawn by them, in each state the file draws; the others by their classes
// alone (components.css), until their slice. What differs from Figma is a bug here or in the file. The conversation's header
// (lib/shell.css) is drawn around the page, not on it.

export const view = (rest) => ({ components: "help.components" })[rest[0]] || "help";
export const crumbs = ({ rest }) => rest[0] === "components" ? [{ label: "Help", href: base + "help" }, { label: "Components" }] : [{ label: "Help" }];

export default function show({ main, rest }) {
  if (rest[0] !== "components") return main.append(...everyName());
  holdStates();
  main.append(...components());
}

// families are the families of the Console's components, each with its sections (lib/specimens.js) of /help/components.
const families = () => [
  { name: "Brand", sections: [brand()] },
  { name: "Actions", sections: [actions()] },
  { name: "Choices and fields", sections: [choices(), options(), fields(), sentenceSpecimens()] },
  { name: "Status and people", sections: statusSpecimens() },
  { name: "Getting around", sections: [...shellSpecimens(), ...askBarSpecimens(), ...paletteSpecimens()] },
  { name: "Overlays", sections: overlaySpecimens() },
  { name: "Containers", sections: containerSpecimens() },
  { name: "Data", sections: dataSpecimens() },
  { name: "Code", sections: codeSpecimens() },
  { name: "Conversation", sections: conversationSpecimens() },
  { name: "Patterns", sections: [patterns()] },
];

// noneBy is what an index says once no component goes by words.
const noneBy = (words) => `No component goes by “${words}”`;

// everyName is /help: how many components there are, and the index of them. Its address keeps the words looked for, so Back
// from a component leads to the names that they found.
function everyName() {
  const all = families(), count = all.flatMap(({ sections }) => sections).flatMap(({ names }) => names).length;
  let typing = 0;
  const keepWords = (words) => {
    clearTimeout(typing);
    typing = setTimeout(() => { if (index.list.isConnected) history.replaceState(history.state, "", location.pathname + (words ? "?" + new URLSearchParams({ q: words }) : "")); }, 250);
  };
  const showAll = () => {
    clearSearch(index.search);
    index.search.querySelector("input").focus();
  };
  const index = componentIndex(all, { words: new URLSearchParams(location.search).get("q") || "", onSearch: keepWords, linkAttrs: { "data-nav": "" },
    noneFound: (words) => emptyState("search", noneBy(words), "It looks in the Figma file’s names and in the code’s, such as statusWord().", secondaryButton("Show all of them", { onclick: showAll })) });
  return [hero(`The Console is built from ${count} components.`, "Find one by its name, and see it in each of its states."), index.search, index.list];
}

// components is /help/components: its sections, with the index beside them, which marks the one that its reader is at.
function components() {
  const all = families();
  const index = componentIndex(all, { noneFound: (words) => h("p", { class: "muted-paragraph" }, noneBy(words) + ".") });
  const sections = all.flatMap((family) => family.sections).map(({ id, title, says, names, draw }) => h("section", { id, class: "specimens" }, sectionTitle(title), h("p", { class: "muted-paragraph" }, says),
    h("p", { class: "specimens-names" }, names.map(([component, code], i) => [i ? " · " : null, component, " ", h("code", {}, code)])), draw()));
  followReader(sections, index.markSection);
  return [pageHeader({ title: "Components", description: "Each as the Figma file draws it, in each of its states, with the code that draws it.", actions: themeSwitch() }),
    h("div", { class: "components" }, h("nav", { class: "components-index", "aria-label": "Components" }, index.search, index.list), h("div", { class: "components-sections" }, sections))];
}

// followReader has markSection, given its ID, mark the one of sections that the page's reader is at: the last to reach the
// top of what shows, where a link to it brings it (.specimens, pages/help.css), or the first. The page before it may still
// show, and scroll, until this one has drawn (lib/swap.js); once this one has left, it stops.
function followReader(sections, markSection) {
  let marked = sections[0];
  markSection(marked.id);
  const stop = onScroll(() => {
    if (!sections[0].isConnected) return stop();
    if (!shows(sections[0])) return;
    const reached = sections.findLast((el) => el.getBoundingClientRect().top <= viewport().top + 24) || sections[0];
    if (reached !== marked) markSection((marked = reached).id);
  });
}

// themeSwitch changes the theme, to compare both.
function themeSwitch() {
  const control = segmentedControl("Theme", themes.map((t) => ({ value: t, words: t[0].toUpperCase() + t.slice(1) })), theme(), (t) => setTheme(t).catch(() => {}));
  onThemeChange(() => { if (control.isConnected) chooseSegment(control, theme()); });
  return control;
}

// statusPill is a status of a set, such as branchStatuses, as a Pill.
const statusPill = (s) => pill(s.word, { tone: s.tone, glyph: s.icon });

// holdStates lets a specimen hold a state that only a pointer or the keyboard gives: the Console's own rules for the
// state then draw data-held's "hover", "pressed" and "focus" too, so a specimen shows what a person gets.
function holdStates() {
  const held = { hover: '[data-held="hover"], [data-held="pressed"]', active: '[data-held="pressed"]', "focus-visible": '[data-held="focus"]' };
  for (const rule of [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])) {
    if (!rule.selectorText || rule.selectorText.includes("data-held")) continue;
    if (/:(hover|active|focus-visible)/.test(rule.selectorText)) rule.selectorText = rule.selectorText.replace(/:(hover|active|focus-visible)/g, (state, name) => `:is(${state}, ${held[name]})`);
  }
}
// heldStates are what build, a builder given its attributes, draws in each state a specimen holds.
const heldStates = (build) => ["hover", "pressed", "focus"].map((state) => build({ "data-held": state }));
// busy is el, a button, shown busy.
const busy = (el) => { showBusy(el); return el; };
// everyState are heldStates, then on, for a button that may stay on, disabled and busy.
const everyState = (build, staysOn) => [...heldStates(build), staysOn ? build({ "aria-pressed": "true" }) : null, build({ disabled: true, title: "Why it can't be pressed" }), busy(build({}))];

function brand() {
  return section("Brand", "The mark is an ink square with a person and an agent on one trunk, for 24px and up; the logo sets the wordmark beside it. The small mark, the branch graph, is for 16px and the favicon. Both follow the theme.",
    [["Logo", "logo() mark()"], ["Mark small", "markSmall()"]],
    () => grid(["Logo", "The mark alone", "Mark small"], [[logo(), mark("Cobranch"), markSmall("Cobranch")]]));
}

function actions() {
  const types = [["Primary", primaryButton], ["AI", aiButton], ["Inverse", inverseButton], ["Secondary", secondaryButton], ["Soft", softButton], ["Ghost", ghostButton], ["Value", valueButton], ["Danger", dangerButton], ["Destructive", destructiveButton]];
  const button = (build, size) => (attrs) => build("Button", { size, glyph: "plus", ...attrs });
  const round = (type, size) => (attrs) => iconButton("ellipsis", "More actions", { type, size, ...attrs });
  const heldLink = (state) => [false, true].map((inSentence) => link("Link", "#", { inSentence, ...(state === "Default" ? {} : { "data-held": state.toLowerCase() }) }));
  return section("Actions", "What a person can press. A view has one Primary at most, AI is only for work an agent does, Value is a value that opens what changes it, Danger ends what runs, such as a task, and Destructive takes away what can't be had back. A disabled button says why in its tooltip, but a Value that its reader can't change is the plain text; a busy one takes no press and keeps its colours, its width and its name: a loader takes its icon's place, or its words' where it has no icon. A Ghost that stays on is Soft while it's on. An Icon button always has a tooltip and an accessible name. A Title menu is the title of a page, or at M of a part of one, that shows one of several views, and opens the others. A Setting button says what is set, and in ink, to what. A Link alone is underlined under the pointer, and in a sentence always.",
    [["Button", "primaryButton() aiButton() inverseButton() secondaryButton() softButton() ghostButton() valueButton() dangerButton() destructiveButton() showBusy() showReady()"], ["Icon button", "iconButton()"], ["Title menu", "titleMenu()"], ["Setting button", "settingButton() showSetting()"], ["Link", "link()"]],
    () => [grid(["Button", "L", "M", "S", "XS"], types.map(([name, build]) => [name, ...["l", "m", "s", "xs"].map((size) => button(build, size)({}))])),
    grid(["Button at M", "Hover", "Pressed", "Focus", "On", "Disabled", "Busy", "Busy without icon"], types.map(([name, build]) => [name, ...everyState(button(build, "m"), build === ghostButton), busy(build("Button", { size: "m" }))])),
    grid(["Icon button", "40", "36", "32", "28", "24", "Hover", "Pressed", "Focus", "On", "Disabled", "Busy"], ["ghost", "soft", "outlined", "inverse", "primary"].map((type) =>
      [type[0].toUpperCase() + type.slice(1), ...[40, 36, 32, 28, 24].map((size) => round(type, size)({})), ...everyState(round(type, 36), type === "ghost" || type === "outlined")])),
    grid(["Title menu, Setting button", "Default", "Hover", "Pressed", "Focus"], [["Title menu at L", (attrs) => titleMenu("All issues", attrs)], ["Title menu at M", (attrs) => titleMenu("All issues", { size: "m", ...attrs })],
      ["Setting button", (attrs) => settingButton("Sort", "Newest first", { glyph: "arrow-up-down", ...attrs })]].map(([name, build]) => [name, build({}), ...heldStates(build)])),
    grid(["Link", "Alone", "In a sentence"], ["Default", "Hover", "Pressed", "Focus"].map((state) => [state, ...heldLink(state)])),
    h("div", { class: "specimens-row" }, secondaryButton("Opens a menu", { menu: true }), primaryButton("A link", { href: "#" }))]);
}

function choices() {
  const held = ["Hover", "Pressed", "Focus"].map((words) => ({ value: words, words, glyph: "table", "data-held": words.toLowerCase() }));
  const segments = [...["On", "Off"].map((words) => ({ value: words, words, glyph: "table" })), ...held, { value: "Disabled", words: "Disabled", glyph: "table", disabled: true }];
  // A Segmented control has one choice on, but a specimen shows it on in each state.
  const segmentsOn = held.map((segment) => ({ ...segment, "aria-pressed": "true" }));
  const small = (attrs) => facet("Facet", { count: 4, ...attrs });
  const big = (attrs) => tile("Tile", "What it says now", attrs);
  // Every other Settings tile waits for the viewer, and the last of each is the one that shows.
  const parts = [false, true].flatMap((waits) => [{}, { "data-held": "hover" }, { "data-held": "pressed" }, { "data-held": "focus" }, { current: true }].map((attrs) =>
    ({ words: waits ? "Webhooks" : "Members", glyph: waits ? "webhook" : "users", note: waits ? "2 hooks, 1 failing" : "6 people", waits, href: "#", "data-nav": null, ...attrs })));
  const ways = [{ glyph: "plus", title: "Start an organization", text: "For your own repositories, issues and agents" }, { glyph: "users", title: "Ask to join one", text: "Its owners get your request, and say yes or no" }].map((way) => ({ ...way, href: "#", "data-nav": null }));
  const chip = (words, tone) => (state) => {
    const el = filterChip(words, { tone, open: () => {}, remove: () => {} });
    if (state !== "Default") el.querySelector("button").dataset.held = state.toLowerCase();
    return el;
  };
  const chips = [chip(["Status", "is", "Todo"], "neutral"), chip(["Agent", "is", "Needs you"], "warning")];
  const fileTiles = () => tiles("What to read of a file", [["File", "102 lines of Go"], ["Blame", "Who last changed each line"], ["Commits", "Each one that changed it"]]
    .map(([words, note], i) => ({ words, note, chosen: i === 0, onclick: (e) => chooseTile(e.currentTarget) })));
  const repositoryTiles = () => tiles("The parts of a repository", [["Overview", "How it stands"], ["Branches", "7 moving · 5 quiet", 7], ["Files", "main at 8d10c4e"], ["Jobs", "2 running now", 2], ["Delivery", "Production is live"], ["Issues", "6 open", 6], ["Agents", "3 agents"], ["Artifacts", "4 artifacts"]]
    .map(([words, note, count], i) => ({ words, note, count, chosen: i === 0, href: "#" })));
  return section("Choices", "What a person picks from. A Segmented control holds two to five exclusive choices, one of them chosen, with a count after each where they count what they show. A Facet filters a line or a list, and Facets lead to the sections of a page, each at its address, by the arrow keys too. A Tile is a facet that also says how its part stands: the chosen one is inked. Tiles are the parts of one thing, on one surface; on a phone they are as small as Facets, with a count in the place of a note. Settings tiles lead to the parts of some settings, each with how it stands and a dot while something in it waits for the viewer; on a phone they are the rows of a list. A Filter chip is a condition of a filter: its words open it and its x, or Delete, takes it away; Warning is a condition on what waits for a person. Link cards are a few ways on from a page, each with what it leads to; the first may be the one that most take. A Change note says that someone changed what a page shows, which nobody keeps until they save it.",
    [["Segmented control", "segmentedControl() chooseSegment()"], ["Facet", "facet()"], ["Facets", "facets()"], ["Tile", "tile()"], ["Tiles", "tiles() chooseTile()"], ["Settings tiles", "settingsTiles()"], ["Filter chip", "filterChip()"], ["Change note", "changeNote()"], ["Link card", "linkCards()"]],
    () => [grid(["Segmented control", ""], [...["m", "s"].flatMap((size) => [[size.toUpperCase(), segmentedControl("States at " + size.toUpperCase(), segments, "On", () => {}, { size })],
      [size.toUpperCase() + ", on", segmentedControl("On at " + size.toUpperCase(), segmentsOn, null, () => {}, { size })]]),
      ["Counts", segmentedControl("Branches shown", [{ value: "active", words: "Active", count: 12 }, { value: "archived", words: "Archived", count: 48 }, { value: "deleted", words: "Deleted", count: 3, disabled: true }], "active", () => {})]]),
    grid(["Facet, Tile", "Default", "Hover", "Pressed", "Focus"], [["Facet", small], ["Tile", big]].flatMap(([name, build]) => [false, true].map((chosen) => {
      const own = (attrs) => build({ chosen, ...attrs });
      return [name + (chosen ? ", on" : ""), own({}), ...heldStates(own)];
    }))),
    grid(["Facets"], [[facets("A repository's sections", [{ words: "Branches", count: 7, current: true }, { words: "Files" }, { words: "Jobs", count: 2 }, { words: "Delivery" }].map((section) => ({ ...section, href: "#", "data-nav": null })))]]),
    grid(["Tiles", ""], [["Of a file", fileTiles()], ["Of a repository", repositoryTiles()]]),
    h("span", { class: "specimens-head" }, "Settings tiles: at rest, hovered, pressed, with the focus, and the one that shows"), h("div", { class: "specimens-wide" }, settingsTiles("Some settings", parts)),
    grid(["Filter chip", "Neutral", "Warning"], ["Default", "Hover", "Pressed", "Focus"].map((state) => [state, ...chips.map((build) => build(state))])),
    grid(["Change note"], [[changeNote("Changed", ghostButton("Save", { size: "xs" }), ghostButton("Save as new view", { size: "xs" }), ghostButton("Reset", { size: "xs" }))]]),
    h("span", { class: "specimens-head" }, "Link card: the first and the next, at rest, hovered, pressed and with the focus"), h("div", { class: "specimens-wide specimens-stack" }, [{}, ...["hover", "pressed", "focus"].map((state) => ({ "data-held": state }))].map((held) => linkCards("Ways on", ways.map((way) => ({ ...way, ...held })))))]);
}

function options() {
  const boxes = [["Checkbox", checkbox], ["Radio", radio], ["Switch", switchControl]];
  // Each is on by itself, so a radio is the one of a name of its own.
  const own = (name, build) => (attrs) => build({ "aria-label": name, ...attrs });
  const states = [{}, { "data-held": "hover" }, { "data-held": "focus" }, { disabled: true }];
  return section("Options", "What a person turns on or off. A Checkbox is one of a list, of which any number may be on, such as a role's permissions or the files one has viewed; a Radio is one of a few, of which one is on; a Switch is one thing, and acts at once. An Option sets one beside what it picks, over what that means: a press on its words presses it. The help of a disabled one stays readable, since it may say why. A Swatch is one of the colours that a label may have, by itself, and its tooltip names it.",
    [["Checkbox", "checkbox()"], ["Radio", "radio()"], ["Switch", "switchControl()"], ["Option", "option()"], ["Swatch", "swatches() pickedSwatch()"]],
    () => [grid(["Box", "Off", "Hover", "Focus", "Disabled", "On", "On hover", "On focus", "On disabled"],
      boxes.map(([name, build]) => [name, ...[false, true].flatMap((checked) => states.map((state) => own(name, build)({ checked, ...state })))])),
    grid(["Option", "Default", "Disabled", "Without help"], boxes.map(([name, build]) => [name,
      ...[false, true].map((disabled) => option(build({ checked: true, disabled }), "What it picks", "What it means")), option(build({ checked: true }), "What it picks")])),
    h("div", { class: "specimens-row" }, swatches("option-colors", [["gray", "Gray", "neutral"], ["blue", "Blue", "info"], ["green", "Green", "success"], ["yellow", "Yellow", "warning"], ["red", "Red", "danger"]], "blue", { role: "radiogroup", "aria-label": "Colour" }))]);
}

function fields() {
  const sizes = ["l", "s"];
  const value = "Its value";
  const states = [{ placeholder: value }, { value }, { value, "data-held": "hover" }, { value, "data-held": "focus" }, { value, "aria-invalid": "true" }, { value, disabled: true },
    { value, code: true }, { value, readonly: true }];
  // A select has no placeholder: one that must be picked and isn't yet is as an empty Field.
  const choice = ({ placeholder, ...attrs }) => selectBox(select([["", "Pick a value"], [value, value]], { required: true, ...attrs }));
  const date = ({ placeholder, ...attrs }) => dateField({ ...attrs, value: placeholder ? null : "2026-12-28" });
  const several = ({ placeholder, value: picked, ...attrs }) => {
    const names = ["Critic", "Scout"];
    const el = pickField(() => [menuGroup("Agents", names.map((name) => menuItem(name, { several: true, keepsOpen: true, checked: picked && name === names[0] })))], { name: "Who reads it", ...attrs });
    showPicked(el, picked && names[0], "Nobody yet");
    return el;
  };
  const row = (build, shown = states) => (size) => shown.map((state) => build({ "aria-label": "What it holds", size, ...state }));
  const readers = (picked) => optionsField("Who may read it", ["Everyone", "Its members"].map((words) => option(radio({ name: "form-field-readers-" + picked, checked: words === picked }), words)),
    "What it is for", { role: "radiogroup" });
  const refused = [formField("What it holds", textField({ value }), "What it is for"), readers(null)];
  for (const el of refused) showError(el, "What is wrong, and what to do");
  const search = (attrs, held) => {
    const el = searchField("Find a repository", () => {}, attrs);
    if (held) el.dataset.held = held;
    return el;
  };
  const secret = "cbk_live_3f9a2c7e1b4d8e60f1a2b3c4d5e6f7a8";
  const copyStates = (copyable, attrs) => [{}, { held: "hover" }, { copied: true }].map(({ held, copied }) => {
    const el = copyField(copyable, { ...attrs, copied });
    if (held) el.querySelector("button").dataset.held = held;
    return el;
  });
  return section("Fields", "What a form's text, or its choice, is typed or picked in. One for several choices says those picked, and opens them in a Popover as wide as it. A Form field sets one under its label and over its help: a press on the label goes to it, and what is wrong with it takes the help's place and says what to do. A group of Options stands under a label the same way. Short fields that belong together stand side by side, over the help on them all. A value read as code, such as a key or a path, is in Code/Regular. A Text area is four lines at first, then as tall as its words up to 320, and past that they scroll in it. A Search field finds words in what the page shows: on the page it is on its surface, and on a Settings card, sunken; one that a key goes to shows it until somebody is there. A Copy field holds a value to take away, which nobody changes there: a secret shown once, or in S an address in a menu; its button says Copied once it is. S keeps the height of the pages that still have today's layout.",
    [["Field", "textField() dateField() select() showChoices() selectBox() pickField() showPicked() showValue()"], ["Text area", "textArea()"], ["Form field", "formField() fieldRow() groupField() optionsField() showError() showHelp()"], ["Search field", "searchField() clearSearch()"], ["Copy field", "copyField()"]],
    () => [grid(["Field", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled", "Code", "Read-only"], sizes.map((size) => [size.toUpperCase(), ...row(textField)(size)])),
    grid(["Select", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled"], sizes.map((size) => [size.toUpperCase(), ...row(choice, states.slice(0, 6))(size)])),
    grid(["Several", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled"], sizes.map((size) => [size.toUpperCase(), ...row(several, states.slice(0, 6))(size)])),
    grid(["Date", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled"], sizes.map((size) => [size.toUpperCase(), ...row(date, states.slice(0, 6))(size)])),
    grid(["Text area", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled", "Code", "Read-only", "Inline code"], sizes.map((size) => [size.toUpperCase(), ...row(textArea)(size),
      markCode(textArea({ "aria-label": "What it holds", size, value: "Its `value`" }))])),
    grid(["Search field", "Empty", "Filled", "Hover", "Focus", "With its key"], ["m", "s"].map((size) => [size.toUpperCase(), search({ size }), search({ size, value: "website" }), search({ size }, "hover"), search({ size, "data-held": "focus" }), search({ size, shortcut: "T" })])),
    h("div", { class: "specimens-fields" }, formField("What it holds", textField({ value }), "What it is for"), refused[0],
      formField("What it holds", textField({ value, disabled: true }), "Why it can't be changed"),
      readers("Everyone"), refused[1],
      copyStates(secret).map((el) => groupField("Its secret", el, "What it is for")),
      copyStates("https://git.example.com/acme/website.git", { size: "s" }).map((el) => groupField("Its address", el, "What it is for"))),
    h("div", { class: "specimens-stack specimens-notices" }, fieldRow([formField("Email", textField({ size: "l", value: "pat@example.com" })), formField("Role", select([["Member", "Member"]], { size: "l" }))], "They accept once they sign in with it.")),
    h("div", { class: "specimens-stack specimens-notices" }, copyStates(secret, { name: "Its secret", class: "specimens-copy" }).map((el) => notice("success", "Copy it now", "What it is for", el)))]);
}

// sentenceSpecimens draws Sentences whose words can be changed, for as long as the page is open: its name and how its members
// sign in are kept, and its address and its readers are refused.
function sentenceSpecimens() {
  const kept = () => new Promise((resolve) => setTimeout(resolve, 1000));
  const refused = (why) => () => kept().then(() => { throw new Error(why); });
  const typed = (label, help) => (value) => formField(label, textField({ size: "l", value, required: true, maxlength: 100 }), help);
  const states = [{}, { "data-held": "hover" }, { "data-held": "pressed" }, { "data-held": "focus" }, { state: "saving" }, { state: "saved" }, { save: null }];
  const word = (code) => ({ "data-held": held, ...state }) => {
    const el = editableWord("Name", code ? "acme" : "Acme", { code, field: typed("Name"), save: kept, ...state });
    if (held) el.dataset.held = held;
    return el;
  };
  const panel = (error, busy) => {
    const field = formField("What it holds", textField({ size: "l", value: "Its value" }), "What it is for");
    const el = popover("Name", wordPanel(field, kept, () => {}));
    if (error) showError(field, error);
    if (busy) showBusy(el.querySelector(".button-primary"));
    return el;
  };
  const providers = { google: "Google", github: "GitHub", okta: "Okta" };
  const address = editableWord("Address", "acme", { code: true, field: typed("Address"), save: kept });
  const refusedSentence = sentence("The organization is at cobranch.example/", address, ".");
  showRefusal(address, "The address stays acme: orchard is taken.");
  return section("Sentences", "A setting that reads as a sentence: its Editable words are what it is set to, and a press on one opens what changes it, a menu where it is one or several of a few, a Word panel where it is typed, and a Dialog where it asks more first. While it saves it shows what it will be; then a check, for a moment. What is refused goes back to what it was, and says why: in the panel while it is open, and under the sentence once it isn't. A word that its reader can't change is plain.",
    [["Editable word", "editableWord()"], ["Sentence", "sentence() sentences() showRefusal()"], ["Word panel", "wordPanel()"]],
    () => [grid(["Editable word", "Default", "Hover", "Pressed", "Focus", "Saving", "Saved", "Read-only"], [["Words", ...states.map(word(false))], ["Code", ...states.map(word(true))]]),
    sentences(sentence("The organization is ", editableWord("Name", "Acme", { field: typed("Name", "How the organization appears across Cobranch."), save: kept }), ", at cobranch.example/",
      editableWord("Address", "acme", { code: true, field: typed("Address", "The old one keeps redirecting here."), save: refused("The address stays acme: that one is taken.") }), ", and ",
      editableWord("Readers", "only its members", { choices: [["private", "only its members"], ["public", "everyone"]], save: refused("Its readers stay its members: only an Owner opens it to everyone.") }), " may read it."),
    sentence("Members sign in with ", editableWord("How members sign in", "Google or GitHub", { picks: Object.entries(providers).map(([id, name]) => ({ id, name, checked: id !== "okta" })), keepOne: true, why: "At least one stays on.",
      wordsOf: (ids) => new Intl.ListFormat("en-GB", { type: "disjunction" }).format(ids.map((id) => providers[id])), save: kept }), "."), refusedSentence),
    h("div", { class: "specimens-row" }, panel(), panel(null, true), panel("What is wrong, and what to do"))]);
}

// agentAtWork is the agent that works on an issue, whose plan waits for a yes.
const agentAtWork = () => card({ lead: agentAvatar("Builder", { size: 24 }), title: "Builder", actions: ghostButton("Pause", { size: "xs", glyph: "pause" }), class: "agent-at-work" },
  factsOf(fact("State", agentStateWord("needs_you")), fact("Plan", h("span", {}, link("Version 1", "#", { inSentence: true }), ", waits for a yes")),
    fact("Task", link("#41", "#")), fact("Assigned", "12 minutes ago by Arik Kfir")));

// planAnswers are what became of a plan in each of its states: it waits for the viewer, with its actions, then with what
// they ask for, or for someone else, then answered, replaced and closed.
const planAnswers = () => {
  const waiting = { number: 1, state: "waiting" }, answered = { number: 1, answeredBy: { id: "noa", displayName: "Noa Levi", username: "noa" }, answeredAt: "2026-12-27T10:00:00Z" };
  const actions = (...words) => h("div", { class: "plan-answer-actions" }, words.map(([word, build]) => build(word, { size: "xs" })));
  return [planAsks(waiting, actions(["Approve", primaryButton], ["Ask for changes", secondaryButton])),
    planAsks(waiting, h("form", { class: "plan-answer-form", onsubmit: (e) => e.preventDefault() }, textArea({ rows: 4, placeholder: "What should change?", "aria-label": "What should change?" }),
      actions(["Ask for changes", primaryButton], ["Cancel", ghostButton]))),
    ...[waiting, { ...answered, state: "approved" }, { ...answered, state: "changes_asked" }, { number: 1, state: "replaced" }, { number: 1, state: "closed" }].map(answerLine)]
    .map((shown) => h("div", { class: "plan-answer" }, shown));
};

function patterns() {
  return section("Patterns", "What recurs across screens, composed from the components above.",
    [["Filters", ".filters .filters-count"], ["Resize handle", ".resize-handle .resize-handle-grip"],
      ["Row branch", ".row-branch"], ["Agent at work", ".agent-at-work"], ["Plan", ".plan-answer .plan-answer-line .plan-answer-actions .plan-answer-form"],
      ["Inline code", ".inline-code .code-marks-box .code-marks .code-marks-span"], ["Branch link", ".branch-link"], ["Subject line", ".subject-line"]],
    () => [h("div", { class: "specimens-fields" }, h("p", { class: "muted-paragraph" }, "Where does ", h("code", { class: "inline-code" }, "writeStatus"), " keep the branch status?"),
      markCode(textArea({ value: "Is `ask.busy` covered by a test?", rows: 2, "aria-label": "Inline code as it is typed" }))),
    h("div", { class: "specimens-row" }, [["merged", "#398"], ["success", "kfirs/website#87"], ["danger", "#412"], ["info", "#415"], ["neutral", "#416"]].map(([tone, reference]) =>
      h("a", { class: "branch-link", href: "#" }, branchStatusIcon({ tone }), reference))),
    h("div", { class: "specimens-row" }, Object.values(issueStatuses).map((s, n) => h("a", { class: "branch-link", href: "#" }, issueStatusIcon(s), "ACME-" + (42 + n)))),
    h("p", { class: "muted-paragraph" }, subjectLine("Show pushes before `git push` returns, **not** after")),
    h("a", { class: "row-branch", href: "#" }, icon("archive"), "feature/push-worker"),
    h("div", { class: "filters" }, searchField("Filter by name", () => {}, { class: "filters-search" }),
      h("span", { class: "filters-count" }, "5 keys · 1 revoked")),
    h("div", { class: "resize-handle", role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": "Resize handle" }, h("span", { class: "resize-handle-grip" })),
    agentAtWork(), card({}, cardBody(planAnswers()))]);
}
