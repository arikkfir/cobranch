import { annotationStatuses } from "../lib/annotations.js";
import { logo, mark, markSmall } from "../lib/brand.js";
import { branchStatuses } from "../lib/branchdata.js";
import { h } from "../lib/dom.js";
import { bars, day, stat } from "../lib/figures.js";
import { markCode } from "../lib/codemarks.js";
import { icon } from "../lib/icons.js";
import { checkButton } from "../lib/menu.js";
import { answerLine } from "../lib/plan.js";
import { principal } from "../lib/principal.js";
import { reviewStates } from "../lib/reviews.js";
import { base } from "../lib/state.js";
import { branchStatusIcon, branchStatusOf, issueStatuses, statusIcon } from "../lib/statusicons.js";
import { subjectLine } from "../lib/subjectline.js";
import { onThemeChange, setTheme, theme, themes } from "../lib/theme.js";
import { aiButton, chooseSegment, dangerButton, destructiveButton, facet, filterChip, ghostButton, iconButton, inverseButton, link, primaryButton, secondaryButton, segmentedControl,
  showBusy, softButton, tile, valueButton } from "../lib/ui/actions.js";
import { banner, emptyState } from "../lib/ui/containers.js";
import { checkbox, copyField, dateField, editableWord, formField, groupField, option, optionsField, radio, searchField, select, selectBox, sentence, showError, showRefusal, switchControl, textArea,
  textField, wordPanel } from "../lib/ui/forms.js";
import { pill, statusWord } from "../lib/ui/status.js";

// Help: the Console's reference pages, behind the sign-in. /help/components draws every component of the Console and the
// brand's marks, in the Figma file's order and under its names, so a reviewer holds the page beside the Figma file's
// Components page, in either theme, and a designer finds which code a component is. A family with builders (lib/ui/) is
// drawn by them, in each state the file draws; the others by their classes alone (components.css), until their slice.
// What differs from Figma is a bug here or in the file. The app shell's own components are the shell's to draw, not
// specimens here.

export const view = (rest) => ({ components: "help.components" })[rest[0]] || "help";
export const crumbs = ({ rest }) => rest[0] === "components" ? [{ label: "Help", href: base + "help" }, { label: "Components" }] : [{ label: "Help" }];

export default function show({ main, rest }) {
  if (rest[0] === "components") {
    holdStates();
    return main.append(...components());
  }
  main.append(h("h1", { class: "display-title" }, "Help"), h("ul", {}, h("li", {}, link("Components", base + "help/components", { inSentence: true, "data-nav": "" }),
    ": the design system's components and marks, as the Console draws them.")));
}

// section is one of the Components page's sections: its title, what it says, the Figma components it shows with the
// builders or classes that draw each, and their specimens.
const section = (title, says, names, ...specimens) => h("section", { class: "specimens" }, h("h2", { class: "section-header-title" }, title), h("p", { class: "muted-paragraph" }, says),
  h("p", { class: "specimens-names" }, names.map(([figma, css], i) => [i ? " · " : null, figma, " ", h("code", {}, css)])), ...specimens);
// grid lays specimens out under column headings, a row of them per line, as the Figma page does.
const grid = (heads, rows) => h("div", { class: "specimens-grid", style: "--columns: " + heads.length }, heads.map((t) => h("span", { class: "specimens-head" }, t)),
  rows.flat().map((cell) => h("div", {}, cell)));
const statusPill = (s) => pill(s.tone, s.icon, s.word);
const tones = ["neutral", "info", "success", "warning", "danger", "ai"];
const toneName = (t) => t === "ai" ? "AI" : t[0].toUpperCase() + t.slice(1);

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

function components() {
  return [h("h1", { class: "display-title" }, "Components"),
    h("p", { class: "muted-paragraph" }, "Every component of the Console, and the brand's marks, as the design system's Figma file draws them. Buttons, links and choices hold each of their states; hover any other control to see its hover state and Tab to it to see its focus ring. The theme's segmented control, under Choices, switches it, to compare both. The app shell's own components (App/*, Nav item, Nav/Sub item, Chat message and Brand/Credit) are drawn by the shell, not here."),
    brand(), actions(), choices(), options(), statusBadges(), tags(), avatars(), principals(), fields(), sentences(), tabs(), steps(), menus(), tables(), surfaces(), figures(), patterns()];
}

function brand() {
  return section("Brand", "The mark is an ink square with a person and an agent on one trunk, for 24px and up; the logo sets the wordmark beside it. The small mark, the branch graph, is for 16px and the favicon. Both follow the theme. Brand/Credit is the app shell's.",
    [["Brand/Logo", "logo() mark()"], ["Brand/Mark small", "markSmall()"]],
    grid(["Brand/Logo", "The mark alone", "Brand/Mark small"], [[logo(), mark("Cobranch"), markSmall("Cobranch")]]));
}

function actions() {
  const types = [["Primary", primaryButton], ["AI", aiButton], ["Inverse", inverseButton], ["Secondary", secondaryButton], ["Soft", softButton], ["Ghost", ghostButton], ["Value", valueButton], ["Danger", dangerButton], ["Destructive", destructiveButton]];
  const button = (build, size) => (attrs) => build("Button", { size, glyph: "plus", ...attrs });
  const round = (type, size) => (attrs) => iconButton("ellipsis", "More actions", { type, size, ...attrs });
  const heldLink = (state) => [false, true].map((inSentence) => link("Link", "#", { inSentence, ...(state === "Default" ? {} : { "data-held": state.toLowerCase() }) }));
  return section("Actions", "What a person can press. A view has one Primary at most, AI is only for work an agent does, Value is a value that opens what changes it, Danger ends what runs, such as a task, and Destructive takes away what can't be had back. A disabled button says why in its tooltip, but a Value that its reader can't change is the plain text; a busy one takes no press and keeps its colours, its width and its name: a loader takes its icon's place, or its words' where it has no icon. A Ghost that stays on is Soft while it's on. An Icon button always has a tooltip and an accessible name. A Link alone is underlined under the pointer, and in a sentence always.",
    [["Button", "primaryButton() aiButton() inverseButton() secondaryButton() softButton() ghostButton() valueButton() dangerButton() destructiveButton()"], ["Icon button", "iconButton()"], ["State=Busy", "showBusy() showReady()"], ["Link", "link()"]],
    grid(["Button", "L", "M", "S", "XS"], types.map(([name, build]) => [name, ...["l", "m", "s", "xs"].map((size) => button(build, size)({}))])),
    grid(["Button at M", "Hover", "Pressed", "Focus", "On", "Disabled", "Busy", "Busy without icon"], types.map(([name, build]) => [name, ...everyState(button(build, "m"), build === ghostButton), busy(build("Button", { size: "m" }))])),
    grid(["Icon button", "40", "36", "32", "28", "24", "Hover", "Pressed", "Focus", "On", "Disabled", "Busy"], ["ghost", "soft", "outlined", "inverse", "primary"].map((type) =>
      [type[0].toUpperCase() + type.slice(1), ...[40, 36, 32, 28, 24].map((size) => round(type, size)({})), ...everyState(round(type, 36), type === "ghost" || type === "outlined")])),
    grid(["Link", "Alone", "In a sentence"], ["Default", "Hover", "Pressed", "Focus"].map((state) => [state, ...heldLink(state)])),
    h("div", { class: "specimens-row" }, secondaryButton("Opens a menu", { menu: true }), primaryButton("A link", { href: "#" })));
}

