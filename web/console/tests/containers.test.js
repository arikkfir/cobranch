// Tests of what holds a page's words (lib/ui/containers.js): the markup of a notice in each tone, with and without a
// title, a text, actions and what lies beneath, and what assistive technology hears of it, and that of a Card and its
// parts, a List's rows, an Event, Facts, a Hint, a Well, an Empty state, the headers of a page and of a section, a Hero, a
// Status sentence, a Lead sentence, which says something else in place, a Cover card, a Settings card, a Panel with
// what it asks, an Arrival around it, a List title and Waiting cards; that a line which is cut says the whole of it in its
// tooltip, and shows a link in it that the keyboard reaches; and what a form's failure shows of an error, in which tone,
// and that the element its page placed stays the one it shows. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { logo, mark } from "../public/assets/lib/brand.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { ghostButton } from "../public/assets/lib/ui/actions.js";
import { appAndPerson, arrival, card, cardBody, cardFooter, cardFootnote, cardHeader, cardNote, cardSection, cover, coverCard, coverCards, emptyCard, emptyState, eventRow, eventsOf, eventSubject, fact, factsOf, figuresOf,
  failure, hero, hint, inkTile, invitation, invitations, leadSentence, listOf, listRow, listTitle, mixedValue, notice, noticeWith, noValue, pageHeader, pageTitle, panel, panelButtons, panelForm, panelNote, panelOr, panelSection,
  panelViewer, reportCard, rowAside, rowStanding, sectionHeader, sectionTitle, settingsCard, showLead, sideAside, sideCard, sideFacts, sideHeader, sideLine, sideLines, sideNote, sideSection, standing, standings, statusSentence, waitingCard, waitingCards, wayIn,
  waysForward, waysIn, well } from "../public/assets/lib/ui/containers.js";
import { statusDisc } from "../public/assets/lib/ui/status.js";

const glyph = (name) => icon(name).outerHTML;
const retry = () => ghostButton("Retry", { size: "xs" });
const words = `<div class="notice-text"><span class="notice-title">Not saved</span><p>Try again.</p></div>`;

