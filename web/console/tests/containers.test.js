// Tests of what holds a page's words (lib/ui/containers.js): the markup of a banner in each tone, with and without a
// title, a text and actions, and what assistive technology hears of it, and that of an Empty state and a card's note;
// and what a form's failure banner shows of an error, in which tone, and that the element its page placed stays the one
// it shows. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { ghostButton } from "../public/assets/lib/ui/actions.js";
import { banner, bannerLedBy, cardNote, emptyState, failure, plainBanner } from "../public/assets/lib/ui/containers.js";

const glyph = (name) => icon(name).outerHTML;
const retry = () => ghostButton("Retry", { size: "xs" });
const words = `<div class="banner-text"><span class="banner-title">Not saved</span><p>Try again.</p></div>`;

for (const { name, drawn, markup } of [
  { name: "an info banner", drawn: banner("info", "Not saved", "Try again."), markup: `<div class="banner banner-info" role="status">${glyph("info")}${words}</div>` },
  { name: "a success banner", drawn: banner("success", "Not saved", "Try again."), markup: `<div class="banner banner-success" role="status">${glyph("circle-check")}${words}</div>` },
  { name: "a warning banner", drawn: banner("warning", "Not saved", "Try again."), markup: `<div class="banner banner-warning" role="status">${glyph("triangle-alert")}${words}</div>` },
  { name: "a danger banner, which interrupts", drawn: banner("danger", "Not saved", "Try again."), markup: `<div class="banner banner-danger" role="alert">${glyph("circle-x")}${words}</div>` },
  { name: "a banner without a title", drawn: banner("info", null, "Try again."),
    markup: `<div class="banner banner-info" role="status">${glyph("info")}<div class="banner-text"><p>Try again.</p></div></div>` },
  { name: "a banner of a title alone", drawn: banner("info", "Not saved"),
    markup: `<div class="banner banner-info" role="status">${glyph("info")}<div class="banner-text"><span class="banner-title">Not saved</span></div></div>` },
  { name: "a banner whose text holds a link", drawn: banner("info", null, ["See ", h("a", { href: "/a" }, "why"), "."]),
    markup: `<div class="banner banner-info" role="status">${glyph("info")}<div class="banner-text"><p>See <a href="/a">why</a>.</p></div></div>` },
  { name: "a banner's actions, but for one that isn't there", drawn: banner("info", "Not saved", "Try again.", null, retry()),
    markup: `<div class="banner banner-info" role="status">${glyph("info")}${words}${retry().outerHTML}</div>` },
  { name: "a banner led by another icon", drawn: bannerLedBy(icon("eye"), "info", "Not saved", "Try again.", retry()),
    markup: `<div class="banner banner-info" role="status">${glyph("eye")}${words}${retry().outerHTML}</div>` },
  { name: "a danger banner led by another icon interrupts too", drawn: bannerLedBy(icon("octagon-alert"), "danger", "Not saved", "Try again."),
    markup: `<div class="banner banner-danger" role="alert">${glyph("octagon-alert")}${words}</div>` },
  { name: "a plain banner", drawn: plainBanner("Not saved."), markup: `<p class="banner banner-danger banner-plain">Not saved.</p>` },
  { name: "a plain banner without text yet", drawn: plainBanner(), markup: `<p class="banner banner-danger banner-plain" hidden></p>` },
  { name: "an Empty state", drawn: emptyState("bot", "No agents yet", "Make one."),
    markup: `<div class="empty"><div class="empty-icon">${glyph("bot")}</div><h2 class="empty-title">No agents yet</h2><p class="empty-description">Make one.</p></div>` },
  { name: "an Empty state with an action", drawn: emptyState("bot", "No agents yet", "Make one.", retry()),
    markup: `<div class="empty"><div class="empty-icon">${glyph("bot")}</div><h2 class="empty-title">No agents yet</h2><p class="empty-description">Make one.</p>${retry().outerHTML}</div>` },
  { name: "an Empty state for a whole page", drawn: emptyState("bot", "No such agent", "It is gone.", null, "h1"),
    markup: `<div class="empty"><div class="empty-icon">${glyph("bot")}</div><h1 class="empty-title">No such agent</h1><p class="empty-description">It is gone.</p></div>` },
  { name: "a card's note", drawn: cardNote("No file yet."), markup: `<p class="card-body card-note">No file yet.</p>` },
  { name: "a card's note that a card sets apart", drawn: cardNote(["No agent yet.", h("a", { href: "/agents" }, "Make one")], "activity-none"),
    markup: `<p class="card-body card-note activity-none">No agent yet.<a href="/agents">Make one</a></p>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

test("failure is hidden until it fails", () => {
  const { el } = failure();
  assert.equal(el.hidden, true);
});

test("fail shows why, in the element its page placed", async (t) => {
  const cases = [
    { name: "an error", errs: [new Error("It broke.")], want: banner("danger", null, "It broke.") },
    { name: "one that asks to confirm", errs: [{ tone: "warning", message: "Archive it anyway?" }], want: banner("warning", null, "Archive it anyway?") },
    { name: "an error after one that asked to confirm", errs: [{ tone: "warning", message: "Archive it anyway?" }, new Error("It broke.")], want: banner("danger", null, "It broke.") },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { el, fail } = failure();
      c.errs.forEach(fail);
      assert.equal(el.outerHTML, c.want.outerHTML);
    });
  }
});