function choices() {
  const held = ["Hover", "Pressed", "Focus"].map((words) => ({ value: words, words, glyph: "table", "data-held": words.toLowerCase() }));
  const segments = [...["On", "Off"].map((words) => ({ value: words, words, glyph: "table" })), ...held, { value: "Disabled", words: "Disabled", glyph: "table", disabled: true }];
  // A Segmented control has one choice on, but a specimen shows it on in each state.
  const segmentsOn = held.map((segment) => ({ ...segment, "aria-pressed": "true" }));
  const themeSwitch = segmentedControl("Theme", themes.map((t) => ({ value: t, words: t[0].toUpperCase() + t.slice(1) })), theme(), (t) => setTheme(t).catch(() => {}));
  onThemeChange(() => { if (themeSwitch.isConnected) chooseSegment(themeSwitch, theme()); });
  const small = (attrs) => facet("Facet", { count: 4, ...attrs });
  const big = (attrs) => tile("Tile", "What it says now", attrs);
  const chip = (words, tone) => (state) => {
    const el = filterChip(words, { tone, open: () => {}, remove: () => {} });
    if (state !== "Default") el.querySelector("button").dataset.held = state.toLowerCase();
    return el;
  };
  const chips = [chip(["Status", "is", "Todo"], "neutral"), chip(["Agent", "is", "Needs you"], "warning")];
  return section("Choices", "What a person picks from. A Segmented control holds two to five exclusive choices, one of them chosen, with a count after each where they count what they show. A Facet filters a line or a list, and a Tile is a facet that also says how its part stands: the chosen one is inked. A Filter chip is a condition of a filter: its words open it and its x, or Delete, takes it away; Warning is a condition on what waits for a person.",
    [["Segmented control, Segment", "segmentedControl() chooseSegment()"], ["Facet", "facet()"], ["Tile", "tile()"], ["Filter chip", "filterChip()"]],
    grid(["Segmented control", ""], [...["m", "s"].flatMap((size) => [[size.toUpperCase(), segmentedControl("States at " + size.toUpperCase(), segments, "On", () => {}, { size })],
      [size.toUpperCase() + ", on", segmentedControl("On at " + size.toUpperCase(), segmentsOn, null, () => {}, { size })]]),
      ["Theme", themeSwitch], ["Counts", segmentedControl("Branches shown", [{ value: "active", words: "Active", count: 12 }, { value: "archived", words: "Archived", count: 48 }, { value: "deleted", words: "Deleted", count: 3, disabled: true }], "active", () => {})]]),
    grid(["Facet, Tile", "Default", "Hover", "Pressed", "Focus"], [["Facet", small], ["Tile", big]].flatMap(([name, build]) => [false, true].map((chosen) => {
      const own = (attrs) => build({ chosen, ...attrs });
      return [name + (chosen ? ", on" : ""), own({}), ...heldStates(own)];
    }))),
    grid(["Filter chip", "Neutral", "Warning"], ["Default", "Hover", "Pressed", "Focus"].map((state) => [state, ...chips.map((build) => build(state))])));
}

function options() {
  const boxes = [["Checkbox", checkbox], ["Radio", radio], ["Switch", switchControl]];
  // Each is on by itself, so a radio is the one of a name of its own.
  const own = (name, build) => (attrs) => build({ "aria-label": name, ...attrs });
  const states = [{}, { "data-held": "hover" }, { "data-held": "focus" }, { disabled: true }];
  return section("Options", "What a person turns on or off. A Checkbox is one of a list, of which any number may be on, such as a role's permissions or the files one has viewed; a Radio is one of a few, of which one is on; a Switch is one thing, and acts at once. An Option sets one beside what it picks, over what that means: a press on its words presses it. The help of a disabled one stays readable, since it may say why.",
    [["Checkbox", "checkbox()"], ["Radio", "radio()"], ["Switch", "switchControl()"], ["Option", "option()"]],
    grid(["Box", "Off", "Hover", "Focus", "Disabled", "On", "On hover", "On focus", "On disabled"],
      boxes.map(([name, build]) => [name, ...[false, true].flatMap((checked) => states.map((state) => own(name, build)({ checked, ...state })))])),
    grid(["Option", "Default", "Disabled", "Without help"], boxes.map(([name, build]) => [name,
      ...[false, true].map((disabled) => option(build({ checked: true, disabled }), "What it picks", "What it means")), option(build({ checked: true }), "What it picks")])));
}

function statusBadges() {
  const set = (name, table) => [name, h("div", { class: "specimens-row" }, Object.values(table).map((s) => statusPill(s)))];
  return section("Status badges", "Status is always icon + word + colour, never colour alone. Merged is solid ink: the branch is done and no longer asks for attention. Badge/Quiet is the same word with a dot instead of a pill, for lists and rows where a pill would shout. Badge/Threads counts a diff file's review threads, open / resolved: amber while any is open. Status icon comes before each link to an issue or a branch: an issue's status as its icon alone, in its tone, or a branch's as the colour of its branch icon. Its word shows on hover.",
    [["Badge/Branch status, Badge/Annotation, Badge/Review", ".badge .tone-*"], ["Badge/Quiet", ".badge-quiet .tone-*"], ["Badge/Threads", ".badge-threads .tone-warning .tone-neutral"],
      ["Status icon", ".status-icon .tone-*, .icon .tone-*"]],
    grid(["Set", "Statuses"], [set("Badge/Branch status", branchStatuses), set("Badge/Annotation", annotationStatuses), set("Badge/Review", reviewStates),
      ["Badge/Quiet", h("div", { class: "specimens-row" }, tones.map((t) => statusWord(t, toneName(t))))],
      ["Badge/Threads", h("div", { class: "specimens-row" }, [["warning", "2 / 1", "2 open threads, 1 resolved thread"], ["neutral", "0 / 3", "0 open threads, 3 resolved threads"]]
        .map(([tone, counts, words]) => h("span", { class: "badge-threads tone-" + tone, role: "img", "aria-label": words, title: words }, icon("message-square"), h("span", {}, counts))))],
      ["Status icon, Kind=Issue", h("div", { class: "specimens-row" }, Object.values(issueStatuses).map(statusIcon))],
      ["Status icon, Kind=Branch", h("div", { class: "specimens-row" }, ["merged", "ready", "blocked", "processing", "empty"]
        .map((status) => branchStatusIcon(branchStatusOf({ name: "feature/push-worker", status }))))]]));
}

function tags() {
  return section("Tags", "Tags label things (issue labels, environments, principal kinds). Square corners tell them apart from status pills. The AI tone marks anything an agent produced, its reviews included.",
    [["Tag", ".tag .tone-*"]],
    h("div", { class: "specimens-row" }, tones.map((t) => h("span", { class: "tag tone-" + t }, t === "ai" ? icon("sparkles") : null, toneName(t)))));
}

function avatars() {
  const kinds = [["User", "avatar", icon("user")], ["Unclaimed", "avatar avatar-unclaimed", icon("user")], ["Agent", "avatar avatar-agent", icon("bot")], ["Machine", "avatar avatar-machine", icon("cog")]];
  const sizes = [["16", " avatar-16"], ["20", ""], ["24", " avatar-24"], ["32", " avatar-32"], ["40", " avatar-40"]];
  return section("Avatars", "People are circles with the person glyph, until they have pictures; machines are rounded squares. Agents are violet with the bot glyph, until they have images; jobs, API keys, OAuth apps and workload identities are ink squares with a glyph (cog, key-round, server). A commit author with no account yet is a dashed circle until someone claims it.",
    [["Avatar", ".avatar"], ["Kind", ".avatar-unclaimed .avatar-agent .avatar-machine"], ["Size", ".avatar-16 .avatar-24 .avatar-32 .avatar-40"]],
    grid(["Kind", ...sizes.map(([s]) => s)], kinds.map(([name, cls, content]) => [name, ...sizes.map(([, size]) => h("span", { class: cls + size, role: "img", "aria-label": name },
      content instanceof Node ? content.cloneNode(true) : content))])),
    h("div", { class: "specimens-row" }, [["cog", "A job"], ["key-round", "An API key"], ["server", "An app or a workload"]].map(([glyph, label]) =>
      h("span", { class: "avatar avatar-32 avatar-machine", role: "img", "aria-label": label, title: label }, icon(glyph)))));
}

