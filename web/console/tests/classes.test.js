// Tests that the Console's modules and stylesheets name the same classes: a class without a rule draws nothing and says
// nothing, as a rule for a class nobody writes does, so a component renamed in Figma would lose its look unseen. The
// classes of a component (assets/ui/) are its builder's to write and its stylesheet's to draw. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";
import * as actions from "../public/assets/lib/ui/actions.js";
import { checkbox, copyField, editableWord, formField, option, optionsField, radio, searchField, select, selectBox, sentence, showError, switchControl, textArea, textField,
  wordPanel } from "../public/assets/lib/ui/forms.js";
import { agentAvatar, avatarStack, machineAvatar, personAvatar, principal, principalCard, principalFace, unclaimedAvatar } from "../public/assets/lib/ui/people.js";
import { codeChip, key, pill, statusDisc, statusIcon, statusWord } from "../public/assets/lib/ui/status.js";

const root = new URL("../", import.meta.url);

// ruledIn are the classes the selectors of css name.
const ruledIn = (css) => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)].flatMap(([, selectors]) => [...selectors.replace(/"[^"]*"/g, "").matchAll(/\.([a-z][\w-]*)/g)].map(([, name]) => name)));

// withoutStates is css without its selectors that hold only in a state, by a pseudo-class or an attribute.
const withoutStates = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/[^{}]+(?=\{)/g, (selectors) => selectors.replace(/\((?:[^()]|\([^()]*\))*\)/g, "").split(",").filter((selector) => !/[:[]/.test(selector)).join(","));

// withoutComments is a module's source without its comments' lines.
const withoutComments = (source) => source.replace(/^\s*\/\/.*$/gm, "");

// stringsIn are the strings source holds, what a template's ${} holds as *.
const stringsIn = (source) => [...source.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`([^`]*)`/g)].map(([, double, single, template]) => double ?? single ?? template.replace(/\$\{[^}]*\}/g, "*"));

// expressionAt is the expression source holds at start, up to the comma, the semicolon or the bracket that ends it.
// With list, its commas are part of it, as in a call's arguments.
function expressionAt(source, start, list) {
  let depth = 0;
  let quote = "";
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (`"'\``.includes(c)) quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && --depth < 0) return source.slice(start, i);
    else if (!depth && (c === ";" || (c === "," && !list))) return source.slice(start, i);
  }
  return source.slice(start);
}

