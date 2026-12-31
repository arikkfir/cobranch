// What holds a page's words and its lists, as Figma's Components page draws it (ui/containers.css): the headers of a page
// and of its sections, the sentences that say how things stand, the Panel of a page that stands alone, the Card that most
// of a page is, with its rows, facts, events and wells, a Notice over what it is about, and an Empty state in place of
// what isn't there. Every page draws them here, so a change to their markup is one change.

import { logo, mark } from "../brand.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { replaceKeeping } from "../keepstate.js";
import { initialsOf } from "./people.js";
import { statusDisc } from "./status.js";

// classed is a component's class with layoutClass, which a page sets its layout by.
const classed = (component, layoutClass) => component + (layoutClass ? " " + layoutClass : "");

// sayWhole gives el the whole of each of lines whose words are cut as its title, and none while nothing is.
function sayWhole(el, ...lines) {
  const cut = lines.filter((line) => line.scrollWidth > line.clientWidth);
  if (cut.length) el.setAttribute("title", cut.map((line) => line.textContent).join(" \u00b7 "));
  else el.removeAttribute("title");
}

// cutWords are the attributes of a link or a button whose words, in its part line, are cut to that one's width: the pointer
// on it, or the keyboard once it reaches it, finds the whole of them in its tooltip.
export function cutWords(line) {
  const say = ({ currentTarget }) => sayWhole(currentTarget, line);
  return { onpointerenter: say, onfocus: say };
}

// cutLine are the attributes of a line whose words are cut to its width. The pointer over one finds the whole of them in
// its tooltip. A link in it that the keyboard reaches moves into its view, whole, which a browser does only for one that
// is out of it altogether, and the line starts over once it leaves.
export const cutLine = {
  onpointerenter: ({ currentTarget: line }) => sayWhole(line, line),
  onfocusin: ({ target, currentTarget: line }) => { if (target !== line && target.matches(":focus-visible")) target.scrollIntoView({ block: "nearest", inline: "nearest" }); },
  onfocusout: ({ currentTarget: line }) => { line.scrollLeft = 0; },
};

// pageTitle is the title of a page, its one h1; code sets a branch's name in code type, and large is for the page of one thing to
// read, such as an issue.
export const pageTitle = (content, { code = false, large = false } = {}) => h("h1", { class: "page-header-title" + (code ? " page-header-code" : "") + (large ? " page-header-title-large" : "") }, content);

// pageHeader is a Page header, the top of a page's content: its title, a line on what the page holds, and its actions at
// the end, Buttons of size m, or l beside a story, primary last. lead is the avatar of whom the page is about, glyph an icon ahead of the
// title, and mark what stands after it, such as a Pill. With cut, a description longer than its line is
// cut. story, in place of a description, is for the page of one thing that happened, such as a task: a sentence or two on
// how it came to be, under a larger title. large is for a place that holds pages of its own, as a repository does: its name leads them all, and standing, a
// sentence on how it stands, takes the description's place on a phone. marksOver has what stands after the title stand over
// it there, on a line of its own, for a title that takes more than one.
export const pageHeader = ({ lead, glyph, title, code, mark, description, cut = false, story, large = false, standing, marksOver = false, actions }) => h("header", { class: "page-header" + (lead ? " page-header-led" : "") + (story ? " page-header-told" : "") + (large ? " page-header-large" : "") + (marksOver ? " page-header-marks-over" : "") }, lead,
  h("div", { class: "page-header-text" },
    h("div", { class: "page-header-line" }, glyph ? icon(glyph) : null, pageTitle(title, { code }), mark),
    description ? h("p", { class: "page-header-description" + (cut ? " page-header-cut" : ""), ...(cut ? cutLine : {}) }, description) : null, story ? h("p", { class: "page-header-story" }, story) : null, standing ? h("p", { class: "page-header-standing" }, standing) : null),
  actions ? h("div", { class: "page-header-actions" }, actions) : null);

// factsHeader is a Page header that holds facts, for the page of one thing to read, such as an artifact: its title, over
// marks, which tell at a glance what it is, such as its kind, and facts, what is true of it, each a few words, with what can
// be done with it at the end, as pageHeader has it. On a phone the marks stand over the title.
export const factsHeader = ({ title, marks = [], facts = [], actions = [] }) => h("header", { class: "page-header page-header-facts" },
  h("div", { class: "page-header-text" }, pageTitle(title, { large: true }), marks.filter(Boolean).map((mark) => h("span", { class: "page-header-mark" }, mark)),
    facts.filter(Boolean).map((words) => h("span", { class: "page-header-fact" }, words))),
  actions.some(Boolean) ? h("div", { class: "page-header-actions" }, actions) : null);

// sectionTitle is the title of a section of a page, an h2, whose id names what the title labels.
export const sectionTitle = (content, attrs) => h("h2", { class: "section-header-title", ...attrs }, content);

// sectionHeader is a Section header: what the cards under it have in common, a line on them, and their actions at the end.
export const sectionHeader = (title, description, ...actions) => h("header", { class: "section-header" },
  h("div", { class: "section-header-text" }, sectionTitle(title), description ? h("p", { class: "section-header-description" }, description) : null),
  actions.some(Boolean) ? h("div", { class: "section-header-actions" }, actions) : null);