// principals draws Principal, a person and an agent as every page names one, each opening its Principal card on hover
// or focus, and the two cards as drawn in place.
function principals() {
  const noa = { id: "noa", displayName: "Noa Levi", username: "noa" };
  const builder = { id: "builder", displayName: "Builder", username: "builder", description: "Implements issues and branch requests" };
  const card = (avatarClass, glyph, p, kind) => h("div", { class: "principal-card" },
    h("div", { class: "principal-card-head" }, h("span", { class: avatarClass + " avatar-40", "aria-hidden": "true" }, icon(glyph)),
      h("div", { class: "principal-card-names" }, h("span", { class: "principal-card-name" }, p.displayName), h("span", { class: "principal-card-username" }, "@" + p.username))),
    h("div", { class: "principal-card-kind" }, icon(glyph), kind), p.description ? h("p", { class: "principal-card-description" }, p.description) : null);
  return section("Principal", "A person or an agent wherever a page names one: its avatar and its name, the whole a link to its page (a person's is /@username), its name underlined on hover. Hovering or focusing it opens its Principal card 8px below it: who it is, its @username, what it is and an agent's description.",
    [["Principal", ".principal"], ["Principal card", ".principal-card"]],
    h("div", { class: "specimens-row" }, principal(noa), principal(builder, { agent: true })),
    h("div", { class: "specimens-row" }, card("avatar", "user", noa, "Person"), card("avatar avatar-agent", "bot", builder, "Agent of Kfirs")));
}