// writtenIn are the classes a module's source puts on an element, in a class attribute or by classList and className. A
// part of a name that code completes ends, or starts, with a dash: "tone-" of "tone-" + tone.
const writtenIn = (source) => new Set([...source.matchAll(/\bclass(?:Name)?: |\bclassName \+?= |\bclassList\.(add|remove|toggle|replace)\(|\bclass="([^"]*)"/g)]
  .flatMap(({ 0: found, 1: call, 2: markup, index }) => (markup !== undefined ? [markup]
    : stringsIn(expressionAt(source, index + found.length, Boolean(call)).replace(/[!=]== "[^"]*"/g, ""))))
  .flatMap((classes) => classes.split(/\s+/)).map((name) => name.replace(/\*.*$/, "")).filter((name) => /^-?[a-z][\w-]*$/.test(name)));

// named says whether name, or a part of one that code completes, is among names.
const named = (name, names) => (name.endsWith("-") ? names.some((n) => n.startsWith(name)) : name.startsWith("-") ? names.some((n) => n.endsWith(name)) : names.includes(name));

test("ruledIn", () => {
  const css = `/* .gone */ .card > a:hover, .menu:not(.menu-panel) { margin: 0.5px; } @media (min-width: 1px) { .tab[href$=".pdf"] { color: red; } }`;
  assert.deepEqual([...ruledIn(css)], ["card", "menu", "menu-panel", "tab"]);
});

test("withoutStates", () => {
  const css = `.card, .card-note:hover { margin: 0; } :is(.menu, .tab):not(.open, :focus) { color: red; } .tab[aria-current] > .icon, .menu > .tab { color: blue; }`;
  assert.deepEqual([...ruledIn(withoutStates(css))], ["card", "menu", "tab"]);
});

test("writtenIn", async (t) => {
  const cases = [
    { name: "an attribute", source: `h("p", { class: "card card-note", title: "a title" }, "words")`, want: ["card", "card-note"] },
    { name: "an attribute that a condition picks, by another string", source: `h("p", { class: "row" + (kind === "epic" ? " row-epic" : "") })`, want: ["row", "row-epic"] },
    { name: "a name that code completes at its end, or at its start", source: `h("p", { class: "tag tone-" + tone }); h("p", { class: kind + "-header" })`, want: ["tag", "tone-", "-header"] },
    { name: "a template", source: "h(\"p\", { class: `tag tag-${size}` })", want: ["tag", "tag-"] },
    { name: "classList and className", source: `el.classList.toggle("open", on); el.classList.add("a", "b"); el.className = "menu";`, want: ["open", "a", "b", "menu"] },
    { name: "an element of React's", source: `jsx("p", { className: "card card-note", children: "words" })`, want: ["card", "card-note"] },
    { name: "markup", source: `el.innerHTML = '<span class="icon icon-spin"></span>'`, want: ["icon", "icon-spin"] },
    { name: "another attribute, a list and a comment's end", source: `h("p", { title: "card", class: ["a", b ? "c" : ""].join(" ") }, icon("d"))`, want: ["a", "c"] },
  ];
  for (const { name, source, want } of cases) await t.test(name, () => assert.deepEqual([...writtenIn(source)], want));
});

// lookedForIn are the classes that source's selectors name.
const lookedForIn = (source) => stringsIn(source).flatMap((text) => [...text.matchAll(/\.([a-z][\w-]*)/g)].map(([, name]) => name));

const texts = (directory, extension) => new Map(readdirSync(new URL(directory, root), { recursive: true }).filter((path) => path.endsWith(extension) && !/^(frames\/designs|vendor)\b/.test(path))
  .map((path) => [path, readFileSync(new URL(directory + path, root), "utf8")]));
// A design page's drawings have a stylesheet of their own, and so has an outside package.
const sheets = [...texts("public/assets/", ".css")].map(([path, css]) => ({ path, ruled: [...ruledIn(css)] }));
const modules = [...texts("public/assets/", ".js")].map(([path, source]) => ({ path, source: withoutComments(source) }));
// The catalogue also lists the classes it shows, for a person to read.
const catalogue = "pages/help.js";
const page = readFileSync(new URL("public/index.html", root), "utf8");
const tests = [...texts("tests/", ".test.js").values()].map(withoutComments);
const ruled = sheets.flatMap((sheet) => sheet.ruled);
// A component's stylesheet also rules an icon in it, whose class is icon()'s (lib/icons.js) and every page's to name, and
// the marks of a change, which the API writes into a document (internal/adapters/markdown/diff.go).
const componentClasses = sheets.filter(({ path }) => path.startsWith("ui/")).flatMap((sheet) => sheet.ruled).filter((name) => name !== "icon" && !name.startsWith("md-"));
// The components of an MDX page's document are built in the worker that renders the page, which can load no module of
// lib/ui/.
const isBuilder = (path) => path.startsWith("lib/ui/") || path === "frames/starlight.js";

test("every class a module writes has a rule, or someone who looks for it", () => {
  const lookedFor = [...modules.filter(({ path }) => path !== catalogue).map(({ source }) => source), ...tests].flatMap(lookedForIn).concat(tests.flatMap(stringsIn));
  const lost = modules.flatMap(({ path, source }) => [...writtenIn(source)].filter((name) => !named(name, ruled) && !lookedFor.includes(name)).map((name) => path + ": " + name));
  assert.deepEqual(lost, []);
});

test("every class a stylesheet has a rule for is written", () => {
  // A word with a dash is a class wherever a module holds it, such as a table's. A word alone is one only where a class
  // is written, or in a builder, which passes it on.
  const written = modules.concat({ path: "index.html", source: page }).flatMap(({ path, source }) => [...writtenIn(source),
    ...(path === catalogue ? [] : stringsIn(source)).flatMap((text) => text.replace(/\*.*$/, "").split(/[^\w-]+/)).filter((word) => /^[a-z][\w]*-/.test(word) || isBuilder(path))]);
  const parts = [...new Set(written)].filter((name) => name.startsWith("-") || name.endsWith("-"));
  const unwritten = sheets.flatMap((sheet) => sheet.ruled.filter((name) => !written.includes(name) && !parts.some((part) => named(part, [name]))).map((name) => sheet.path + ": " + name));
  assert.deepEqual(unwritten, []);
});

test("a component's classes are its builder's to write", () => {
  const byHand = modules.filter(({ path }) => !isBuilder(path)).flatMap(({ path, source }) => {
    const words = stringsIn(source).flatMap((text) => text.split(/\s+/)).filter((word) => word.includes("-"));
    return [...new Set([...writtenIn(source), ...words])].filter((name) => componentClasses.includes(name)).map((name) => path + ": " + name);
  });
  assert.deepEqual(byHand, []);
});

test("no module's or page's stylesheet names a component's class", () => {
  const styled = sheets.filter(({ path }) => /^(lib|pages)\//.test(path)).flatMap((sheet) => sheet.ruled.filter((name) => componentClasses.includes(name)).map((name) => sheet.path + ": " + name));
  assert.deepEqual(styled, []);
});

test("only what is an agent's, or an agent does, is violet", () => {
  // Agents' own: the tone and the parts named after them, what they do in a terminal, and the way to ask one.
  const isAgents = (selector) => /\.(terminal|[\w-]+-(ai|agent|ask))(?![a-z])/.test(selector);
  const violet = [...texts("public/assets/", ".css")].flatMap(([path, css]) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*var\(--color-(?:status-ai|avatar-agent)-[^{}]*\}/g)]
    .flatMap(([, selectors]) => selectors.trim().split(/,\s*/)).filter((selector) => /\./.test(selector) && !isAgents(selector)).map((selector) => path + ": " + selector));
  assert.deepEqual(violet, []);
});

// classesOf are the classes of el and of all it holds.
const classesOf = (el) => [...el.className.split(" "), ...el.children.flatMap(classesOf)];

// drawnActions, drawnForms and drawnStatusAndPeople are what the builders of a family draw, in every type, size, tone
// and state that changes a class.
function drawnActions() {
  const { iconButton, link, segmentedControl, facet, tile, filterChip, showBusy } = actions;
  const buttons = Object.entries(actions).filter(([name]) => name.endsWith("Button") && name !== "iconButton").map(([, build]) => build);
  const busy = buttons[0]("Save");
  showBusy(busy);
  return [busy, ...buttons.flatMap((build) => ["l", "m", "s", "xs"].map((size) => build("Save", { size }))),
    ...["ghost", "soft", "outlined", "inverse", "primary"].flatMap((type) => [40, 36, 32, 28, 24].map((size) => iconButton("x", "Close", { type, size }))),
    ...[false, true].map((inSentence) => link("See all", "/", { inSentence })),
    ...["m", "s"].map((size) => segmentedControl("State", [{ value: "active", words: "Active", count: 1 }], "active", () => {}, { size })),
    facet("Ready", { count: 1 }), tile("Changes", "6 files"),
    ...["neutral", "warning"].map((tone) => filterChip(["Status", "is", "Todo"], { tone, open() {}, remove() {} }))];
}
function drawnForms() {
  const refused = formField("Name", checkbox(), "What it is for");
  showError(refused, "What to do about it");
  return [refused, ...["l", "s"].flatMap((size) => [textField({ size, code: true }), textArea({ size, code: true }), selectBox(select([["a", "A"]], { size })), copyField("cbk_1", { size })]),
    sentence(editableWord("Address", "acme", { code: true })), wordPanel(formField("Address", textField()), () => {}, () => {}),
    ...["m", "s"].map((size) => searchField("Find a repository", () => {}, { size })),
    optionsField("Who may read it", [option(checkbox(), "What it picks", "What it means"), option(radio(), "What it picks"), option(switchControl(), "What it picks")], "What it is for")];
}
function drawnStatusAndPeople() {
  const tones = ["neutral", "info", "success", "warning", "danger", "ai"];
  const faces = [20, 24, 28, 32, 36, 40].map((size) => personAvatar("Noa Levi", { size }));
  return [...[...tones, "quiet", "merged"].map((tone) => pill("Passed", { tone })), ...["m", "s"].flatMap((size) => [...tones, "merged"].map((tone) => statusWord(tone, "check", "Passed", { size }))),
    ...[16, 14].flatMap((size) => [...tones, "merged"].map((tone) => statusIcon(tone, "check", "Passed", { size }))), ...[24, 32, 40].flatMap((size) => tones.map((tone) => statusDisc(tone, "check", { size }))),
    codeChip("main"), key("⌘K"), ...["present", "working", "free"].map((state) => agentAvatar("Builder", { state })), machineAvatar("ci/test"), unclaimedAvatar(), ...[24, 28].map((size) => avatarStack("Who works on it", faces, { size })),
    principal(null, "Noa Levi"), principalFace(faces[0]), principalCard(faces[0], "Noa Levi", { username: "noa", words: "What it does." })];
}

// A name that code completes, such as "button-" + type, passes the tests above whatever completes it, so each builder
// is drawn here.
for (const [sheet, drawn] of [["ui/actions.css", drawnActions], ["ui/forms.css", drawnForms], ["ui/status-and-people.css", drawnStatusAndPeople]]) {
  test(sheet + " rules each class its builders write, at rest too, and no other", () => {
    // A component may hold one of another family, such as a Search field's Icon button.
    const others = ["icon", "icon-spin", ...sheets.filter(({ path }) => path.startsWith("ui/") && path !== sheet).flatMap((other) => other.ruled)];
    const written = [...new Set(drawn().flatMap(classesOf))].filter((name) => name && !others.includes(name)).sort();
    const css = readFileSync(new URL("public/assets/" + sheet, root), "utf8");
    assert.deepEqual([css, withoutStates(css)].map((rules) => [...ruledIn(rules)].filter((name) => name !== "icon").sort()), [written, written]);
  });
}