// hero is a Hero, the one sentence that an area opens with, which is its page's title: what is true now, then the rest of
// it, if any, muted, or with waits in the warning's ink, where the rest waits for the viewer, or in tone, where it says how
// the thing that the page is about stands; leadTone has the first words in a tone, in the rest's stead. over is the line
// over it, when and where, under a line on what else there is, and actions are what can be done about it, under them. end
// stands beside it: a control that changes what it tells of, such as the period, or what makes one more of what the page
// lists. size is l, or m for the page of one thing among others, such as an environment or a file. lead, an avatar of 64,
// stands before a sentence on whom the page is about, and one of 88, of size l, before a person's name, whose rest is their
// username, in code. underWaits ends the line under them, in the warning's ink, with what waits for the viewer. greeting is
// a line over it that greets the viewer: a phone, which has room for less, opens the sentence with it and leaves out the rest, and
// with waits sets the first words themselves in the warning's ink there.
export const hero = (now, rest, { over, greeting, under, underWaits, waits = false, leadTone, tone, actions, end, size = "l", lead } = {}) => {
  const title = h("h1", { class: "hero-title" }, leadTone ? h("span", { class: "hero-lead-toned tone-" + leadTone }, now) : now, rest ? [" ", h("span", { class: "hero-rest" + (waits && !greeting ? " hero-rest-waits" : "") + (tone ? " hero-rest-toned tone-" + tone : "") }, rest)] : null);
  const more = under || underWaits ? h("p", { class: "hero-under" }, under, underWaits ? [" ", h("strong", { class: "hero-under-waits" }, underWaits)] : null) : null, words = lead ? h("div", { class: "hero-text" }, title, more) : title;
  return h("header", { class: "hero" + (size === "m" ? " hero-m" : "") + (end ? " hero-ended" : "") + (lead ? " hero-led" : "") + (greeting ? " hero-greeting" + (waits ? " hero-greeting-waits" : "") : "") }, over || greeting ? h("p", { class: "hero-over" }, over || greeting) : null,
    end || lead ? h("div", { class: "hero-line" }, lead, words, end) : words, lead ? null : more, actions ? h("div", { class: "hero-actions" }, actions) : null);
};

// pageHero is all that a page says when it has nothing else to show: a Hero, over what can be done about it, Buttons of
// size l, with a note beside them.
export const pageHero = (now, rest, actions, note) => h("div", { class: "page-hero" }, hero(now, rest),
  h("div", { class: "page-hero-actions" }, actions, note ? h("p", { class: "page-hero-note" }, note) : null));

// statusSentence is a Status sentence: how the thing that a page or a card is about stands, in its tone, then why, muted,
// and at its end what to do about it. The icon glyph names, if any, leads it in a disc, which says nothing by itself.
export const statusSentence = (tone, glyph, standing, why, ...actions) => h("div", { class: "status-sentence status-sentence-" + tone }, glyph ? statusDisc(tone, glyph) : null,
  h("p", { class: "status-sentence-words" }, h("strong", { class: "status-sentence-standing" }, standing), why ? [" ", why] : null), actions);

// leadSentence is a Lead sentence, how what a page lists stands, under its title: lead, what is true first, then rest, the
// muted words after it. A part of them is words, an element or { words, key, href, waits, code }: one with an href, and a
// key that tells it from the others, is a link that narrows the list to what it stands for, or opens it. One that waits
// for a person is in the warning's ink, one in code names what is wrong, in danger's, and one of a tone is in its. lead may be
// such parts too. tag is h2 where the sentence is its section's title. showLead has el, one of them, say something else, and
// the link that has the focus keeps it.
export const leadSentence = (lead, rest = [], { tag = "p" } = {}) => h(tag, { class: "lead-sentence" }, leadParts(lead, rest));
export const showLead = (el, lead, rest = []) => replaceKeeping(el, leadParts(lead, rest));
const leadParts = (lead, rest) => [h("strong", { class: "lead-sentence-lead" }, [lead].flat().map(leadPart)), ...(rest.length ? [h("span", {}, " ", [rest].flat().map(leadPart))] : [])];
const leadPart = (part) => {
  const { words, key, href, tone, waits = false, code = false, ...attrs } = part;
  const classes = [href ? "lead-sentence-part" : "", waits ? "lead-sentence-waits" : "", tone ? "lead-sentence-toned tone-" + tone : "", code ? "lead-sentence-key" : ""].filter(Boolean).join(" ");
  return words === undefined ? part : classes ? h(href ? "a" : "span", { class: classes, "data-key": key, href, ...attrs }, words) : words;
};

// panel is a Panel, the main of a page without a shell around it, such as signing in: lead, the logo unless it is given
// something else or null, over the page's title and a text under it, then what the page asks. With centred, the title and
// its text stand under the middle of lead.
export const panel = ({ title, text, lead = logo(), centred = false }, ...body) => h("main", { class: "panel" }, lead,
  h("div", { class: "panel-text" + (centred ? " panel-text-centred" : "") }, h("h1", { class: "panel-title" }, title), text ? h("p", {}, text) : null), body);