function fields() {
  const sizes = ["l", "s"];
  const value = "Its value";
  const states = [{ placeholder: value }, { value }, { value, "data-held": "hover" }, { value, "data-held": "focus" }, { value, "aria-invalid": "true" }, { value, disabled: true },
    { value, code: true }, { value, readonly: true }];
  // A select has no placeholder: one that must be picked and isn't yet is as an empty Field.
  const choice = ({ placeholder, ...attrs }) => selectBox(select([["", "Pick a value"], [value, value]], { required: true, ...attrs }));
  const date = ({ placeholder, ...attrs }) => dateField({ ...attrs, value: placeholder ? null : "2026-12-28" });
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
  return section("Fields", "What a form's text, or its choice, is typed or picked in. A Form field sets one under its label and over its help: a press on the label goes to it, and what is wrong with it takes the help's place and says what to do. A group of Options stands under a label the same way. A value read as code, such as a key or a path, is in Code/Regular. A Text area is four lines at first, then as tall as its words up to 320, and past that they scroll in it. A Search field finds words in what the page shows, and stands on the page rather than on a card. A Copy field holds a value to take away, which nobody changes there: a secret shown once, or in S an address in a menu; its button says Copied once it is. S keeps the height of the pages that still have today's layout.",
    [["Field", "textField() dateField() select() showChoices() selectBox() showValue()"], ["Text area", "textArea()"], ["Form field", "formField() groupField() optionsField() showError() showHelp()"], ["Search field", "searchField() clearSearch()"], ["Copy field", "copyField()"]],
    grid(["Field", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled", "Code", "Read-only"], sizes.map((size) => [size.toUpperCase(), ...row(textField)(size)])),
    grid(["Select", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled"], sizes.map((size) => [size.toUpperCase(), ...row(choice, states.slice(0, 6))(size)])),
    grid(["Date", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled"], sizes.map((size) => [size.toUpperCase(), ...row(date, states.slice(0, 6))(size)])),
    grid(["Text area", "Empty", "Filled", "Hover", "Focus", "Invalid", "Disabled", "Code", "Read-only", "Inline code"], sizes.map((size) => [size.toUpperCase(), ...row(textArea)(size),
      markCode(textArea({ "aria-label": "What it holds", size, value: "Its `value`" }))])),
    grid(["Search field", "Empty", "Filled", "Hover", "Focus"], ["m", "s"].map((size) => [size.toUpperCase(), search({ size }), search({ size, value: "website" }), search({ size }, "hover"), search({ size, "data-held": "focus" })])),
    h("div", { class: "specimens-fields" }, formField("What it holds", textField({ value }), "What it is for"), refused[0],
      formField("What it holds", textField({ value, disabled: true }), "Why it can't be changed"),
      readers("Everyone"), refused[1],
      copyStates(secret).map((el) => groupField("Its secret", el, "What it is for")),
      copyStates("https://git.example.com/acme/website.git", { size: "s" }).map((el) => groupField("Its address", el, "What it is for"))),
    h("div", { class: "specimens-stack specimens-banners" }, copyStates(secret, { name: "Its secret", class: "specimens-copy" }).map((el) => banner("success", "Copy it now", "What it is for", el))));
}

// sentences draws a Sentence whose words can be changed, for as long as the page is open: its name is kept, and its
// address and its readers are refused.
function sentences() {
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
    const el = wordPanel(field, kept, () => {});
    if (error) showError(field, error);
    if (busy) showBusy(el.querySelector(".button-primary"));
    return el;
  };
  const address = editableWord("Address", "acme", { code: true, field: typed("Address"), save: kept });
  const refusedSentence = sentence("The organization is at cobranch.example/", address, ".");
  showRefusal(address, "The address stays acme: orchard is taken.");
  return section("Sentences", "A setting that reads as a sentence: its Editable words are what it is set to, and a press on one opens what changes it, a menu where it is one of a few and a Word panel where it is typed. While it saves it shows what it will be; then a check, for a moment. What is refused goes back to what it was, and says why: in the panel while it is open, and under the sentence once it isn't. A word that its reader can't change is plain.",
    [["Editable word", "editableWord()"], ["Sentence", "sentence() showRefusal()"], ["Word panel", "wordPanel()"]],
    grid(["Editable word", "Default", "Hover", "Pressed", "Focus", "Saving", "Saved", "Read-only"], [["Words", ...states.map(word(false))], ["Code", ...states.map(word(true))]]),
    sentence("The organization is ", editableWord("Name", "Acme", { field: typed("Name", "How the organization appears across Cobranch."), save: kept }), ", at cobranch.example/",
      editableWord("Address", "acme", { code: true, field: typed("Address", "The old one keeps redirecting here."), save: refused("The address stays acme: that one is taken.") }), ", and ",
      editableWord("Readers", "only its members", { choices: [["private", "only its members"], ["public", "everyone"]], save: refused("Its readers stay its members: only an Owner opens it to everyone.") }), " may read it."), refusedSentence,
    h("div", { class: "specimens-row" }, panel(), panel(null, true), panel("What is wrong, and what to do")));
}

function tabs() {
  const tab = (label, selected, count) => h("button", { class: "tab", type: "button", role: "tab", "aria-selected": selected ? "true" : "false" }, label, count ? h("span", { class: "tab-count" }, count) : null);
  return section("Tabs", "Tabs switch between views of the same object (a branch's Overview, Commits, Files, Chat). The selected tab is ink with a 2px underline; the others are muted. A count says how many items wait behind a tab.",
    [["Tab", ".tab-bar .tab .tab-count"]],
    h("div", { class: "tab-bar", role: "tablist" }, tab("Overview", true), tab("Commits", false, "12"), tab("Files"), tab("Chat", false, "3")));
}

function steps() {
  return section("Steps", "Steps number what to do in order, in an MDX page or an issue's description. Each step's number sits in a circle, with a line down to the next step.",
    [["Steps, Steps/Item", ".steps"]],
    h("div", { class: "steps" }, h("ol", {}, ["Push the branch.", "Wait for its jobs to pass.", "Turn on auto-merge."].map((step) => h("li", {}, step)))));
}

function menus() {
  const item = (glyph, label, extra = {}, ...after) => h("button", { class: "menu-item", type: "button", role: "menuitem", ...extra }, icon(glyph), label, ...after);
  // several is a check button over three roles whose save only pauses, so the specimen shows its saving state.
  const several = checkButton({ choices: ["Owner", "Member", "Release manager"].map((name, i) => ({ id: name, name, checked: i === 1 })), empty: "No role",
    save: () => new Promise((resolve) => setTimeout(resolve, 1500)), "aria-label": "Roles: change them" });
  return section("Menus", "Menus hold secondary actions behind a button or a right click. Items are 32px, icon then label then an optional shortcut. Destructive items come last, after a divider, in danger colour. A value of several choices (roles, labels) is a check button: its menu stays open through the picks and saves them once it closes, Escape closes it without saving. A choice that only some of several objects have shows a dash, Mixed. Every menu that saves by itself, single-choice ones too, shows its button saving, the new value beside a spinning loader-circle, until the save ends; a menu inside a form that saves as a whole doesn't.",
    [["Menu", ".menu"], ["Menu item", ".menu-item .menu-shortcut"], ["Tone=Danger", ".menu-item-danger"], ["Mixed", "aria-checked=mixed"], ["Divider", ".menu-divider"],
      ["Menu heading", ".menu-heading"], ["Menu note", ".menu-note"], ["Menu panel", ".menu-panel"]],
    h("div", { class: "specimens-row" },
      h("div", { class: "menu specimens-menu", role: "menu" }, item("pencil", "Rename branch"), item("link", "Copy link", {}, h("span", { class: "menu-shortcut" }, "⌘L")), item("copy", "Copy SHA"),
        h("hr", { class: "menu-divider" }), item("archive", "Archive branch"), Object.assign(item("trash-2", "Delete repository"), { className: "menu-item menu-item-danger" })),
      h("div", { class: "menu specimens-menu", role: "menu" }, item("user", "Owner", { role: "menuitemradio", "aria-checked": "true" }), item("user", "Member", { role: "menuitemradio", "aria-checked": "false" }),
        item("user", "Guest", { role: "menuitemradio", "aria-checked": "false", disabled: true })),
      h("div", { class: "menu specimens-menu", role: "menu" }, [["bug", "true"], ["docs", "mixed"], ["design", "false"]].map(([label, checked]) =>
        h("button", { class: "menu-item", type: "button", role: "menuitemcheckbox", "aria-checked": checked }, label))),
      h("div", { class: "menu specimens-menu", role: "menu" }, h("div", { class: "menu-heading" }, "Shared with Kfirs"), item("pin", "Bugs this week"), item("layers", "Ready to review"),
        h("p", { class: "menu-note" }, "A note says what the items above can't.")),
      h("div", { class: "menu menu-panel specimens-menu" }, secondaryButton("Status", { size: "xs", menu: true }),
        h("p", { class: "menu-note" }, "A panel holds fields instead of items.")), several));
}

// keyLink is an issue's key as the specimens show it, the link to the issue's page.
const keyLink = (key) => h("a", { class: "issue-key-link", href: "#" }, h("code", {}, key));
// issueCard is an Issue card specimen, with a property of each kind.
const issueCard = (key, subject, state = "") => h("article", { class: "issue-card" + state }, h("div", { class: "issue-card-head" }, keyLink(key),
  h("span", { class: "tag tone-warning" }, icon("arrow-left"), h("span", {}, "Blocked by KF-57")), h("span", { class: "avatar" }, icon("user"))), h("span", { class: "issue-card-title" }, subject),
h("div", { class: "issue-card-properties" }, h("span", {}, icon("signal-high"), "High"), h("span", { title: "Estimate" }, icon("ruler"), "M"), h("span", {}, icon("folder-git-2"), h("code", {}, "cobranch"))),
h("div", { class: "issue-card-labels" }, h("span", { class: "tag tone-warning" }, "security"), h("span", { class: "tag tone-info" }, "api")),
h("div", { class: "issue-card-branch" }, icon("git-branch"), h("a", { href: "#" }, "feature/push-worker"), h("span", {}, "Reviewed")));
// epicLine leads an epic's key with the icon that tells it from an issue.
const epicLine = (key) => { const el = icon("boxes", "Epic"); el.className += " epic-icon"; return [el, keyLink(key)]; };
// progress is how far an epic is, as a cell and a card show it: a Meter, percent of it full, then the words for it.
const progress = (percent, words) => [h("span", { class: "meter-share meter-success" }, h("span", { class: "meter-bar", style: "width: " + percent + "%" })), h("span", {}, words)];
// groupRow is a Table/Group row specimen: a group of a tree table at level 1 or 2, open or closed.
const groupRow = (level, open, label, count) => h("tr", { class: "table-group-row" + (level === 2 ? " table-group-row-level-2" : "") }, h("td", { colspan: "3" },
  h("button", { class: "table-group-toggle", type: "button", "aria-expanded": String(open) }, icon(open ? "chevron-down" : "chevron-right"),
    h("span", { class: "table-group-label" }, label), h("span", { class: "table-group-count" }, String(count)))));

function tables() {
  const rows = [["feature/push-worker", branchStatuses.processing, h("span", { class: "avatar" }, icon("user")), "Noa Levi", "2 minutes ago"],
    ["agent/eng-212-annotations", branchStatuses.ready, h("span", { class: "avatar avatar-agent" }, icon("bot")), "Reviewer", "1 hour ago"],
    ["fix/sign-in-redirect", branchStatuses.blocked, h("span", { class: "avatar avatar-unclaimed" }, icon("user")), "dana@example.com", "Yesterday"]];
  return section("Tables", "Tables list objects of one kind: branches, commits, members. Header cells sit on bg/sunken; body rows are divided by border/default and hovered. SHAs, paths and branch names are mono. A cell may hold a badge, an avatar or a button instead of text.",
    [["Table/Header cell, Table/Cell", ".table"], ["Kind=Muted", ".cell-muted"], ["Kind=Mono", ".cell-mono"]],
    h("table", { class: "table" }, h("thead", {}, h("tr", {}, ["Branch", "Status", "Author", "Updated"].map((t) => h("th", {}, t)))),
      h("tbody", {}, rows.map(([branch, status, avatar, who, when]) => h("tr", {}, h("td", { class: "cell-mono" }, branch), h("td", {}, statusPill(status)),
        h("td", {}, h("span", { class: "cell-person" }, avatar, who)), h("td", { class: "cell-muted" }, when))))));
}

function surfaces() {
  const close = () => iconButton("x", "Close");
  const dialog = (title, body, action, attrs = {}) => h("dialog", { class: "dialog", ...attrs },
    h("div", { class: "dialog-header" }, h("h2", { class: "dialog-title" }, title), close()), h("div", { class: "dialog-body" }, h("p", {}, body)),
    h("div", { class: "dialog-footer" }, secondaryButton("Cancel"), action));
  const modal = dialog("Delete repository?", "website, its 12 branches and its 48 issues are deleted for everyone in the organization. This cannot be undone.",
    destructiveButton("Delete"));
  for (const b of modal.querySelectorAll("button")) b.addEventListener("click", () => modal.close());
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.close(); });
  const banners = ["info", "success", "warning", "danger"].map((tone) => banner(tone, "Banner title", "What happened and what to do about it, in a sentence.",
    tone === "warning" ? ghostButton("Action", { size: "xs" }) : null, close()));
  return section("Surfaces", "Containers and overlays: the card every list and table sits in, the dialog, banners for inline messages, the empty state, the tooltip and the page header. Spacing, radius and colour are tokens; a page composes these and writes no surface CSS of its own.",
    [["Card", ".card .card-header .card-title .card-meta .card-body, a link in .card-header"], ["Dialog", ".dialog .dialog-header .dialog-title .dialog-body .dialog-footer"], ["Banner", ".banner .banner-info .banner-success .banner-warning .banner-danger"],
      ["Empty state", ".empty .empty-icon .empty-title .empty-description .empty-centred"], ["Tooltip", ".tooltip [data-tooltip]"], ["Page header", ".page-header .page-header-title .page-header-description .page-header-actions"]],
    h("div", { class: "specimens-row" },
      h("div", { class: "card specimens-card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Card title"), h("span", { class: "card-meta" }, "12 items"),
        secondaryButton("Action", { size: "xs" })),
        h("div", { class: "card-body" }, "The card holds a table, a list of rows or a form. When the card holds only a table, the table is the card: no header, no padding.")),
      h("div", { class: "card specimens-card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Repositories"), link("View all", "#")),
        h("div", { class: "card-body" }, "A header's action may be a link, to the whole of what the card shows part of.")),
      dialog("Dialog title", "What the dialog asks or shows. Keep it to a sentence or two; a form goes here as fields with labels above them.",
        primaryButton("Save"), { open: true })),
    h("div", { class: "specimens-row" }, secondaryButton("Open a dialog over the scrim", { onclick: () => modal.showModal() }), modal),
    h("div", { class: "specimens-stack specimens-banners" }, banners),
    emptyState("folder-git-2", "Nothing here yet", "Say what would fill this, and how. One or two sentences, centred.",
      primaryButton("Add one", { glyph: "plus" })),
    h("div", { class: "specimens-row" }, h("span", { class: "tooltip" }, "Tooltip"),
      iconButton("copy", "Copy the SHA", { type: "outlined", size: 32, title: null, "data-tooltip": "Copy the SHA" }), h("span", { class: "specimens-head" }, "Hover or focus the button")),
    h("header", { class: "page-header" }, h("div", { class: "page-header-text" }, h("h1", { class: "page-header-title" }, "Page title"),
      h("p", { class: "page-header-description" }, "One line on what the page holds or where it stands.")),
      h("div", { class: "page-header-actions" }, secondaryButton("Secondary"), primaryButton("Primary", { glyph: "plus" }))));
}

// figures are a Stat in each tone a counter takes, and a Chart/Bars of the last fortnight in each of its tones.
function figures() {
  const fortnight = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 13 + i);
    return { date: day(d), value: [3, 6, 4, 8, 7, 10, 5, 12, 9, 14, 10, 7, 12, 16][i] };
  });
  const chart = (title, tone) => {
    const card = bars(title, tone, fortnight.reduce((n, d) => n + d.value, 0) + " in 14 days", fortnight, (d) => d.value, (d) => d.value + " tasks");
    card.classList.add("specimens-card");
    return card;
  };
  const today = fortnight.map((d, i) => ({ ...d, value: i === fortnight.length - 1 ? 7 : 0 }));
  const single = bars("Tasks per day", "ai", "7 in 14 days", today, (d) => d.value, (d) => d.value + " tasks");
  single.classList.add("specimens-card");
  return section("Figures", "Counters and charts of what an organization did. A Stat is a counter on the surface: its label with an icon, its value, and a Badge/Quiet that says more, in a tone only when it asks for attention. A Chart/Bars is a card of a value by day, a bar a day in Info, AI or Accent, its total in the header; pointing at a bar or focusing it turns it fg/default and says its day and value. While at most one day has a value, it shows a counter of it over its day instead of a lone bar.",
    [["Stat", ".stat .stat-label .stat-value"], ["Chart/Bars", ".chart-bars .chart-bars-plot .chart-bars-bar .chart-bars-axis .chart-bars-tooltip .chart-bars-counter .chart-bars-counter-value .tone-ai .tone-accent"]],
    h("div", { class: "specimens-fields" }, stat("Open issues", "circle-dot", "24", "+3 this month", "neutral"), stat("Branches ready", "git-branch", "3", "2 blocked", "warning"),
      stat("Agents working", "bot", "2 of 3", "5 tasks queued", "ai")),
    h("div", { class: "specimens-row" }, chart("Tasks per day", "ai"), chart("Spend per day", "accent"), chart("Job minutes per day", "info")),
    h("div", { class: "specimens-row" }, single));
}