for (const { name, drawn, markup } of [
  ...[["neutral", "lightbulb"], ["info", "info"], ["success", "circle-check"], ["warning", "triangle-alert"], ["ai", "sparkles"]].map(([tone, sign]) =>
    ({ name: `a notice in ${tone}`, drawn: notice(tone, "Not saved", "Try again."), markup: `<div class="notice notice-${tone}" role="status">${glyph(sign)}${words}</div>` })),
  { name: "a danger notice, which interrupts", drawn: notice("danger", "Not saved", "Try again."), markup: `<div class="notice notice-danger" role="alert">${glyph("circle-x")}${words}</div>` },
  { name: "a notice without a title", drawn: notice("info", null, "Try again."),
    markup: `<div class="notice notice-info" role="status">${glyph("info")}<div class="notice-text"><p>Try again.</p></div></div>` },
  { name: "a notice of a title alone", drawn: notice("info", "Not saved"),
    markup: `<div class="notice notice-info" role="status">${glyph("info")}<div class="notice-text"><span class="notice-title">Not saved</span></div></div>` },
  { name: "a notice whose text holds a link", drawn: notice("info", null, ["See ", h("a", { href: "/a" }, "why"), "."]),
    markup: `<div class="notice notice-info" role="status">${glyph("info")}<div class="notice-text"><p>See <a href="/a">why</a>.</p></div></div>` },
  { name: "a notice's actions, but for one that isn't there", drawn: notice("info", "Not saved", "Try again.", null, retry()),
    markup: `<div class="notice notice-info" role="status">${glyph("info")}${words}${retry().outerHTML}</div>` },
  { name: "a notice led by another icon", drawn: noticeWith({ tone: "info", lead: icon("eye"), title: "Not saved", text: "Try again." }, retry()),
    markup: `<div class="notice notice-info" role="status">${glyph("eye")}${words}${retry().outerHTML}</div>` },
  { name: "a danger notice led by another icon interrupts too", drawn: noticeWith({ tone: "danger", lead: icon("octagon-alert"), title: "Not saved", text: "Try again." }),
    markup: `<div class="notice notice-danger" role="alert">${glyph("octagon-alert")}${words}</div>` },
  { name: "a notice with something beneath its words", drawn: noticeWith({ tone: "ai", text: "It waits.", beneath: retry() }),
    markup: `<div class="notice notice-ai" role="status">${glyph("sparkles")}<div class="notice-text"><p>It waits.</p><div class="notice-beneath">${retry().outerHTML}</div></div></div>` },
  { name: "an Empty state", drawn: emptyState("bot", "No agents yet", "Make one."),
    markup: `<div class="empty-state">${statusDisc("neutral", "bot", { size: 40 }).outerHTML}<div class="empty-state-text"><h2 class="empty-state-title">No agents yet</h2><p class="empty-state-description">Make one.</p></div></div>` },
  { name: "an Empty state of a failure, for a whole page, with an action", drawn: emptyState("bot", "No such agent", ["It is ", h("i"), "."], retry(), { tone: "danger", titleTag: "h1" }),
    markup: `<div class="empty-state">${statusDisc("danger", "bot", { size: 40 }).outerHTML}<div class="empty-state-text"><h1 class="empty-state-title">No such agent</h1><p class="empty-state-description">It is <i></i>.</p></div>` +
      `<div class="empty-state-action">${retry().outerHTML}</div></div>` },
  { name: "a large Empty state", drawn: emptyState("bot", "No agents yet", "Make one.", null, { large: true }),
    markup: `<div class="empty-state empty-state-large">${statusDisc("neutral", "bot", { size: 64 }).outerHTML}<div class="empty-state-text"><h2 class="empty-state-title">No agents yet</h2><p class="empty-state-description">Make one.</p></div></div>` },
  { name: "an Empty state alone in a card", drawn: emptyCard("bot", "No agents yet", "Make one."), markup: `<section class="card">${emptyState("bot", "No agents yet", "Make one.").outerHTML}</section>` },
  { name: "Ways forward", drawn: waysForward(h("i"), h("b")), markup: `<div class="ways-forward"><section class="card"><i></i></section><section class="card"><b></b></section></div>` },
  { name: "a Settings card", drawn: settingsCard({ title: "Models" }, h("i"), null), markup: `<section class="card settings-card"><header class="settings-card-header"><div class="settings-card-text"><h2 class="settings-card-title">Models</h2></div></header><i></i></section>` },
  { name: "a Settings card of all it may hold", drawn: settingsCard({ title: "Going public", about: ["What ", h("i"), " finds."], actions: [null, retry()], foot: "It asks first.", footAction: retry() }, [h("b"), h("s")]),
    markup: `<section class="card settings-card"><header class="settings-card-header"><div class="settings-card-text"><h2 class="settings-card-title">Going public</h2><p class="settings-card-about">What <i></i> finds.</p></div>` +
      `<div class="settings-card-actions">${retry().outerHTML}</div></header><b></b><s></s><footer class="settings-card-foot"><p>It asks first.</p>${retry().outerHTML}</footer></section>` },
  { name: "a card's note", drawn: cardNote("No file yet."), markup: `<p class="card-note">No file yet.</p>` },
  { name: "a card's note that a card sets apart", drawn: cardNote(["No agent yet.", h("a", { href: "/agents" }, "Make one")], "activity-none"),
    markup: `<p class="card-note activity-none">No agent yet.<a href="/agents">Make one</a></p>` },
  { name: "a Card without a header", drawn: card({}, h("i"), null), markup: `<section class="card"><i></i></section>` },
  { name: "a Card with a title, laid out by its page and named", drawn: card({ title: "Files", class: "diff-files", "aria-label": "Files", hidden: true }, h("i")),
    markup: `<section class="card diff-files" aria-label="Files" hidden><header class="card-header"><h2 class="card-title">Files</h2></header><i></i></section>` },
  { name: "a large Card", drawn: card({ title: "Where it went", large: true }, h("i")), markup: `<section class="card card-large"><header class="card-header"><h2 class="card-title">Where it went</h2></header><i></i></section>` },
  { name: "a Card of another element", drawn: card({ tag: "aside" }), markup: `<aside class="card"></aside>` },
  { name: "a Card that is submitted, a form", drawn: card({ title: "Name", onsubmit() {} }), markup: `<form class="card"><header class="card-header"><h2 class="card-title">Name</h2></header></form>` },
  { name: "a Card header of all it may hold", drawn: cardHeader({ lead: h("i"), title: "Builder", mark: h("s"), meta: "works on it now", actions: [null, retry()], class: "task-header" }),
    markup: `<header class="card-header task-header"><i></i><h2 class="card-title">Builder</h2><s></s><span class="card-meta">works on it now</span><div class="card-actions">${retry().outerHTML}</div></header>` },
  { name: "a Card header without a title", drawn: cardHeader({ lead: h("i"), actions: h("s") }), markup: `<header class="card-header"><i></i><div class="card-actions"><s></s></div></header>` },
  { name: "a card's Section line", drawn: cardSection("Objects", "12 applied"), markup: `<div class="card-section"><h3 class="card-section-title">Objects</h3><span class="card-meta">12 applied</span></div>` },
  { name: "a card's Section line without a count", drawn: cardSection("Objects"), markup: `<div class="card-section"><h3 class="card-section-title">Objects</h3></div>` },
  { name: "a card's body", drawn: cardBody(["Words", h("i")]), markup: `<div class="card-body">Words<i></i></div>` },
  { name: "a card's body that is submitted, a form", drawn: cardBody("Words", { class: "review-form", onsubmit() {} }), markup: `<form class="card-body review-form">Words</form>` },
  { name: "a Card footer", drawn: cardFooter(null, retry()), markup: `<footer class="card-footer">${retry().outerHTML}</footer>` },
  { name: "a Card footer that says something", drawn: cardFootnote(["Declared in ", h("code", {}, "/cobranch.yaml")], retry()),
    markup: `<footer class="card-footer"><p class="card-footnote">Declared in <code>/cobranch.yaml</code></p>${retry().outerHTML}</footer>` },
  { name: "a List", drawn: listOf([h("li"), null]), markup: `<ul class="list"><li></li></ul>` },
  { name: "a List outside a card", drawn: listOf(h("li"), { flush: true }), markup: `<ul class="list list-flush"><li></li></ul>` },
  { name: "a List that its page holds", drawn: listOf(h("li"), { onPage: true }), markup: `<ul class="list list-on-page"><li></li></ul>` },
  { name: "a List row on its page, with words between its title and its end", drawn: listRow({ title: "Load test", href: "/a", words: "By the hour" }, rowAside("now", { width: "time" })),
    markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><a class="list-row-name" href="/a" data-nav="">Load test</a></div></div><div class="list-row-words">By the hour</div><div class="list-row-ends"><span class="list-row-aside list-row-aside-time">now</span></div></li>` },
  { name: "a List of what moves", drawn: listOf(h("li"), { onPage: true, moving: true }), markup: `<ul class="list list-on-page list-moving"><li></li></ul>` },
  { name: "a List title, over how many there are", drawn: listTitle("In flight", 1200), markup: `<h2 class="list-title">In flight <span class="list-title-count">1,200</span></h2>` },
  { name: "a List title without a count", drawn: listTitle("In flight"), markup: `<h2 class="list-title">In flight</h2>` },
  { name: "how the thing of a row stands, and why", drawn: h("p", {}, rowStanding("danger", "Blocked", "Changes requested")), markup: `<p><strong class="row-standing tone-danger">Blocked</strong> · Changes requested</p>` },
  { name: "how the thing of a row stands, alone", drawn: h("p", {}, rowStanding("info", "Processing")), markup: `<p><strong class="row-standing tone-info">Processing</strong></p>` },
  { name: "Waiting cards, one that says all it can and one that says the least", drawn: waitingCards("What needs you", [waitingCard({ face: h("i"), name: "feature/keys", href: "/b", about: ["#423", "web"], needs: "Yours to merge.", tone: "success", more: "One approves.", stops: h("b"), actions: [retry(), null] }),
    waitingCard({ name: "KF-61", href: "/i", needs: "It stopped.", tone: "warning", more: "" })]), markup: `<ul class="waiting-cards" aria-label="What needs you"><li class="waiting-card tone-success"><div class="waiting-card-face"><i></i></div><div class="waiting-card-text">` +
    `<div class="waiting-card-line"><h3 class="waiting-card-name"><a href="/b" data-nav="">feature/keys</a></h3> <span class="waiting-card-about">#423</span> <span class="waiting-card-about">web</span></div>` +
    `<p class="waiting-card-says"><span class="waiting-card-needs">Yours to merge.</span> <span class="waiting-card-more">One approves.</span></p></div><div class="waiting-card-actions">${retry().outerHTML}</div><div class="waiting-card-stops"><b></b></div></li>` +
    `<li class="waiting-card tone-warning"><div class="waiting-card-face"></div><div class="waiting-card-text"><div class="waiting-card-line"><h3 class="waiting-card-name"><a href="/i" data-nav="">KF-61</a></h3></div>` +
    `<p class="waiting-card-says"><span class="waiting-card-needs">It stopped.</span></p></div><div class="waiting-card-actions"></div></li></ul>` },
  { name: "a List that stacks where it is narrow", drawn: listOf(h("li"), { onPage: true, stacks: true }), markup: `<ul class="list list-on-page list-stacks"><li></li></ul>` },
  { name: "a List row on its page, with dots in its middle", drawn: listRow({ title: "main", dots: h("i") }), markup: '<li class="list-row"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">main</span></div></div><div class="list-row-dots"><i></i></div></li>' },
  { name: "a List row whose words someone is behind, and its thing's number", drawn: listRow({ title: "ci/test", number: "#7", href: "/7", face: h("i"), words: "Noa pushed" }, rowAside([h("span", {}, "41s"), h("span", {}, "waited 9s")], { width: "times" })),
    markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><a class="list-row-name" href="/7" data-nav="">ci/test <span class="list-row-number">#7</span></a></div></div><div class="list-row-words list-row-words-led"><i></i><span class="list-row-said">Noa pushed</span></div><div class="list-row-ends"><span class="list-row-aside list-row-aside-times"><span>41s</span><span>waited 9s</span></span></div></li>` },
  { name: "a List row that has more to say under its words, where something is wrong", drawn: listRow({ title: "Preview", href: "/p", words: "example.com", note: { words: "No room", tone: "danger" } }),
    markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><a class="list-row-name" href="/p" data-nav="">Preview</a></div></div><div class="list-row-words list-row-words-noted"><div class="list-row-said">example.com</div><div class="list-row-note list-row-note-danger">No room</div></div></li>` },
  { name: "a List row with a note alone", drawn: listRow({ title: "Preview", href: "/p", note: { words: "Waits for a member" } }),
    markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><a class="list-row-name" href="/p" data-nav="">Preview</a></div></div><div class="list-row-words list-row-words-noted"><div class="list-row-note">Waits for a member</div></div></li>` },
  { name: "a List row of a title", drawn: listRow({ title: "Theme" }), markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">Theme</span></div></div></li>` },
  { name: "a List row of all it may hold", drawn: listRow({ glyph: "git-branch", title: "main", href: "/main", mark: h("s"), code: true, meta: "3 commits", class: "commits-row", "data-filter": "main" }, null, rowAside("now"), [retry()]),
    markup: `<li class="list-row commits-row" data-filter="main"><span class="list-row-icon">${glyph("git-branch")}</span><div class="list-row-text"><div class="list-row-title list-row-code"><a class="list-row-name" href="/main" data-nav="">main</a><s></s></div><div class="list-row-meta">3 commits</div></div><div class="list-row-ends"><span class="list-row-aside">now</span>${retry().outerHTML}</div></li>` },
  { name: "a List row whose menu stands in its time's place", drawn: listRow({ title: "Theme", menu: h("b") }, rowAside("now")),
    markup: `<li class="list-row list-row-menued"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">Theme</span></div></div><div class="list-row-ends"><span class="list-row-aside">now</span><b></b></div></li>` },
  { name: "a List row whose menu is all that its end holds", drawn: listRow({ title: "Theme", menu: h("b") }, null, [false]),
    markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">Theme</span></div></div><div class="list-row-ends"><b></b></div></li>` },
  { name: "a List row whose link is out of the Console", drawn: listRow({ title: "build", href: "https://ci.example.com/7", external: true }),
    markup: `<li class="list-row"><div class="list-row-text"><div class="list-row-title"><a class="list-row-name" href="https://ci.example.com/7" target="_blank" rel="noopener noreferrer">build</a></div></div></li>` },
  { name: "a List row that is a link, picked", drawn: listRow({ lead: h("i"), title: "Definition", href: "/run", whole: true, line: true, selected: true }),
    markup: `<li><a class="list-row list-row-line" aria-current="true" href="/run" data-nav=""><i></i><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">Definition</span></div></div></a></li>` },
  { name: "a List row that is a link to an address of the page's own", drawn: listRow({ title: "Definition", href: "?definition", whole: true }),
    markup: `<li><a class="list-row" href="?definition"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">Definition</span></div></div></a></li>` },
  { name: "a List row that is a download", drawn: listRow({ title: "logs", href: "/v1/runs/7/artifacts/logs/content", download: "logs.tar", whole: true }),
    markup: `<li><a class="list-row" download="logs.tar" href="/v1/runs/7/artifacts/logs/content"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">logs</span></div></div></a></li>` },
  { name: "a List row that is a link out of the Console", drawn: listRow({ title: "build", href: "https://ci.example.com/7", external: true, whole: true }),
    markup: `<li><a class="list-row" href="https://ci.example.com/7" target="_blank" rel="noopener noreferrer"><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">build</span></div></div></a></li>` },
  { name: "a List row that wraps, led by a picture", drawn: listRow({ picture: "/a.png", title: "Public", meta: "Anyone reads it", wrapped: true, selected: false }),
    markup: `<li class="list-row list-row-wrapped"><img class="list-row-picture" src="/a.png" alt="" loading="lazy"></img><div class="list-row-text"><div class="list-row-title"><span class="list-row-name">Public</span></div><div class="list-row-meta">Anyone reads it</div></div></li>` },
  { name: "a SHA at a row's end", drawn: rowAside("9f3c2e1", { code: true, class: "agent-task-spend", title: "The commit" }), markup: `<span class="list-row-aside list-row-aside-code agent-task-spend" title="The commit">9f3c2e1</span>` },
  { name: "Facts", drawn: factsOf(fact("Reviews", "1 approval"), null, fact("Namespace", ["storefront", h("i")], { code: true })),
    markup: `<dl class="facts"><div class="fact"><dt class="fact-label">Reviews</dt><dd class="fact-value">1 approval</dd></div><div class="fact"><dt class="fact-label">Namespace</dt><dd class="fact-value fact-code">storefront<i></i></dd></div></dl>` },
  { name: "Facts of a panel, one that matters less", drawn: sideFacts(fact("Opened", "Dec 29", { muted: true }), null),
    markup: `<dl class="facts facts-side"><div class="fact"><dt class="fact-label">Opened</dt><dd class="fact-value fact-muted">Dec 29</dd></div></dl>` },
  { name: "what a Fact's thing lacks", drawn: noValue("No size"), markup: `<span class="fact-none">No size</span>` },
  { name: "a Side section of a title alone", drawn: sideSection({ title: "What happened" }, h("i")),
    markup: `<section class="side-section"><header class="side-section-header"><h2 class="side-section-title">What happened</h2></header><i></i></section>` },
  { name: "a Side section by its title, a part of it left out", drawn: sideSection("Now", null, h("i")),
    markup: `<section class="side-section"><header class="side-section-header"><h2 class="side-section-title">Now</h2></header><i></i></section>` },
  { name: "a Side section with a count and an action", drawn: sideSection({ title: "Files", meta: "1 file", action: retry() }),
    markup: `<section class="side-section"><header class="side-section-header"><h2 class="side-section-title">Files</h2><span class="side-section-meta">1 file</span>${retry().outerHTML}</header></section>` },
  { name: "a Side section whose page draws the header", drawn: sideSection({}, sideHeader({ title: "Issues" })), markup: `<section class="side-section"><header class="side-section-header"><h2 class="side-section-title">Issues</h2></header></section>` },
  { name: "Side lines", drawn: sideLines([sideLine("folder-git-2", "storefront", { end: h("i") }), sideLine(h("b"), "main", { byAgent: true })]),
    markup: `<ul class="side-lines"><li class="side-line">${glyph("folder-git-2")}<span class="side-line-words">storefront</span><i></i></li><li class="side-line side-line-by-agent"><b></b><span class="side-line-words">main</span></li></ul>` },
  { name: "a Side line of a thing that is in the way", drawn: sideLine("circle", "Move it", { before: "Blocked by", danger: true, key: "ACME-5", href: "/5", more: h("i"), title: "Its tooltip" }),
    markup: `<li class="side-line" title="Its tooltip"><span class="side-line-before side-line-danger">Blocked by</span>${glyph("circle")}<span class="side-line-words"><a class="side-line-name" href="/5" data-nav=""><code class="side-line-key">ACME-5</code> Move it</a></span>` +
      `<span class="side-line-more"><i></i></span></li>` },
  { name: "a Side line of a thing that its viewer can't open", drawn: sideLine("circle", "Move it", { before: "Blocks", key: "ACME-5" }),
    markup: `<li class="side-line"><span class="side-line-before">Blocks</span>${glyph("circle")}<span class="side-line-words"><span class="side-line-name"><code class="side-line-key">ACME-5</code> Move it</span></span></li>` },
  { name: "the words at a Side line's end", drawn: sideAside("2.0 KiB", h("i")), markup: `<span class="side-line-aside">2.0 KiB<i></i></span>` },
  { name: "a Side section's words where there is none", drawn: sideNote("No branch yet."), markup: `<p class="side-note">No branch yet.</p>` },
  { name: "a Fact on which several things differ", drawn: mixedValue(), markup: `<span class="fact-mixed">Mixed</span>` },
  { name: "Events", drawn: eventsOf([eventRow({ face: h("i"), name: "Noa", when: { at: "2026-12-29T10:00:00Z", words: "now", exactly: "10:00" }, "data-event-id": "e1" }, " pushed")]),
    markup: `<ol class="events"><li class="event" data-event-id="e1"><i></i><span class="event-words"><span class="event-name">Noa</span> pushed</span><time class="event-time" datetime="2026-12-29T10:00:00Z" title="10:00">now</time></li></ol>` },
  { name: "Events on a line, one of which says more, what it needs and what it cost, and one that no time is known of",
    drawn: eventsOf([eventRow({ name: "Builder", when: { at: "2026-12-29T10:00:00Z", words: "10:00", exactly: "today" }, more: "In two parts.", aside: h("b", {}, "waits"), amount: "$1" }, " finished ", eventSubject("KF-1", { href: "/i" })), eventRow({}, eventSubject("KF-2"))], { onLine: true }),
    markup: `<ol class="events events-on-line"><li class="event"><span class="event-words"><span class="event-name">Builder</span> finished <a class="event-subject" href="/i">KF-1</a><span class="event-more">In two parts.</span></span><span class="event-aside"><b>waits</b></span>` +
      `<span class="event-amount">$1</span><time class="event-time" datetime="2026-12-29T10:00:00Z" title="today">10:00</time></li><li class="event"><span class="event-words"><span class="event-subject">KF-2</span></span></li></ol>` },
  { name: "Events on their page", drawn: eventsOf([eventRow({ name: "Dana", more: "Can you look?" }, " mentioned you")], { onPage: true }),
    markup: `<ol class="events events-on-page"><li class="event"><span class="event-words"><span class="event-name">Dana</span> mentioned you<span class="event-more">Can you look?</span></span></li></ol>` },
  { name: "what an Event names in code", drawn: eventSubject("main", { code: true, href: "/b" }), markup: `<a class="event-subject event-subject-code" href="/b">main</a>` },
  { name: "an Event of nobody", drawn: eventRow({ when: { at: "2026-12-29T10:00:00Z", words: "now", exactly: "10:00" } }, "It was created"),
    markup: `<li class="event"><span class="event-words">It was created</span><time class="event-time" datetime="2026-12-29T10:00:00Z" title="10:00">now</time></li>` },
  { name: "a Page header of a title", drawn: pageHeader({ title: "Artifacts" }),
    markup: `<header class="page-header"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title">Artifacts</h1></div></div></header>` },
  { name: "a Page header with a line and actions", drawn: pageHeader({ title: "Agents", description: ["Actors like ", h("b", {}, "people")], actions: [retry()] }),
    markup: `<header class="page-header"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title">Agents</h1></div><p class="page-header-description">Actors like <b>people</b></p></div><div class="page-header-actions">${retry().outerHTML}</div></header>` },
  { name: "a Page header led by whom it is about, whose line is cut", drawn: pageHeader({ lead: h("i"), glyph: "eye", title: "Builder", mark: [h("s"), null], description: ["Anthropic", " · no tasks"], cut: true }),
    markup: `<header class="page-header page-header-led"><i></i><div class="page-header-text"><div class="page-header-line">${glyph("eye")}<h1 class="page-header-title">Builder</h1><s></s></div><p class="page-header-description page-header-cut">Anthropic · no tasks</p></div></header>` },
  { name: "a Page header whose line would be cut if it had one", drawn: pageHeader({ title: "Speed up checkout", cut: true }),
    markup: `<header class="page-header"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title">Speed up checkout</h1></div></div></header>` },
  { name: "a Page header that tells how its thing came to be", drawn: pageHeader({ title: "Speed up checkout", story: ["A review of ", h("a", { href: "/7" }, "#7"), "."] }),
    markup: `<header class="page-header page-header-told"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title">Speed up checkout</h1></div><p class="page-header-story">A review of <a href="/7">#7</a>.</p></div></header>` },
  { name: "a Side card of facts", drawn: sideCard("Task #231", null, factsOf(fact("Kind", "Review"))),
    markup: `<section class="card side-card"><header class="side-card-header"><h2 class="side-card-title">Task #231</h2></header><dl class="facts"><div class="fact"><dt class="fact-label">Kind</dt><dd class="fact-value">Review</dd></div></dl></section>` },
  { name: "a Side card of figures, with an amount", drawn: sideCard("Spend", [h("strong", {}, "$1"), " of $8"], figuresOf(fact("Turns", "9"))),
    markup: `<section class="card side-card"><header class="side-card-header"><h2 class="side-card-title">Spend</h2><span class="side-card-amount"><strong>$1</strong> of $8</span></header><dl class="facts facts-figures"><div class="fact"><dt class="fact-label">Turns</dt><dd class="fact-value">9</dd></div></dl></section>` },
  { name: "a page's title in code type", drawn: pageTitle("feature/push-worker", { code: true }), markup: `<h1 class="page-header-title page-header-code">feature/push-worker</h1>` },
  { name: "a large title, of one thing that has its page to itself", drawn: pageTitle("Fix the footer", { large: true }), markup: `<h1 class="page-header-title page-header-title-large">Fix the footer</h1>` },
  { name: "a large Page header, which says on a phone how its place stands", drawn: pageHeader({ title: "website", code: true, large: true, description: "The shop", standing: [h("b", {}, "main is live"), "."] }),
    markup: `<header class="page-header page-header-large"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title page-header-code">website</h1></div><p class="page-header-description">The shop</p>` +
      `<p class="page-header-standing"><b>main is live</b>.</p></div></header>` },
  { name: "a Side section of Standings, one of which leads nowhere", drawn: sideSection({ title: "Now" }, standings(standing("rocket", "main is live", "Since 14:20", { tone: "success", href: "/e", class: "main-row" }),
    standing("git-branch", "2 branches", "1 needs you", { noteTone: "warning" }), null, standing("circle-dot", "No issues open"))),
  markup: `<section class="side-section"><header class="side-section-header"><h2 class="side-section-title">Now</h2></header><ul class="standings">` +
    `<li class="main-row"><a class="standing" href="/e" data-nav=""><span class="standing-mark tone-success">${glyph("rocket")}</span><span class="standing-text"><span class="standing-title">main is live</span> <span class="standing-note">Since 14:20</span></span>${glyph("chevron-right")}</a></li>` +
    `<li><div class="standing"><span class="standing-mark">${glyph("git-branch")}</span><span class="standing-text"><span class="standing-title">2 branches</span> <span class="standing-note tone-warning">1 needs you</span></span></div></li>` +
    `<li><div class="standing"><span class="standing-mark">${glyph("circle-dot")}</span><span class="standing-text"><span class="standing-title">No issues open</span></span></div></li></ul></section>` },
  { name: "a Side section of Side lines, with an action", drawn: sideSection({ title: "It belongs with", action: h("b", {}, "Change") }, sideLines([sideLine("git-branch", "main", { byAgent: true, end: h("i") }), sideLine("database", "84 MiB")])),
    markup: `<section class="side-section"><header class="side-section-header"><h2 class="side-section-title">It belongs with</h2><b>Change</b></header><ul class="side-lines">` +
      `<li class="side-line side-line-by-agent">${glyph("git-branch")}<span class="side-line-words">main</span><i></i></li><li class="side-line">${glyph("database")}<span class="side-line-words">84 MiB</span></li></ul></section>` },
  { name: "a Hero", drawn: hero("Two branches wait.", "Everything else moves."),
    markup: `<header class="hero"><h1 class="hero-title">Two branches wait. <span class="hero-rest">Everything else moves.</span></h1></header>` },
  { name: "a Hero that says one thing", drawn: hero("Nothing spent."), markup: `<header class="hero"><h1 class="hero-title">Nothing spent.</h1></header>` },
  { name: "a Hero with a control at its end", drawn: hero("December so far.", "Spend is level.", { end: retry() }),
    markup: `<header class="hero hero-ended"><div class="hero-line"><h1 class="hero-title">December so far. <span class="hero-rest">Spend is level.</span></h1>${retry().outerHTML}</div></header>` },
  { name: "a Hero of one thing among others, with nothing more to say", drawn: hero("rotate.go changed today.", null, { size: "m" }), markup: '<header class="hero hero-m"><h1 class="hero-title">rotate.go changed today.</h1></header>' },
  { name: "a Hero whose first words say how its one thing went, in a tone", drawn: hero("test failed.", "Exited 1.", { size: "m", leadTone: "danger" }),
    markup: `<header class="hero hero-m"><h1 class="hero-title"><span class="hero-lead-toned tone-danger">test failed.</span> <span class="hero-rest">Exited 1.</span></h1></header>` },
  { name: "a Hero of a person, some of whose work waits for the viewer", drawn: hero("Noa Levi", h("code", {}, "@noa"), { lead: h("i"), under: "A Developer.", underWaits: "One branch waits." }),
    markup: '<header class="hero hero-led"><div class="hero-line"><i></i><div class="hero-text"><h1 class="hero-title">Noa Levi <span class="hero-rest"><code>@noa</code></span></h1><p class="hero-under">A Developer. <strong class="hero-under-waits">One branch waits.</strong></p></div></div></header>' },
  { name: "a Hero that greets the viewer", drawn: hero("Nothing needs you.", "Nothing moves.", { greeting: "Good morning, Noa" }),
    markup: `<header class="hero hero-greeting"><p class="hero-over">Good morning, Noa</p><h1 class="hero-title">Nothing needs you. <span class="hero-rest">Nothing moves.</span></h1></header>` },
  { name: "a Hero that greets the viewer, for whom something waits", drawn: hero("One thing needs you.", "Nothing else moves.", { greeting: "Good morning, Noa", waits: true }),
    markup: `<header class="hero hero-greeting hero-greeting-waits"><p class="hero-over">Good morning, Noa</p><h1 class="hero-title">One thing needs you. <span class="hero-rest">Nothing else moves.</span></h1></header>` },
  { name: "a Hero whose rest waits for the viewer, under a line, with actions", drawn: hero("Production runs.", "Its next delivery waits.", { over: "storefront", waits: true, actions: [retry(), null] }),
    markup: `<header class="hero"><p class="hero-over">storefront</p><h1 class="hero-title">Production runs. <span class="hero-rest hero-rest-waits">Its next delivery waits.</span></h1><div class="hero-actions">${retry().outerHTML}</div></header>` },
  { name: "a Cover of what its viewer can't open", drawn: cover("listed"), markup: `<div class="cover cover-listed" aria-hidden="true"><span class="cover-lock">${glyph("lock")}</span></div>` },
  { name: "a Cover card of all it may hold", drawn: coverCard({ kind: "report", marks: [h("i"), null], end: "Public", title: "Load test", href: "/a", text: "By the hour", foot: ["Noa", h("s")], when: "now" }),
    markup: `<li class="cover-card">${cover("report").outerHTML}<div class="cover-card-body"><div class="cover-card-marks"><i></i><span class="cover-card-end">Public</span></div>` +
      `<div><h2 class="cover-card-title"><a class="cover-card-name" href="/a" data-nav="">Load test</a></h2><p class="cover-card-text">By the hour</p></div><div class="cover-card-foot">Noa<s></s><span class="cover-card-end">now</span></div></div></li>` },
  { name: "a Cover card that opens nothing", drawn: coverCards(coverCard({ kind: "listed", title: "Salaries", foot: "Noa" })),
    markup: `<ul class="cover-cards"><li class="cover-card">${cover("listed").outerHTML}<div class="cover-card-body"><div class="cover-card-marks"><span class="cover-card-end"></span></div>` +
      `<div><h2 class="cover-card-title">Salaries</h2></div><div class="cover-card-foot">Noa<span class="cover-card-end"></span></div></div></li></ul>` },
  ...["neutral", "info", "success", "warning", "danger", "ai"].map((tone) => ({ name: `a Status sentence in ${tone}`, drawn: statusSentence(tone, "circle-check", "Ready.", "Every check passed."),
    markup: `<div class="status-sentence status-sentence-${tone}">${statusDisc(tone, "circle-check").outerHTML}<p class="status-sentence-words"><strong class="status-sentence-standing">Ready.</strong> Every check passed.</p></div>` })),
  { name: "a Status sentence without a why, and an action", drawn: statusSentence("success", "circle-check", "Ready.", null, null, retry()),
    markup: `<div class="status-sentence status-sentence-success">${statusDisc("success", "circle-check").outerHTML}<p class="status-sentence-words"><strong class="status-sentence-standing">Ready.</strong></p>${retry().outerHTML}</div>` },
  { name: "a Lead sentence of its lead alone", drawn: leadSentence("Two issues are open."), markup: `<p class="lead-sentence"><strong class="lead-sentence-lead">Two issues are open.</strong></p>` },
  { name: "a Lead sentence with a state in its tone", drawn: leadSentence(["main is ", { words: "live", tone: "success" }, "."]),
    markup: `<p class="lead-sentence"><strong class="lead-sentence-lead">main is <span class="lead-sentence-toned tone-success">live</span>.</strong></p>` },
  { name: "a Lead sentence with its rest, its section's title", drawn: leadSentence("Two people belong here.", "One was invited.", { tag: "h2" }),
    markup: `<h2 class="lead-sentence"><strong class="lead-sentence-lead">Two people belong here.</strong><span> One was invited.</span></h2>` },
  { name: "a Lead sentence with parts that narrow its list, one that waits for a person and a key",
    drawn: leadSentence("Four issues are open.", [{ words: "Two are being built", key: "in_progress", href: "?q=a", "data-nav": "" }, ", ", { words: "ACME-7", href: "/7", code: true }, { words: " is blocked, " }, h("i"), { words: "and one waits", waits: true }, "."]),
    markup: `<p class="lead-sentence"><strong class="lead-sentence-lead">Four issues are open.</strong><span> <a class="lead-sentence-part" data-key="in_progress" href="?q=a" data-nav="">Two are being built</a>, ` +
      `<a class="lead-sentence-part lead-sentence-key" href="/7">ACME-7</a> is blocked, <i></i><span class="lead-sentence-waits">and one waits</span>.</span></p>` },
  { name: "a Report card", drawn: reportCard({ glyph: "layers", name: "infra", says: "changed two resources.", about: "The plan’s values are never shown.", mark: h("i"), facts: [null, fact("Depends on", "network", { code: true })] }, h("s")),
    markup: `<section class="card report-card"><header class="report-card-header"><span class="report-card-tile">${icon("layers").outerHTML}</span><div class="report-card-text"><h2 class="report-card-title"><code class="report-card-name">infra</code> changed two resources.</h2>` +
      `<p class="report-card-about">The plan’s values are never shown.</p></div><i></i></header><dl class="facts facts-strip">${fact("Depends on", "network", { code: true }).outerHTML}</dl><s></s></section>` },
  { name: "a Report card of its sentence alone", drawn: reportCard({ glyph: "layers", name: "infra", says: "waits its turn." }),
    markup: `<section class="card report-card"><header class="report-card-header"><span class="report-card-tile">${icon("layers").outerHTML}</span><div class="report-card-text"><h2 class="report-card-title"><code class="report-card-name">infra</code> waits its turn.</h2></div></header></section>` },
  { name: "a Well of words", drawn: well(["Merged once ", h("code", {}, "main")]), markup: `<div class="well">Merged once <code>main</code></div>` },
  { name: "a Hint", drawn: hint("lightbulb", "Without ", h("strong", {}, "Status is Blocked"), ", four match."), markup: `<p class="hint">${icon("lightbulb").outerHTML}<span>Without <strong>Status is Blocked</strong>, four match.</span></p>` },
  { name: "a Well of code", drawn: well("a\n  b", { code: true }), markup: `<pre class="well well-code">a\n  b</pre>` },
  { name: "a Section header of a title", drawn: sectionHeader("Activity"),
    markup: `<header class="section-header"><div class="section-header-text"><h2 class="section-header-title">Activity</h2></div></header>` },
  { name: "a Section header with a line and an action, but for one that isn't there", drawn: sectionHeader("Webhooks", "Who hears.", null, retry()),
    markup: `<header class="section-header"><div class="section-header-text"><h2 class="section-header-title">Webhooks</h2><p class="section-header-description">Who hears.</p></div><div class="section-header-actions">${retry().outerHTML}</div></header>` },
  { name: "a section's title that labels something", drawn: sectionTitle("Where", { id: "where" }), markup: `<h2 class="section-header-title" id="where">Where</h2>` },
  { name: "a Panel, the page's main", drawn: panel({ title: "Sign in", text: "With your account." }, retry()),
    markup: `<main class="panel">${logo().outerHTML}<div class="panel-text"><h1 class="panel-title">Sign in</h1><p>With your account.</p></div>${retry().outerHTML}</main>` },
  { name: "a Panel under something else than the logo, its title and its text in the middle", drawn: panel({ lead: h("i"), centred: true, title: "Claude wants in", text: "As you." }),
    markup: `<main class="panel"><i></i><div class="panel-text panel-text-centred"><h1 class="panel-title">Claude wants in</h1><p>As you.</p></div></main>` },
  { name: "a Panel of a title alone", drawn: panel({ lead: null, title: "Welcome" }), markup: `<main class="panel"><div class="panel-text"><h1 class="panel-title">Welcome</h1></div></main>` },
  { name: "a Panel's form", drawn: panelForm({ onsubmit() {} }, h("i"), null), markup: `<form class="panel-form"><i></i></form>` },
  { name: "a Panel's buttons", drawn: panelButtons(retry(), null), markup: `<div class="panel-buttons">${retry().outerHTML}</div>` },
  { name: "one of the things a Panel asks", drawn: panelSection("Ask to join", {}, h("i")),
    markup: `<section class="panel-section"><div class="panel-section-head"><h2 class="panel-section-title">Ask to join</h2></div><i></i></section>` },
  { name: "one of them that is submitted, with a word on it", drawn: panelSection("Start one", { meta: "1 of 3", onsubmit() {} }, h("i")),
    markup: `<form class="panel-section"><div class="panel-section-head"><h2 class="panel-section-title">Start one</h2><span class="panel-section-meta">1 of 3</span></div><i></i></form>` },
  { name: "what parts two of them", drawn: panelOr(), markup: `<p class="panel-or">or</p>` },
  { name: "a Panel's note", drawn: panelNote(["Step ", h("b", {}, "1")]), markup: `<p class="panel-note"><span>Step <b>1</b></span></p>` },
  { name: "a Panel's note in the middle", drawn: panelNote("You can end it.", { centred: true }), markup: `<p class="panel-note panel-note-centred"><span>You can end it.</span></p>` },
  { name: "a Panel's note on what waits", drawn: panelNote("You asked.", { waits: true }), markup: `<p class="panel-note panel-note-waits">${glyph("clock")}<span>You asked.</span></p>` },
  { name: "a Panel's viewer", drawn: panelViewer(h("i"), "Noa Levi", retry()), markup: `<div class="panel-viewer"><i></i><span class="panel-viewer-name">Noa Levi</span>${retry().outerHTML}</div>` },
  { name: "Ways in, by a letter and by an avatar", drawn: waysIn([wayIn({ lead: "Google", name: "Continue with Google", href: "/g" }), wayIn({ lead: h("i"), name: "Noa Levi", end: h("s"), href: "/n" })]),
    markup: `<ul class="ways-in"><li><a class="way-in" href="/g"><span class="way-in-letter" aria-hidden="true">G</span><span class="way-in-name">Continue with Google</span></a></li>` +
      `<li><a class="way-in" href="/n"><i></i><span class="way-in-name">Noa Levi</span><s></s></a></li></ul>` },
  { name: "a small Ink tile, of a name", drawn: inkTile({ name: "Acme", small: true }), markup: '<span class="ink-tile ink-tile-small" aria-hidden="true">A</span>' },
  { name: "an Ink tile of an icon", drawn: inkTile({ glyph: "eye" }), markup: `<span class="ink-tile" aria-hidden="true">${glyph("eye")}</span>` },
  { name: "an App and person", drawn: appAndPerson(h("i")),
    markup: `<div class="app-and-person" aria-hidden="true">${inkTile({ glyph: "square-terminal" }).outerHTML}<span class="app-and-person-line"></span><span class="app-and-person-stop"></span><span class="app-and-person-line app-and-person-next"></span><i></i></div>` },
  { name: "Invitations", drawn: invitations("Acme invited you", [invitation("acme labs", "As Developer", retry())]),
    markup: `<section class="well invitations"><h2 class="invitations-title">Acme invited you</h2><ul class="invitations-list"><li class="invitation"><span class="ink-tile" aria-hidden="true">A</span>` +
      `<div class="invitation-text"><h3 class="invitation-name">acme labs</h3><p class="invitation-terms">As Developer</p></div><div class="invitation-answers">${retry().outerHTML}</div></li></ul></section>` },
  { name: "an Arrival", drawn: arrival({ lead: "Every change,", rest: "to live.", line: h("s") }, h("i"), ["Cobranch", "·"]),
    markup: `<div class="arrival"><div class="arrival-body"><header class="arrival-beside"><div class="arrival-brand">${mark("Cobranch").outerHTML}<span class="arrival-name" aria-hidden="true">Cobranch</span></div>` +
      `<p class="arrival-words">Every change, <span class="arrival-rest">to live.</span></p><div class="arrival-line" aria-hidden="true"><s></s></div></header><i></i></div><footer class="arrival-foot"><span>Cobranch</span><span>·</span></footer></div>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

test("a Lead sentence says something else in place, and the link that has the focus keeps it", () => {
  const parts = (words) => ["One waits, ", { words, key: "built", href: "?built" }];
  const el = leadSentence("Two issues are open.", parts("one is being built"));
  document.body.append(el);
  el.querySelector("a").focus();
  showLead(el, "Three issues are open.", parts("two are being built"));
  assert.deepEqual([el.textContent, document.activeElement.textContent, document.activeElement.isConnected], ["Three issues are open. One waits, two are being built", "two are being built", true]);
  showLead(el, "No issue is open.");
  assert.equal(el.textContent, "No issue is open.");
  el.remove();
});

test("a line that is cut says the whole of it in its tooltip, and one that isn't, or that wraps, says nothing", async (t) => {
  const title = (row) => row.querySelector(".list-row-name"), meta = (row) => row.querySelector(".list-row-meta");
  const row = (attrs) => listRow({ title: ["ACME-7 ", h("code", {}, "main")], meta: "3 commits", ...attrs });
  const cases = [
    { name: "a row's title", line: title(row()), want: "ACME-7 main" },
    { name: "a row's title that is a link", line: title(row({ href: "/7" })), want: "ACME-7 main" },
    { name: "a row's meta", line: meta(row()), want: "3 commits" },
    { name: "the title of a row that wraps", line: title(row({ wrapped: true })), want: null },
    { name: "the meta of a row that wraps", line: meta(row({ wrapped: true })), want: null },
    { name: "a row's title on its page, over words", line: title(row({ href: "/7", words: "Every push of a day" })), want: "ACME-7 main" },
    { name: "a page's line that its header cuts", line: pageHeader({ title: "Builder", description: ["Anthropic", " · no tasks"], cut: true }).querySelector(".page-header-cut"), want: "Anthropic · no tasks" },
    { name: "a page's line that wraps", line: pageHeader({ title: "Builder", description: "No tasks" }).querySelector(".page-header-description"), want: null },
  ];
  for (const { name, line, want } of cases) {
    await t.test(name, () => {
      const over = (scrollWidth) => { Object.assign(line, { scrollWidth, clientWidth: 100 }); line.dispatchEvent({ type: "pointerenter" }); return line.getAttribute("title"); };
      assert.equal(over(140), want);
      assert.equal(over(100), null, "once it has room");
    });
  }
});

test("a link in a line that is cut moves into its view once the keyboard reaches it, and the line starts over after", async (t) => {
  for (const { name, keyboard, movedCount } of [{ name: "the keyboard", keyboard: true, movedCount: 1 }, { name: "a press, which finds it where it is", keyboard: false, movedCount: 0 }]) {
    await t.test(name, () => {
      const link = h("a", { href: "/noa" }, "Noa Levi"), moves = [];
      const line = listRow({ title: "main", meta: ["#7 · ", link] }).querySelector(".list-row-meta");
      Object.assign(link, { matches: (selector) => selector === ":focus-visible" && keyboard, scrollIntoView: (to) => moves.push(to) });
      link.dispatchEvent({ type: "focusin", bubbles: true });
      assert.equal(moves.length, movedCount);
      line.scrollLeft = 37;
      link.dispatchEvent({ type: "focusout", bubbles: true });
      assert.equal(line.scrollLeft, 0);
    });
  }
});

test("failure is hidden until it fails", () => {
  const { el } = failure();
  assert.equal(el.hidden, true);
});

test("fail shows why, in the element its page placed", async (t) => {
  const cases = [
    { name: "an error", errs: [new Error("It broke.")], want: notice("danger", null, "It broke.") },
    { name: "one that asks to confirm", errs: [{ tone: "warning", message: "Archive it anyway?" }], want: notice("warning", null, "Archive it anyway?") },
    { name: "an error after one that asked to confirm", errs: [{ tone: "warning", message: "Archive it anyway?" }, new Error("It broke.")], want: notice("danger", null, "It broke.") },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { el, fail } = failure();
      c.errs.forEach(fail);
      assert.equal(el.outerHTML, c.want.outerHTML);
    });
  }
});