// panelForm is what a panel asks, as one form, its parts as far apart as the panel's own.
export const panelForm = (attrs, ...body) => h("form", { class: "panel-form", ...attrs }, body);

// panelSection is one of the things a panel asks, under a title, with a few words across from it, meta, if any. One that
// is submitted is a form.
export const panelSection = (title, { meta, ...attrs }, ...body) => h(attrs.onsubmit ? "form" : "section", { class: "panel-section", ...attrs },
  h("div", { class: "panel-section-head" }, h("h2", { class: "panel-section-title" }, title), meta ? h("span", { class: "panel-section-meta" }, meta) : null), body);

// panelButtons are the Buttons of size l that a panel, or one of the things it asks, ends with, primary first: side by
// side, as wide as each other.
export const panelButtons = (...buttons) => h("div", { class: "panel-buttons" }, buttons);

// panelOr parts two things that a panel asks, of which its viewer does one.
export const panelOr = () => h("p", { class: "panel-or" }, "or");

// panelNote is a line under what a panel asks, on what comes of it; waits is for one on what waits for somebody else.
export const panelNote = (words, { waits = false, centred = false } = {}) => h("p", { class: "panel-note" + (waits ? " panel-note-waits" : "") + (centred ? " panel-note-centred" : "") },
  waits ? icon("clock") : null, h("span", {}, words));

// panelViewer is a panel's foot, who is signed in, by face, their avatar, and name, with what they can do about it:
// Buttons of size s.
export const panelViewer = (face, name, ...actions) => h("div", { class: "panel-viewer" }, face, h("span", { class: "panel-viewer-name" }, name), actions);

// waysIn are the Ways in of a panel, each a Way in: a link called name, led by lead, a person's avatar, or the name of an
// identity provider, whose first letter stands for it, with end, a word on it, if any, at its end.
export const waysIn = (ways) => h("ul", { class: "ways-in" }, ways.map((way) => h("li", {}, way)));
export const wayIn = ({ lead, name, end, ...attrs }) => h("a", { class: "way-in", ...attrs },
  typeof lead === "string" ? h("span", { class: "way-in-letter", "aria-hidden": "true" }, firstLetterOf(lead)) : lead, h("span", { class: "way-in-name" }, name), end);

// inkTile is an Ink tile, what stands for a thing that has no picture: the icon that glyph names, or name's first letter.
// small is for a row of a narrow column.
export const inkTile = ({ glyph, name, small = false }) => h("span", { class: "ink-tile" + (small ? " ink-tile-small" : ""), "aria-hidden": "true" }, glyph ? icon(glyph) : firstLetterOf(name));
const firstLetterOf = (name) => initialsOf(name).slice(0, 1);

// appAndPerson is an App and person, what an app that asks to act as someone is to them, at a glance: the app's tile, a line
// that comes to a stop halfway, and face, that person's avatar of size 40.
export const appAndPerson = (face) => h("div", { class: "app-and-person", "aria-hidden": "true" }, inkTile({ glyph: "square-terminal" }),
  h("span", { class: "app-and-person-line" }), h("span", { class: "app-and-person-stop" }), h("span", { class: "app-and-person-line app-and-person-next" }), face);

// invitations are the Invitations that wait for the viewer, in a Well under title, each an Invitation: name, the
// organization that asks for them, over terms, as what it does, and their answers side by side, Buttons of size s.
export const invitations = (title, rows) => h("section", { class: "well invitations" }, h("h2", { class: "invitations-title" }, title), h("ul", { class: "invitations-list" }, rows));
export const invitation = (name, terms, ...answers) => h("li", { class: "invitation" }, inkTile({ name }),
  h("div", { class: "invitation-text" }, h("h3", { class: "invitation-name" }, name), h("p", { class: "invitation-terms" }, terms)), h("div", { class: "invitation-answers" }, answers));

// arrival is an Arrival, the page of whoever comes in: beside its panel, a Panel without a lead of its own, Cobranch's mark
// over what it is for, lead and then rest, and line, a small Line of stops, which only pictures it; and foot, parts of the
// line under both.
export const arrival = ({ lead, rest, line }, panel, foot) => h("div", { class: "arrival" },
  h("div", { class: "arrival-body" }, h("header", { class: "arrival-beside" }, h("div", { class: "arrival-brand" }, mark("Cobranch"), h("span", { class: "arrival-name", "aria-hidden": "true" }, "Cobranch")),
    h("p", { class: "arrival-words" }, lead, " ", h("span", { class: "arrival-rest" }, rest)), h("div", { class: "arrival-line", "aria-hidden": "true" }, line)), panel),
  h("footer", { class: "arrival-foot" }, foot.map((part) => h("span", {}, part))));