// agentAtWork is the agent that works on an issue, whose plan waits for a yes.
const agentAtWork = () => h("section", { class: "card agent-at-work" },
  h("header", { class: "card-header" }, h("span", { class: "avatar avatar-agent avatar-24" }, icon("bot")), h("h2", { class: "card-title" }, "Builder"),
    ghostButton("Pause", { size: "xs", glyph: "pause" })),
  h("div", { class: "facts" }, [["State", statusWord("warning", "Needs you")], ["Plan", h("span", {}, link("Version 1", "#", { inSentence: true }), ", waits for a yes")],
    ["Task", link("#41", "#")], ["Assigned", "12 minutes ago by Arik Kfir"]].map(([label, value]) =>
    h("div", { class: "fact-row" }, h("span", { class: "fact-label" }, label), h("div", { class: "fact-value" }, value)))));

// planAnswers are what became of a plan in each of its states: it waits, with its actions, then with what the viewer asks
// for, then answered, replaced and closed.
const planAnswers = () => {
  const answered = { answeredBy: { id: "noa", displayName: "Noa Levi", username: "noa" }, answeredAt: "2026-12-27T10:00:00Z" };
  const actions = (...words) => h("div", { class: "plan-answer-actions" }, words.map(([word, build]) => build(word, { size: "xs" })));
  return [[{ number: 1, state: "waiting" }, actions(["Approve", primaryButton], ["Ask for changes", secondaryButton])],
    [{ number: 1, state: "waiting" }, h("form", { class: "plan-answer-form", onsubmit: (e) => e.preventDefault() }, textArea({ rows: 4, placeholder: "What should change?", "aria-label": "What should change?" }),
      actions(["Ask for changes", primaryButton], ["Cancel", ghostButton]))],
    [{ number: 1, state: "approved", ...answered }], [{ number: 1, state: "changes_asked", ...answered }], [{ number: 1, state: "replaced" }], [{ number: 1, state: "closed" }]]
    .map(([plan, more]) => h("div", { class: "plan-answer" }, answerLine(plan), more));
};

