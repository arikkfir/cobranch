// Tests of what holds a page's words (lib/ui/containers.js): the markup of a notice in each tone, with and without a
// title, a text, actions and what lies beneath, and what assistive technology hears of it, and that of an Empty state, a
// card's note, the headers of a page and of a section, and a Panel; and what a form's failure shows of an error, in which tone, and that the element its page placed stays
// the one it shows. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { ghostButton } from "../public/assets/lib/ui/actions.js";
import { cardNote, emptyState, failure, notice, noticeWith, pageHeader, pageTitle, panel, sectionHeader, sectionTitle } from "../public/assets/lib/ui/containers.js";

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
    markup: `<div class="empty"><div class="empty-icon">${glyph("bot")}</div><h2 class="empty-title">No agents yet</h2><p class="empty-description">Make one.</p></div>` },
  { name: "an Empty state with an action", drawn: emptyState("bot", "No agents yet", "Make one.", retry()),
    markup: `<div class="empty"><div class="empty-icon">${glyph("bot")}</div><h2 class="empty-title">No agents yet</h2><p class="empty-description">Make one.</p>${retry().outerHTML}</div>` },
  { name: "an Empty state for a whole page", drawn: emptyState("bot", "No such agent", "It is gone.", null, "h1"),
    markup: `<div class="empty"><div class="empty-icon">${glyph("bot")}</div><h1 class="empty-title">No such agent</h1><p class="empty-description">It is gone.</p></div>` },
  { name: "a card's note", drawn: cardNote("No file yet."), markup: `<p class="card-body card-note">No file yet.</p>` },
  { name: "a card's note that a card sets apart", drawn: cardNote(["No agent yet.", h("a", { href: "/agents" }, "Make one")], "activity-none"),
    markup: `<p class="card-body card-note activity-none">No agent yet.<a href="/agents">Make one</a></p>` },
  { name: "a Page header of a title", drawn: pageHeader({ title: "Artifacts" }),
    markup: `<header class="page-header"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title">Artifacts</h1></div></div></header>` },
  { name: "a Page header with a line and actions", drawn: pageHeader({ title: "Agents", description: ["Actors like ", h("b", {}, "people")], actions: [retry()] }),
    markup: `<header class="page-header"><div class="page-header-text"><div class="page-header-line"><h1 class="page-header-title">Agents</h1></div><p class="page-header-description">Actors like <b>people</b></p></div><div class="page-header-actions">${retry().outerHTML}</div></header>` },
  { name: "a Page header led by whom it is about, whose line is cut and says its whole", drawn: pageHeader({ lead: h("i"), before: icon("eye"), title: "Builder", mark: [h("s"), null], description: ["Anthropic", " · no tasks"], cut: true }),
    markup: `<header class="page-header page-header-led"><i></i><div class="page-header-text"><div class="page-header-line">${glyph("eye")}<h1 class="page-header-title">Builder</h1><s></s></div><p class="page-header-description page-header-cut" title="Anthropic · no tasks">Anthropic · no tasks</p></div></header>` },
  { name: "a page's title in code type", drawn: pageTitle("feature/push-worker", { code: true }), markup: `<h1 class="page-header-title page-header-code">feature/push-worker</h1>` },
  { name: "a Section header of a title", drawn: sectionHeader("Activity"),
    markup: `<header class="section-header"><div class="section-header-text"><h2 class="section-header-title">Activity</h2></div></header>` },
  { name: "a Section header with a line and an action, but for one that isn't there", drawn: sectionHeader("Webhooks", "Who hears.", null, retry()),
    markup: `<header class="section-header"><div class="section-header-text"><h2 class="section-header-title">Webhooks</h2><p class="section-header-description">Who hears.</p></div><div class="section-header-actions">${retry().outerHTML}</div></header>` },
  { name: "a section's title that labels something", drawn: sectionTitle("Where", { id: "where" }), markup: `<h2 class="section-header-title" id="where">Where</h2>` },
  { name: "a Panel, the page's main", drawn: panel({ lead: h("i"), title: "Sign in", text: "With your account." }, retry()),
    markup: `<main class="panel"><i></i><div class="panel-text"><h1 class="panel-title">Sign in</h1><p>With your account.</p></div>${retry().outerHTML}</main>` },
  { name: "a Panel without a text", drawn: panel({ title: "Sign in" }), markup: `<main class="panel"><div class="panel-text"><h1 class="panel-title">Sign in</h1></div></main>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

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