// card is a Card: a surface of its own that holds one table, one list, one form or a few words, under a header when it
// has a title (cardHeader). One that is submitted is a form, and tag names another element than a section. A large one is
// one of the few that a page of figures is made of, with a larger title and more room at its sides.
export const card = ({ lead, title, mark, meta, actions, tag, large = false, class: layoutClass, ...attrs }, ...body) => h(tag || (attrs.onsubmit ? "form" : "section"),
  { class: classed("card" + (large ? " card-large" : ""), layoutClass), ...attrs }, title ? cardHeader({ lead, title, mark, meta, actions }) : null, body);

// sideCard is a Side card: a few facts (factsOf) or figures (figuresOf) of what the page beside it is about, with amount,
// the one that matters most, at the end of its title.
export const sideCard = (title, amount, ...body) => h("section", { class: "card side-card" }, h("header", { class: "side-card-header" }, h("h2", { class: "side-card-title" }, title),
  amount ? h("span", { class: "side-card-amount" }, amount) : null), body);

// cardHeader is a Card header, for a card that draws its header by itself, or again: lead, such as an avatar, then the
// title, with mark after it, such as a Status word, meta, a count or a few words on the card, and the actions at the end.
export const cardHeader = ({ lead, title, mark, meta, actions, class: layoutClass, ...attrs }) => h("header", { class: classed("card-header", layoutClass), ...attrs },
  lead, title ? h("h2", { class: "card-title" }, title) : null, mark, meta ? h("span", { class: "card-meta" }, meta) : null,
  actions ? h("div", { class: "card-actions" }, actions) : null);

// cardSection is a card's Section line, the title of one of several things that a card holds, with what it holds.
export const cardSection = (title, meta) => h("div", { class: "card-section" }, h("h3", { class: "card-section-title" }, title), meta ? h("span", { class: "card-meta" }, meta) : null);

// cardBody is what a card holds that is neither a table nor a list: words, a figure or a form's fields. One that is
// submitted is a form.
export const cardBody = (content, { class: layoutClass, ...attrs } = {}) => h(attrs.onsubmit ? "form" : "div", { class: classed("card-body", layoutClass), ...attrs }, content);

// cardFooter is a Card footer: what a form's or an editor's card can do, primary last.
export const cardFooter = (...actions) => h("footer", { class: "card-footer" }, actions);

// cardFootnote is a Card footer that says a word on what the card holds, and may end in an action.
export const cardFootnote = (words, ...actions) => cardFooter(h("p", { class: "card-footnote" }, words), ...actions);

// settingsCard is a Settings card, one part of the settings, or all that a page says of one thing, such as an environment: its
// title over a line on what it is about, with what can be done here across from them, primary last, then its content,
// Sentences (lib/ui/forms.js), a Status sentence, a list or its parts (cardPart), and at its foot a word on what else there is to
// know, which may end in an action.
export const settingsCard = ({ title, about, actions, foot, footAction }, ...content) => card({ class: "settings-card" },
  h("header", { class: "settings-card-header" }, h("div", { class: "settings-card-text" }, h("h2", { class: "settings-card-title" }, title), about ? h("p", { class: "settings-card-about" }, about) : null),
    [actions].flat().some(Boolean) ? h("div", { class: "settings-card-actions" }, actions) : null),
  content, foot ? h("footer", { class: "settings-card-foot" }, h("p", {}, foot), footAction) : null);

// cardPart is a Card part, one of the things that a Settings card about one thing says of it: its title, a caption, over content.
export const cardPart = (title, ...content) => h("section", { class: "card-part" }, h("h3", { class: "card-part-title" }, title), content);

// reportCard is a Report card, how one part of a thing went, such as a root of a delivery: the icon glyph names, the part's
// name and what became of it, says, as one sentence, over a line about it, with mark, its state in a Pill, across from them;
// then facts of it (fact), one after another in a strip, and its content, such as what it changed (lib/ui/data.js, objectChanges)
// and Card parts.
export const reportCard = ({ glyph, name, says, about, mark, facts = [] }, ...content) => card({ class: "report-card" },
  h("header", { class: "report-card-header" }, h("span", { class: "report-card-tile" }, icon(glyph)),
    h("div", { class: "report-card-text" }, h("h2", { class: "report-card-title" }, h("code", { class: "report-card-name" }, name), " ", says), about ? h("p", { class: "report-card-about" }, about) : null), mark),
  facts.some(Boolean) ? h("dl", { class: "facts facts-strip" }, facts) : null, content);

// well is a Well, a sunken part of a card or a notice: a few words, or with code, lines as they are written.
export const well = (content, { code = false } = {}) => h(code ? "pre" : "div", { class: "well" + (code ? " well-code" : "") }, content);

// hint is a Hint, words on the page itself that help whoever looks for what isn't there, after the icon glyph names.
export const hint = (glyph, ...words) => h("p", { class: "hint" }, icon(glyph), h("span", {}, words));