function patterns() {
  const toned = (el, tone) => { el.classList.add("tone-" + tone); return el; };
  const text = (title, meta, cls = "row-title") => h("div", { class: "row-text" }, h("span", { class: cls }, title), h("span", { class: "row-meta" }, meta));
  // commitSample is a short SHA in running text, which links its commit's page (commitLink in lib/format.js).
  const commitSample = (sha) => link(sha, "#", { inSentence: true });
  // named is a branch row's text: its name with Copy branch name, over its meta.
  const named = (name, meta) => h("div", { class: "row-text" }, h("span", { class: "row-name" }, h("span", { class: "row-title" }, name), iconButton("copy", "Copy branch name " + name)),
    h("span", { class: "row-meta" }, meta));
  const annotation = (s) => h("li", { class: "annotation-row" }, h("span", { class: "tone-" + s.tone }, icon(s.icon, s.word)), h("a", { class: "row-title", href: "#" }, "ci/test"),
    h("span", { class: "row-description" }, "412 tests passed"), h("span", { class: "avatar avatar-machine", role: "img", "aria-label": "A job" }, icon("cog")),
    h("span", { class: "row-aside" }, "1m 12s"));
  return section("Patterns", "Rows that recur across screens, composed from the components above. Lists are rows on bg/surface inside a border/default card with radius/4xl; each row is divided by border/default.",
    [["Commit row", ".commit-row .row-branch"], ["Annotation row", ".annotation-row"], ["Branch row", ".branch-row .row-name"], ["Archived branch row", ".archived-branch-row .row-name"], ["Repository row", ".repository-row"], ["Issue row", ".issue-row"], ["Member row", ".member-row"], ["the list", ".list .row-text .row-title .row-meta"],
      ["Section header", ".section-header .section-header-title .section-header-description"], ["Filters", ".filters .filters-count"], ["Card/Row", ".card-row .card-row-wrapped .card-row-text .card-row-title .card-row-meta .card-row-actions .card-row-label"],
      ["Card/Footer", ".card-footer"], ["Card Tone", ".card-success .card-danger"], ["Meter", ".meter .meter-share .meter-bar .meter-warning .meter-danger .meter-success"], ["Resize handle", ".resize-handle .resize-handle-grip"],
      ["Table/Cell Number, Actions, Two lines", ".cell-number .cell-actions .cell-two-lines"], ["Table/Cell Issue, Person, Unassigned, Branch", ".cell-issue .issue-key-link .cell-issue-subject .cell-person .cell-unassigned .cell-branch"],
      ["Table/Cell Menu, Tags, Progress", ".cell-menu .cell-tags .cell-progress"], ["an epic's icon", ".epic-icon"], ["Table/Group header", ".table-group-header .table-group-label .table-group-count"],
      ["Table/Group row", ".table-group-row .table-group-row-level-2 .table-group-toggle"], ["a column's resize edge", ".table-resize"],
      ["Board/Cell", ".board-cell .board-cell-over"], ["Issue card", ".issue-card .issue-card-head .issue-card-title .issue-card-epic .issue-card-progress .issue-card-properties .issue-card-labels .issue-card-branch .issue-card-selected .issue-card-dragging"],
      ["Table/Row Muted, Selected, Dragging", ".row-muted .row-selected .row-dragging"], ["Drop line", ".drop-line-before .drop-line-after"], ["Fact row", ".facts .fact-row .fact-label .fact-value .fact-mixed .fact-row-person .fact-person .fact-person-name .fact-person-email .fact-row-code .fact-row-who"], ["Activity/Event", ".event-row"],
      ["Swatch", ".swatches .swatch .is-chosen"], ["Pattern/File row", ".file-row .file-row-lead .file-row-text .file-row-name .file-row-meta .file-row-actions"], ["Pattern/Agent row", ".agent-row"], ["Pattern/Agent at work", ".agent-at-work"], ["Pattern/Plan", ".plan-answer .plan-answer-line .plan-answer-actions .plan-answer-form"], ["Pattern/Reviewer row", ".reviewer-row .principal .reviewer-row-detail"], ["Activity/Item", ".activity-list .activity-item"],
      ["Run/Step row", ".step-row .step-row-name .step-row-time .step-row-quiet"], ["Log/Line", ".log .log-line .log-time .log-text .log-note"], ["Log/Thought", ".log-thought .log-thought-text .log-thoughts .log-more .log-cut"], ["Log/Subagent", ".log-subagent .log-subagent-name .log-subagent-note"],
      ["Pattern/Inline code", ".inline-code .code-marks-box .code-marks .code-marks-span"], ["Branch link", ".branch-link .tone-merged"], ["Subject line", ".subject-line"], ["Draft comment", ".draft-comment .draft-comment-header .draft-comment-text"]],
    h("ul", { class: "list" },
      h("li", { class: "commit-row" }, h("span", { class: "avatar avatar-24" }, icon("user")), text("Hand pushes to the push worker before returning", "Noa Levi committed 12 minutes ago"),
        h("a", { class: "row-branch", href: "#" }, icon("archive"), "feature/push-worker"), iconButton("copy", "Copy branch name feature/push-worker"), h("span", { class: "row-icons" }, [annotationStatuses.successful, annotationStatuses.successful, annotationStatuses.in_progress].map((s) => h("span", { class: "tone-" + s.tone }, icon(s.icon, s.word)))),
        h("code", { class: "row-mono" }, "9f3c2e1"), iconButton("copy", "Copy the SHA"))),
    h("ul", { class: "list" }, Object.values(annotationStatuses).map(annotation)),
    h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Steps"), h("span", { class: "card-meta" }, "4m 12s")),
      [["circle-check", "success", "cobranch-checkout", "6s"], ["circle-x", "danger", "test", "2m 40s", true], ["loader-circle", "info", "build", "17s"], ["circle-dashed", null, "deploy"], ["file-code", null, "Definition"]]
        .map(([glyph, tone, name, time, selected]) => h("a", { class: "step-row" + (tone ? "" : " step-row-quiet"), href: "#", "aria-current": String(Boolean(selected)) },
          tone ? toned(icon(glyph), tone) : icon(glyph), h("span", { class: "step-row-name" }, name), time ? h("span", { class: "step-row-time" }, time) : null))),
    h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "test"), h("span", { class: "card-meta" }, "2m 40s · exited 1"),
      statusWord("info", "Live"), ghostButton("Raw", { size: "xs", href: "#" })),
      h("div", { class: "log" }, [["0:14", "go test -race ./..."], ["0:27", [h("span", { class: "tone-success" }, "ok"), "   cobranch.dev/internal/services/auth  1.204s"]],
        ["1:32", h("span", { class: "tone-danger log-bold" }, "--- FAIL: TestAcknowledgeAfterStatus (0.42s)")]]
        .map(([time, text]) => h("div", { class: "log-line" }, h("span", { class: "log-time" }, time), h("span", { class: "log-text" }, text))))),
    h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "Transcript"), h("span", { class: "card-meta" }, "turn 12 of 40")),
      h("div", { class: "log" }, h("div", { class: "log-subagent" }, h("span", { class: "log-time" }, "0:03"), toned(icon("bot"), "ai"), h("span", { class: "log-subagent-name" }, "Find who writes a status"), h("span", { class: "log-subagent-note" }, "subagent")),
        [["0:03", "Only the push worker should write one. A search for both names will say."],
          ["0:05", "No table is shared, so annotations get their own. One row per commit and context …", h("button", { class: "log-more", type: "button" }, "Show 164 more words")],
          ["0:09", "Last, the rollout: the old release never writes the new table, so the two can run side by side.", h("span", { class: "log-cut" }, "Cut to its first 64 KiB, of 91,204 bytes.")]]
          .map(([time, thoughts, more]) => h("div", { class: "log-thought" }, h("span", { class: "log-time" }, time), toned(icon("brain", "Thought"), "ai"),
            h("div", { class: "log-thought-text" }, h("div", { class: "log-thoughts" }, thoughts), more))))),
    h("section", { class: "card" }, h("div", { class: "card-header" }, h("h2", { class: "card-title" }, "lint")),
      h("div", { class: "log" }, h("p", { class: "log-note" }, "This installation keeps no logs: it has no object store for them."))),
    h("div", { class: "specimens-fields" }, h("p", { class: "muted-paragraph" }, "Where does ", h("code", { class: "inline-code" }, "writeStatus"), " keep the branch status?"),
      markCode(textArea({ value: "Is `ask.busy` covered by a test?", rows: 2, "aria-label": "Inline code as it is typed" }))),
    h("div", { class: "specimens-row" }, [["merged", "#398"], ["success", "kfirs/website#87"], ["danger", "#412"], ["info", "#415"], ["neutral", "#416"]].map(([tone, reference]) =>
      h("a", { class: "branch-link", href: "#" }, toned(icon("git-branch"), tone), reference))),
    h("div", { class: "specimens-row" }, Object.values(issueStatuses).map((s, n) => h("a", { class: "branch-link", href: "#" }, statusIcon(s), "ACME-" + (42 + n)))),
    h("p", { class: "muted-paragraph" }, subjectLine("Show pushes before `git push` returns, **not** after")),
    h("div", { class: "draft-comment" }, h("div", { class: "draft-comment-header" }, h("span", { class: "tag tone-info" }, "Draft"), h("span", { class: "caption" }, "Sent with your review"),
      h("span", { class: "spacer" }), ghostButton("Edit", { size: "xs" }), ghostButton("Remove", { size: "xs" })),
      h("p", { class: "draft-comment-text" }, "Agreed: the ack stays last. The next push writes the graph, recomputes, then acknowledges.")),
    h("ul", { class: "list" },
      h("li", { class: "branch-row" }, icon("git-branch"), named("feature/push-worker", "#412 · into main · 4 commits · updated 2 minutes ago by Noa Levi"), statusPill(branchStatuses.processing),
        h("span", { class: "avatar" }, icon("user")), h("span", { class: "row-aside" }, icon("message-square", "Messages"), " 8")),
      h("li", { class: "archived-branch-row" }, icon("archive"), named("feature/push-worker", "#412 · Archived by Arik Kfir 2 days ago · merged by Noa Levi"), statusPill(branchStatuses.merged),
        h("span", { class: "avatar" }, icon("user")), ghostButton("Restore", { size: "xs", glyph: "archive-restore" }))),
    h("ul", { class: "list" },
      h("li", { class: "repository-row" }, icon("folder-git-2"), h("div", { class: "row-text" }, h("span", { class: "row-title" }, "website"),
        h("span", { class: "row-description" }, "The project's website and its docs."), h("span", { class: "row-meta" }, "12 branches · 2 ready to merge · updated 5 minutes ago")),
        h("span", { class: "tag" }, "Private"))),
    h("ul", { class: "list" },
      h("li", { class: "issue-row" }, h("span", { class: "tone-neutral" }, icon("circle", "Open")), h("code", { class: "row-mono" }, "DEV-42"), h("span", { class: "row-title" }, "Issue title"),
        h("span", { class: "tag tone-info" }, "Git"), h("span", { class: "row-branch" }, icon("git-branch"), "feature/push-worker"), h("span", { class: "avatar" }, icon("user")))),
    h("ul", { class: "list" },
      h("li", { class: "member-row" }, h("span", { class: "avatar avatar-32" }, icon("user")), text("Noa Levi", "noa@example.com"), h("span", { class: "row-aside" }, "Joined Oct 2026"),
        valueButton("Owner", { size: "xs", menu: true }), iconButton("ellipsis", "More actions"))),
    h("header", { class: "section-header" }, h("div", { class: "section-header-text" }, h("h2", { class: "section-header-title" }, "Section title"),
      h("p", { class: "section-header-description" }, "One line on what the section holds.")), secondaryButton("Action", { glyph: "pencil" })),
    h("div", { class: "filters" }, searchField("Filter by name", () => {}, { class: "filters-search" }),
      h("span", { class: "filters-count" }, "5 keys · 1 revoked")),
    h("section", { class: "card" },
      h("div", { class: "card-row" }, icon("key-round"), h("div", { class: "card-row-text" }, h("span", { class: "card-row-title" }, "Owner", h("span", { class: "tag" }, "Built-in")),
        h("span", { class: "card-row-meta" }, "Everything · 2 hold it")), h("div", { class: "card-row-actions" }, ghostButton("View", { size: "xs" }))),
      h("div", { class: "card-row", "aria-selected": "true" }, icon("key-round"), h("div", { class: "card-row-text" }, h("span", { class: "card-row-title" }, "Reviewer", h("span", { class: "tag tone-info" }, "Custom")),
        h("span", { class: "card-row-meta" }, "4 permissions · nobody holds it")), h("div", { class: "card-row-actions" }, ghostButton("Edit", { size: "xs", glyph: "pencil" }),
        ghostButton("Delete", { size: "xs" }))),
      h("div", { class: "card-row card-row-wrapped" }, icon("globe"), h("div", { class: "card-row-text" }, h("span", { class: "card-row-title" }, "Public"),
        h("span", { class: "card-row-meta" }, "Anyone reads its code and history, jobs and their logs, deliveries, issues, chats, reviews and the artifacts marked public: a wrapped meta takes as many lines as it needs.")),
        h("span", { class: "tag tone-info" }, icon("globe"), "Public"), h("div", { class: "card-row-actions" }, ghostButton("Make private…", { size: "xs" }))),
      h("div", { class: "card-row" }, h("span", { class: "card-row-label" }, "Organization"), h("div", { class: "card-row-picks" },
        option(checkbox({ checked: true }), "Read the organization"), option(checkbox(), "Manage members"))),
      h("footer", { class: "card-footer" }, secondaryButton("Discard"), primaryButton("Save"))),
    ["success", "danger"].map((t) => h("section", { class: "card card-" + t }, h("header", { class: "card-header" }, h("h2", { class: "card-title" }, t === "success" ? "Key made" : "Danger zone")),
      h("div", { class: "card-body" }, t === "success" ? "A card that announces a thing done, shown once." : "Steps that can't be undone."))),
    h("section", { class: "card" }, [["", 0.41, "1,240 of 3,000"], [" meter-warning", 0.87, "2,610 of 3,000"], [" meter-danger", 1, "3,000 of 3,000"], [" meter-success", 1 / 3, "1 of 3", "Files viewed"]].map(([t, share, value, label = "Job minutes"]) =>
      h("div", { class: "card-row" }, h("div", { class: "meter" + t }, h("div", { class: "meter-head" }, h("span", { class: "meter-label" }, label), h("span", { class: "meter-value" }, value)),
        h("div", { class: "meter-track" }, h("span", { class: "meter-bar", style: "width: " + share * 100 + "%" })), h("div", { class: "meter-share" + t }, h("span", { class: "meter-bar", style: "width: " + share * 100 + "%" })))))),
    h("div", { class: "resize-handle", role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": "Resize handle" }, h("span", { class: "resize-handle-grip" })),
    h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", {}, "Repository"), h("th", { class: "cell-number" }, "Total"), h("th", { "aria-label": "Actions" }))),
      h("tbody", {}, h("tr", {}, h("td", { class: "cell-two-lines" }, h("span", {}, "deploy-bot"), h("code", {}, "cbk_…3hWH")), h("td", { class: "cell-number" }, "1.2 GiB"),
        h("td", { class: "cell-actions" }, ghostButton("Rotate", { size: "xs" }), ghostButton("Revoke", { size: "xs" }))),
        h("tr", { class: "row-muted" }, h("td", { class: "cell-two-lines" }, h("span", {}, "old-bot"), h("code", {}, "cbk_…9QxA")), h("td", { class: "cell-number" }, "revoked yesterday"), h("td", {})),
        h("tr", {}, h("td", { class: "cell-two-lines" }, icon("folder-git-2"), h("code", {}, "website"), h("span", {}, "The project's website and its docs, which a two-line cell with an icon truncates.")),
          h("td", { class: "cell-number" }, "4 · 2 ready"), h("td", {})),
        h("tr", { class: "row-selected" }, h("td", {}, "The row a pane shows"), h("td", { class: "cell-number" }, "340 MiB"), h("td", {})),
        h("tr", { class: "drop-line-before" }, h("td", {}, "The row a dragged one would come before"), h("td", { class: "cell-number" }, "12 MiB"), h("td", {})),
        h("tr", { class: "row-dragging" }, h("td", {}, "The row being dragged"), h("td", { class: "cell-number" }, "7 MiB"), h("td", {})))),
    h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", {}, "Issue"), h("th", {}, "Assignee"), h("th", {}, "Branch"))),
      h("tbody", {}, h("tr", {}, h("td", {}, h("span", { class: "cell-issue" }, toned(icon("circle-dot", "Open"), "success"), keyLink("KF-42"),
        h("span", { class: "cell-issue-subject" }, "Show pushes in the UI before the Git client returns"), h("span", { class: "tag tone-info" }, "Git"))),
        h("td", {}, h("span", { class: "cell-person" }, h("span", { class: "avatar" }, icon("user")), "Noa Levi")), h("td", { class: "cell-mono" }, h("span", { class: "cell-branch" }, h("a", { href: "#" }, "feature/push-worker"), iconButton("copy", "Copy branch name feature/push-worker")))),
        h("tr", {}, h("td", {}, h("span", { class: "cell-issue" }, toned(icon("circle-slash", "Canceled"), "neutral"), keyLink("KF-51"), h("span", { class: "cell-issue-subject" }, "Public repositories"))),
          h("td", {}, h("span", { class: "cell-unassigned" }, "Unassigned")), h("td", {}, h("span", { class: "cell-unassigned" }, "–"))))),
    h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", {}, "Issue"), h("th", { style: "min-width: 160px" }, "Progress"))),
      h("tbody", {}, h("tr", {}, h("td", {}, h("span", { class: "cell-issue" }, epicLine("KF-70"), h("span", { class: "cell-issue-subject" }, "Sign in with a passkey"))),
        h("td", {}, h("span", { class: "cell-progress" }, progress(40, "2 of 5")))))),
    h("div", { class: "table-group-header" }, statusIcon(issueStatuses.in_progress), h("span", { class: "table-group-label" }, "In progress"), h("span", { class: "table-group-count" }, "2")),
    h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", { draggable: "true" }, "Issue", h("span", { class: "table-resize", "aria-hidden": "true" })), h("th", {}, "Status"), h("th", {}, "Labels"))),
      h("tbody", {}, groupRow(1, true, "Todo", 1), groupRow(2, true, "Noa Levi", 1),
        h("tr", {}, h("td", {}, h("span", { class: "cell-issue" }, keyLink("KF-55"), h("span", { class: "cell-issue-subject" }, "CLI login"))),
          h("td", { class: "cell-menu" }, valueButton([statusIcon(issueStatuses.todo), h("span", {}, "Todo")], { size: "xs" })),
          h("td", {}, h("span", { class: "cell-tags" }, h("span", { class: "tag tone-info" }, "cli"), h("span", { class: "tag tone-neutral" }, "docs")))),
        groupRow(1, false, "Backlog", 2))),
    h("div", { class: "specimens-row" }, h("div", { class: "board-cell" }, issueCard("KF-61", "Rotate API keys without a sign-out", " issue-card-selected"), issueCard("KF-42", "Show pushes before the client returns")),
      h("div", { class: "board-cell" }, h("article", { class: "issue-card" }, h("div", { class: "issue-card-head" }, epicLine("KF-70"), h("span", { class: "avatar" }, icon("user"))), h("span", { class: "issue-card-title" }, "Sign in with a passkey"),
        h("div", { class: "issue-card-progress" }, progress(40, "2 of 5"))),
      h("article", { class: "issue-card" }, h("div", { class: "issue-card-head" }, keyLink("KF-71")), h("span", { class: "issue-card-title" }, "Keep a passkey for each person"),
        h("div", { class: "issue-card-epic" }, icon("boxes"), subjectLine("Sign in with a passkey")))),
      h("div", { class: "board-cell board-cell-over" }, issueCard("KF-66", "Rotate a webhook's secret without losing an event", " issue-card-dragging"), issueCard("KF-67", "The card a dragged one would come after", " drop-line-after"))),
    h("section", { class: "card" }, h("div", { class: "facts" },
      h("div", { class: "fact-row" }, h("span", { class: "fact-label" }, "Status"), h("div", { class: "fact-value" }, valueButton([statusIcon(issueStatuses.in_progress), "In progress"], { size: "xs", menu: true }))),
      h("div", { class: "fact-row" }, h("span", { class: "fact-label" }, "Priority"), h("div", { class: "fact-value" }, valueButton(h("span", { class: "fact-mixed" }, "Mixed"), { size: "xs", glyph: "ellipsis", menu: true }))),
      h("div", { class: "fact-row" }, h("span", { class: "fact-label" }, "Created"), h("div", { class: "fact-value" }, "Oct 27, 2026 by Arik Kfir")),
      h("div", { class: "fact-row fact-row-person" }, h("span", { class: "fact-label" }, "Name"), h("div", { class: "fact-value" }, h("span", { class: "avatar avatar-32" }, icon("user")),
        h("div", { class: "fact-person" }, h("span", { class: "fact-person-name" }, "Noa Levi"), h("span", { class: "fact-person-email" }, "noa@example.com")))),
      h("div", { class: "fact-row fact-row-code" }, h("span", { class: "fact-label" }, "From task"), h("div", { class: "fact-value" }, "#16 · feature/push-worker")),
      h("div", { class: "fact-row fact-row-who" }, h("span", { class: "fact-label" }, "Generated by"), h("div", { class: "fact-value" },
        h("span", { class: "avatar avatar-agent" }, icon("bot")), h("span", {}, "Builder"))))),
    h("ol", { class: "list" }, h("li", { class: "event-row" }, h("span", {}, "Arik Kfir assigned Builder · moved it to In progress"), h("time", {}, "yesterday"))),
    h("div", { class: "swatches" }, ["info", "success", "warning", "danger"].map((tone, i) =>
      h("span", { class: "swatch" + (i === 0 ? " is-chosen" : "") }, h("span", { class: "tag tone-" + tone }, icon("check"), h("span", {}, "bug"))))),
    h("section", { class: "card" }, [["push-timeout.png", "Picture · 44 KiB · Arik Kfir, yesterday", true, true], ["push-worker.log", "Text · 1.8 MiB · Builder, 12 minutes ago", true],
      ["customer-report.pdf", "File · 640 KiB · Arik Kfir, 2 minutes ago", false]].map(([name, meta, open, picture]) => h("div", { class: "file-row" },
      h("span", { class: "file-row-lead" }, picture ? h("img", { src: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32"><path fill="#0d1520" d="M0 0h48v32H0z"/></svg>'), alt: "" }) : icon("file")),
      h("div", { class: "file-row-text" }, h("a", { class: "file-row-name", href: "#" }, name), h("span", { class: "file-row-meta" }, meta)),
      h("div", { class: "file-row-actions" }, h("span", { class: "tag" }, icon(open ? "users" : "lock"), open ? "Everyone who reads this issue" : "Its own access"),
        open ? null : ghostButton("Open to readers", { size: "xs" }), iconButton("ellipsis", "More for " + name))))),
    h("ul", { class: "list" }, [["Builder", "Implementing KF-57 on agent/kf-57-annotation-api", "Working", "info"], ["Reviewer", "Reviews every push", "Watching", "ai"],
      ["Researcher", "Waiting for a task", "Idle", "neutral"]].map(([name, does, word, tone]) => h("li", { class: "agent-row" }, h("span", { class: "avatar avatar-agent avatar-24" }, icon("bot")),
      text(name, does), h("span", { class: "tag tone-" + tone }, word)))),
    agentAtWork(), h("section", { class: "card" }, h("div", { class: "card-body" }, planAnswers())),
    h("ul", { class: "list" }, [["circle-x", "danger", "dana", true, ["Hasn’t reviewed ", commitSample("9f3c2e1")], null],
      ["circle-alert", "warning", "Security", true, ["Changes requested on ", commitSample("9f3c2e1"), " · task #14"], "Review again"],
      ["loader-circle", "info", "Migrations", false, ["Reviewing ", commitSample("9f3c2e1"), " · task #16"], null],
      ["circle-pause", "neutral", "Reviewer", false, "Waiting for a member to start it · task #15", "Start review"]].map(([glyph, tone, name, required, detail, action]) =>
      h("li", { class: "reviewer-row" }, toned(icon(glyph), tone), principal({ id: name, displayName: name, username: name.toLowerCase() }, { agent: name !== "dana" }), required ? h("span", { class: "tag" }, "Required") : null,
        h("span", { class: "reviewer-row-detail" }, detail), action ? ghostButton(action, { size: "xs" }) : null))),
    h("section", { class: "card" }, h("ol", { class: "activity-list" },
      h("li", { class: "activity-item" }, h("span", { class: "avatar" }, icon("user")), h("span", {}, "Noa Levi approved ", commitSample("3c9d0e2"), " on fix/sign-in-redirect"), h("time", {}, "4 min")),
      h("li", { class: "activity-item" }, h("span", { class: "avatar avatar-machine" }, icon("cog")), h("span", {}, "Job deliver synced environment main to ", commitSample("9f3c2e1")), h("time", {}, "1 h")))));
}