// listOf is a card's list of rows (listRow). flush is for one that stands in no card, such as a dialog's, whose rows'
// words line up with what is around it. onPage is for one that is what its page holds, such as a repository's artifacts:
// its rows stand on the page's own ground, the one pointed at rises off it, and a press anywhere on it follows its title's
// link, but for another link that it holds. Where such a list is narrow, as on a phone, what stands between a row's title and
// its end goes, unless the list stacks: then each part of a row stands on a line of its own, with how it stands beside its
// title, for a list whose rows' words say what no other place does. moving is for one on its page of what moves, whose rows
// have dots: a phone keeps those, and leads each row with whoever is behind it, the avatar at its end, in place of what
// leads it elsewhere, and leaves out its time.
export const listOf = (rows, { flush = false, onPage = false, stacks = false, moving = false } = {}) => h("ul", { class: "list" + (flush ? " list-flush" : "") + (onPage ? " list-on-page" : "") + (stacks ? " list-stacks" : "") + (moving ? " list-moving" : "") }, rows);

// listTitle is a List title, over a list or cards that stand on their page's own ground: words, and how many there are.
export const listTitle = (words, count) => h("h2", { class: "list-title" }, words, count === undefined ? null : [" ", h("span", { class: "list-title-count" }, count.toLocaleString())]);

// rowLink is how a row's link goes to href: within the Console for one of its paths, apart from it for an external
// one, and as the browser does for a download and for an address of the page's own, such as ?definition.
const rowLink = (href, external, download) => external ? { target: "_blank", rel: "noopener noreferrer" } : href?.startsWith("/") && download == null ? { "data-nav": "" } : {};

// listRow is a List row: its title, which href makes a link, with mark after it, such as a Pill, over meta, what more
// there is to say of it, and at its end how it stands and what can be done. lead, such as an avatar, stands before the
// title, as do glyph, an icon in a square, and picture, the address of a small picture. What is longer than its line is
// cut, unless wrapped, as a setting's words are, and those a page says nowhere else. line sets the meta beside the title,
// for a row of one line. code is for a name in code type, selected for the row that a pane or a form shows, and with whole
// the link is the whole row. An external href is out of the Console, so it opens apart from it. words are what a row on
// its page (listOf's onPage) says between its title and its end, words on one line or a picture of how the thing stands,
// which a phone has no room for: its title's tooltip says cut words whole, since its link lies over them. face, the avatar of
// whoever is behind them, stands before them. note, { words, tone }, stands under them, smaller, for what a row has to add,
// such as why its thing failed, in danger's tone; without words, it stands in their place. dots, a mini Line of stops, stand
// there instead of words, in no more room than they need. number tells the thing from others of its title, such as #1484,
// and stands after it, quieter. menu, the More button of a row with one end, such as a time, stands in that end's place while the row is pointed at or holds the focus, and beside it where nothing points.
export function listRow({ lead, glyph, picture, title, number, mark, href, external = false, whole = false, code = false, meta, words, dots, note, face, wrapped = false, line = false, selected, menu, class: layoutClass, ...attrs }, ...ends) {
  const classes = classed("list-row", [line ? "list-row-line" : null, menu && ends.flat(3).some(Boolean) ? "list-row-menued" : null, wrapped ? "list-row-wrapped" : null, layoutClass].filter(Boolean).join(" "));
  const ofLine = wrapped ? {} : cutLine;
  const said = words ? h(face ? "span" : "div", { class: face || note ? "list-row-said" : "list-row-words" }, words) : null;
  const noted = note ? h("div", { class: "list-row-note" + (note.tone ? " list-row-note-" + note.tone : "") }, note.words) : null;
  const between = noted ? h("div", { class: "list-row-words list-row-words-noted" }, said, noted) : face && said ? h("div", { class: "list-row-words list-row-words-led" }, face, said) : dots ? h("div", { class: "list-row-dots" }, dots) : said;
  const cutParts = [said, noted].filter(Boolean);
  const name = { class: "list-row-name", ...ofLine, ...(cutParts.length ? { onpointerenter: ({ currentTarget: line }) => sayWhole(line, line, ...cutParts) } : {}) };
  const named = number ? [title, " ", h("span", { class: "list-row-number" }, number)] : title;
  const parts = [lead, glyph ? h("span", { class: "list-row-icon" }, icon(glyph)) : null, picture ? h("img", { class: "list-row-picture", src: picture, alt: "", loading: "lazy" }) : null,
    h("div", { class: "list-row-text" }, h("div", { class: "list-row-title" + (code ? " list-row-code" : "") }, href && !whole ? h("a", { ...name, href, ...rowLink(href, external) }, named) : h("span", name, named), mark),
      meta ? h("div", { class: "list-row-meta", ...ofLine }, meta) : null), between, [ends, menu].flat(3).some(Boolean) ? h("div", { class: "list-row-ends" }, ends, menu) : null];
  const row = { class: classes, "aria-current": selected ? "true" : null, ...attrs };
  return whole ? h("li", {}, h("a", { ...row, href, ...rowLink(href, external, attrs.download) }, parts)) : h("li", row, parts);
}

// rowAside is a few words at a row's end, such as who may read it or when it ran; code sets a SHA or an amount in code
// type. width lines the ends of a list's rows up, by what they hold: a word, such as a Status word, a state, one without its
// icon, which stands at the row's very end, a time, or times, two lines of them, an element each, the first of which leads.
export const rowAside = (content, { code = false, width, class: layoutClass, ...attrs } = {}) =>
  h("span", { class: classed(["list-row-aside", code ? "list-row-aside-code" : null, width ? "list-row-aside-" + width : null].filter(Boolean).join(" "), layoutClass), ...attrs }, content);

// rowStanding is how the thing of a row stands, in the line under its title: word, in tone, then what more there is to say.
export const rowStanding = (tone, word, says) => [h("strong", { class: "row-standing tone-" + tone }, word), says ? [" \u00b7 ", says] : null];

// waitingCard is a Waiting card, a thing that waits for the viewer: face, the avatar of who is behind it, its name, which href
// makes a link to its page, about, a few more words on which one it is, such as its number, and why it waits: needs, a
// sentence, in tone on a phone, where it leads the card, and more on that. stops is how far it is, a slim Line of stops
// (lib/ui/data.js), and actions are what settles it, or leads to where it is settled.
export const waitingCard = ({ face, name, href, about = [], needs, tone, more, stops, actions = [], ...attrs }) => h("li", { class: "waiting-card tone-" + tone, ...attrs }, h("div", { class: "waiting-card-face" }, face),
  h("div", { class: "waiting-card-text" }, h("div", { class: "waiting-card-line" }, h("h3", { class: "waiting-card-name" }, h("a", { href, "data-nav": "" }, name)), about.map((words) => [" ", h("span", { class: "waiting-card-about" }, words)])),
    h("p", { class: "waiting-card-says" }, h("span", { class: "waiting-card-needs" }, needs), more ? [" ", h("span", { class: "waiting-card-more" }, more)] : null)),
  h("div", { class: "waiting-card-actions" }, actions), stops ? h("div", { class: "waiting-card-stops" }, stops) : null);
// waitingCards are Waiting cards under each other, which label names.
export const waitingCards = (label, cards) => h("ul", { class: "waiting-cards", "aria-label": label }, cards);

// sideSection is a Side section, one of the things to know that stand beside what a page holds, on the page's own ground: its
// rows, such as a flush list (listOf), Side lines or Events, under header, as sideHeader takes it, or its title alone. One
// without a title holds a header that its page draws by itself, or again.
export const sideSection = (header, ...content) => {
  const named = typeof header === "string" ? { title: header } : header;
  return h("section", { class: "side-section" }, named.title ? sideHeader(named) : null, content);
};

// sideHeader is a Side section's header: its small title, meta, a count or a few words on what it holds, and an action at
// its end, a Ghost button of size xs.
export const sideHeader = ({ title, meta, action }) => h("header", { class: "side-section-header" }, h("h2", { class: "side-section-title" }, title),
  meta ? h("span", { class: "side-section-meta" }, meta) : null, action);

// sideLines are Side lines, the things that a Side section holds, a line each (sideLine), or sideNote in their place, a
// line of words where there is none.
export const sideLines = (lines) => h("ul", { class: "side-lines" }, lines);
export const sideNote = (words) => h("p", { class: "side-note" }, words);

// sideLine is a Side line: the icon that lead names, or lead itself, such as a Status icon, then words, cut where they
// don't fit, and end, such as what copies them or a Pill. With key, such as an issue's, or href, the words are the name of a
// thing, with its key ahead of it, and href leads there. before says how the thing relates to what the section is about,
// ahead of its icon, in danger's ink where danger is set. more is the button of its menu, which shows once the line is
// pointed at or the keyboard is there. With byAgent the icon is in an agent's violet.
export const sideLine = (lead, words, { before, danger = false, key, href, more, end, byAgent = false, ...attrs } = {}) => h("li", { class: "side-line" + (byAgent ? " side-line-by-agent" : ""), ...attrs },
  before ? h("span", { class: "side-line-before" + (danger ? " side-line-danger" : "") }, before) : null, typeof lead === "string" ? icon(lead) : lead,
  h("span", { class: "side-line-words", ...cutLine }, key || href ? h(href ? "a" : "span", { class: "side-line-name", href, ...rowLink(href) }, key ? [h("code", { class: "side-line-key" }, key), " "] : null, words) : words),
  more ? h("span", { class: "side-line-more" }, more) : null, end);

// sideAside is a few words at a Side line's end, such as a file's size, and the icon after them.
export const sideAside = (...content) => h("span", { class: "side-line-aside" }, content);

// standings are a Side section's list of Standings, each a standing: how one part of a thing stands, title over note,
// after the icon glyph names, in tone. noteTone is the note's own, for one that asks for something. With an href the
// whole of it is a link to that part. Its class is its layout's.
export const standings = (...rows) => h("ul", { class: "standings" }, rows);
export const standing = (glyph, title, note, { tone, noteTone, href, class: layoutClass } = {}) => h("li", { class: layoutClass || null }, h(href ? "a" : "div", { class: "standing", href, "data-nav": href ? "" : null },
  h("span", { class: classed("standing-mark", tone && "tone-" + tone) }, icon(glyph)),
  h("span", { class: "standing-text" }, h("span", { class: "standing-title" }, title), note ? [" ", h("span", { class: classed("standing-note", noteTone && "tone-" + noteTone) }, note)] : null),
  href ? icon("chevron-right") : null));

// eventsOf is what happened to something, or around it, each an Event (eventRow), in the order given. onLine sets them on a
// line that runs from face to face, for a day of what somebody did, with more room for each. onPage sets them on the page's own
// ground, for what others said to the viewer.
export const eventsOf = (rows, { onLine = false, onPage = false } = {}) => h("ol", { class: "events" + (onLine ? " events-on-line" : "") + (onPage ? " events-on-page" : "") }, rows);

// eventRow is an Event: the face and the name of whoever did it, where one is known, what they did, and when, { at, words,
// exactly }, where that is known. On a line or a page it may say more under that, and on a line hold at its end aside, such as a Pill that says
// what it needs, and amount, what it cost.
export const eventRow = ({ face, name, when, more = null, aside = null, amount = null, ...attrs }, ...did) => h("li", { class: "event", ...attrs }, face,
  h("span", { class: "event-words" }, name ? h("span", { class: "event-name" }, name) : null, did, more ? h("span", { class: "event-more" }, more) : null), aside ? h("span", { class: "event-aside" }, aside) : null,
  amount ? h("span", { class: "event-amount" }, amount) : null, when ? h("time", { class: "event-time", datetime: when.at, title: when.exactly }, when.words) : null);

// eventSubject is what an Event on a line is about, as its words name it: a link, given its href; code sets a branch's name or a
// commit in code type.
export const eventSubject = (content, { code = false, ...attrs } = {}) => h(attrs.href ? "a" : "span", { class: "event-subject" + (code ? " event-subject-code" : ""), ...attrs }, content);

// factsOf is what a card says of its thing, a property to a line, each a Fact (fact), and sideFacts what a panel or a side
// column says of its own, on its own ground, closer to each other.
export const factsOf = (...rows) => h("dl", { class: "facts" }, rows);
export const sideFacts = (...rows) => h("dl", { class: "facts facts-side" }, rows);

// figuresOf are Facts whose values are counts, one under the other at the end of a Side card.
export const figuresOf = (...rows) => h("dl", { class: "facts facts-figures" }, rows);

// factsAcross are a few Facts side by side, each value under its name, and on a phone beside it.
export const factsAcross = (...rows) => h("dl", { class: "facts facts-across" }, rows);

// fact is a Fact: a property's name, then its value, such as words, a principal or the button that changes it; code
// sets it in code type, and muted is for one that matters less than the others, such as who opened an issue.
export const fact = (label, value, { code = false, muted = false } = {}) => h("div", { class: "fact" }, h("dt", { class: "fact-label" }, label),
  h("dd", { class: "fact-value" + (code ? " fact-code" : "") + (muted ? " fact-muted" : "") }, value));

// mixedValue is the value of a property on which several things differ, and noValue the words of one that a thing hasn't.
export const mixedValue = () => h("span", { class: "fact-mixed" }, "Mixed");
export const noValue = (words) => h("span", { class: "fact-none" }, words);

// noticeGlyphs are the icon each tone of a Notice shows.
const noticeGlyphs = { neutral: "lightbulb", info: "info", success: "circle-check", warning: "triangle-alert", danger: "circle-x", ai: "sparkles" };

// notice is a Notice in tone, neutral, info, success, warning, danger, or ai, for what an agent says or asks: its icon, an
// optional title over the text, and actions at its end. A danger one interrupts whoever listens; the others wait.
export const notice = (tone, title, text, ...actions) => noticeWith({ tone, title, text }, ...actions);

// noticeWith is a notice led by lead in place of its tone's icon, another icon or the avatar of who it is about, and
// with beneath, such as its buttons, an error's own words or a form, under the text.
export const noticeWith = ({ tone, lead = icon(noticeGlyphs[tone]), title, text, beneath }, ...actions) => h("div", { class: "notice notice-" + tone, role: tone === "danger" ? "alert" : "status" },
  lead, h("div", { class: "notice-text" }, title ? h("span", { class: "notice-title" }, title) : null, text ? h("p", {}, text) : null,
    beneath ? h("div", { class: "notice-beneath" }, beneath) : null), actions);

// failure is a danger notice, hidden until fail(err) shows what went wrong, which it then does until the page draws again;
// a warning instead for an error whose tone says so, such as a refusal that asks to confirm, under the title of one that has it.
export function failure() {
  const el = notice("danger");
  el.hidden = true;
  return { el, fail: (err) => {
    const shown = notice(err.tone === "warning" ? "warning" : "danger", err.title, err.message);
    el.className = shown.className;
    el.setAttribute("role", shown.getAttribute("role"));
    el.replaceChildren(...shown.children);
    el.hidden = false;
  } };
}

// emptyState is an Empty state, for a list or a page with nothing to show: its icon in a disc of tone, neutral unless it
// is good news or a failure, a title, text on what would fill it, and the action that does, if any. titleTag is h1 where
// it stands for the whole page. centred is for one that a wide card holds alone, beside narrower ones. A
// large one stands in the middle of the page, on the page's own ground, for all that the page would show.
export const emptyState = (glyph, title, text, action, { tone = "neutral", titleTag = "h2", centred = false, large = false } = {}) => h("div", { class: "empty-state" + (centred ? " empty-state-centred" : "") + (large ? " empty-state-large" : "") }, statusDisc(tone, glyph, { size: large ? 64 : 40 }),
  h("div", { class: "empty-state-text" }, h(titleTag, { class: "empty-state-title" }, title), h("p", { class: "empty-state-description" }, text)),
  action ? h("div", { class: "empty-state-action" }, action) : null);

// emptyCard is a card that holds an Empty state alone, for what isn't in a card yet: a page's list, or the whole page.
export const emptyCard = (...state) => card({}, emptyState(...state));

// waysForward are the Ways forward of who starts with nothing: a card for each thing they can do, an Empty state (emptyState)
// whose action does it, the primary one first.
export const waysForward = (...states) => h("div", { class: "ways-forward" }, states.map((state) => card({}, state)));

// cardNote is the muted line a card shows in place of what it would list, or under it; layoutClass sets it apart where
// a card spaces it otherwise.
export const cardNote = (content, layoutClass) => h("p", { class: classed("card-note", layoutClass) }, content);

// coverShapes are what the sheet of each kind's Cover holds: how each shape looks, its left and its top, and its width and
// its height. Those across are in hundredths of the sheet's width, and those down in pixels.
const lineShape = (left, top, width) => ["line", left, top, width, 5];
const coverShapes = {
  document: [["title", 8, 16, 46, 10], lineShape(8, 38, 84), lineShape(8, 50, 78), lineShape(8, 62, 60), ["part", 8, 82, 26, 26], ["part", 38, 82, 26, 26], ["blank", 68, 82, 24, 26], lineShape(8, 122, 80)],
  diagram: [["title", 8, 16, 38, 10], ["blank", 8, 52, 22, 32], ["part", 39, 52, 22, 32], ["blank", 70, 52, 22, 32], ["blank", 39, 104, 22, 32], ["line", 30, 67, 9, 2], ["line", 61, 67, 9, 2], ["line", 50, 84, 0.5, 20]],
  report: [["title", 8, 16, 34, 10], lineShape(8, 36, 50), ["bar", 10, 96, 9, 30], ["bar", 23, 76, 9, 50], ["bar", 36, 86, 9, 40], ["bar", 49, 56, 9, 70], ["bar", 62, 66, 9, 60], ["bar-last", 75, 46, 9, 80]],
  page: [["blank", 30, 12, 40, 12], ["part", 8, 38, 84, 34], ["title", 12, 46, 30, 7], ["line", 12, 58, 54, 4], ["part", 8, 80, 26, 56], ["part", 37, 80, 26, 56], ["part", 66, 80, 26, 56]],
  file: [lineShape(8, 16, 3), lineShape(14, 16, 40), lineShape(8, 32, 3), lineShape(14, 32, 62), lineShape(8, 48, 3), lineShape(20, 48, 48), lineShape(8, 64, 3), lineShape(20, 64, 56), lineShape(8, 80, 3),
    lineShape(20, 80, 34), lineShape(8, 96, 3), lineShape(14, 96, 52), lineShape(8, 112, 3), lineShape(14, 112, 24)],
};

// cover is a Cover: what kind of thing it is over, a document, a diagram, a report, a page or a file, by a sheet drawn as
// one looks at a glance. Over a thing that its viewer can't open, listed, it is a lock.
export function cover(kind) {
  const el = h("div", { class: "cover cover-" + kind, "aria-hidden": "true" });
  if (kind === "listed") el.append(h("span", { class: "cover-lock" }, icon("lock")));
  else el.innerHTML = '<svg class="cover-sheet">' + coverShapes[kind].map(([look, left, top, width, height]) => `<rect class="cover-${look}" x="${left}%" y="${top}" width="${width}%" height="${height}"/>`).join("") + "</svg>";
  return el;
}

// coverCards is a grid of Cover cards (coverCard), as many to a line as it has the room for.
export const coverCards = (cards) => h("ul", { class: "cover-cards" }, cards);

// coverCard is a Cover card: a thing under its Cover, of kind. marks say what it is and where it belongs, with end, such
// as who may read it, across from them; then come its title, which href makes a link that takes a press anywhere on the card, but
// for another link it holds, and text, a line on what is in it, which the link's tooltip gives whole while it is cut. foot
// says who made it, with when across from it.
export function coverCard({ kind, marks, end, title, href, text, foot, when, ...attrs }) {
  const line = text ? h("p", { class: "cover-card-text" }, text) : null;
  return h("li", { class: "cover-card", ...attrs }, cover(kind), h("div", { class: "cover-card-body" }, h("div", { class: "cover-card-marks" }, marks, h("span", { class: "cover-card-end" }, end)),
    h("div", {}, h("h2", { class: "cover-card-title" }, href ? h("a", { class: "cover-card-name", href, "data-nav": "", ...(line ? cutWords(line) : {}) }, title) : title), line),
    h("div", { class: "cover-card-foot" }, foot, h("span", { class: "cover-card-end" }, when))));
}
