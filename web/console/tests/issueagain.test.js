// Tests of an issue's description while its page (lib/issuepage.js) or the side panel (lib/issuepanel.js) draws itself again,
// as it does at each change of the issue while someone reads it: the same description stays in its place, and another shows
// once it is rendered, in a frame as tall as the one before. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { answers, app, change, settled, tellWindow } from "./support/shell.js";

// The image's build adds the Console's DOMPurify, so a test run has none. This stand-in keeps a description's HTML as
// it is.
registerHooks({ resolve: (specifier, context, next) => specifier.endsWith("/vendor/mdx/dompurify.js")
  ? { url: "data:text/javascript,export default { sanitize: (html) => ({ innerHTML: html, querySelectorAll: () => [] }) }", shortCircuit: true }
  : next(specifier, context) });
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.CSS = { escape: (s) => s };
const create = document.createElement;
document.createElement = (tag) => Object.assign(create(tag), tag === "iframe" ? { contentWindow: { postMessage() {} } } : {});

const { showIssue } = await import("../public/assets/lib/issuepage.js");
const { issuePanel } = await import("../public/assets/lib/issuepanel.js");
const { frame } = await import("../public/assets/lib/layout.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u1", displayName: "Noa Levi" });

const { body } = document, place = "/orgs/acme/issues/2", at = "2026-12-27T10:00:00Z", noa = { id: "u1", kind: "user", displayName: "Noa Levi", username: "noa" };
const can = () => true, permissions = ["org.read", "issues.read", "issues.write"];
const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: permissions, viewerIssuePermissions: permissions };
const markdown = (words) => ({ description: words, descriptionFormat: "markdown", descriptionHTML: "<p>" + words + "</p>" });
const mdx = (words) => ({ description: '<Badge text="' + words + '" />', descriptionFormat: "mdx" });
const issue = { id: "i2", number: 2, identifier: "ACME-2", kind: "issue", title: "Fix the footer", status: "todo", priority: "high", estimate: "none", assignee: null, repository: { id: "r1", slug: "web" }, labels: [], epic: null,
  blockedBy: [], branches: [], createdAt: at, createdBy: noa, version: 3 };
Object.assign(answers, { [place + "/timeline"]: { entries: [], updatesCursor: "1", counts: { types: [], authors: [], keptCount: 0 } }, [place + "/relations"]: { relations: [] }, [place + "/branches"]: { branches: [] },
  [place + "/artifacts"]: { artifacts: [] }, [place + "/access"]: { grants: [] }, "/orgs/acme/members": { members: [] }, "/orgs/acme/agents": { agents: [] }, "/orgs/acme/labels": { labels: [] }, "/orgs/acme/repos": { repositories: [] },
  "/orgs/acme/issues": { issues: [] }, "/orgs/acme/issues/groups": { count: 0, groups: [] }, "/orgs/acme/issue-views": { views: [] },
  "/orgs/acme/issue-views/all": { id: "all", name: "All issues", builtIn: true, definition: { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false } } });

// places are where an issue shows in full: each opens it and answers the element that holds it.
const places = {
  "its page": async () => {
    const main = frame({ org, can, crumbs: [{ label: "Acme", href: "/acme" }, { label: "ACME-2" }], subject: null });
    await showIssue(org, main, can, "ACME-2");
    return main;
  },
  "the side panel": async () => {
    const panel = issuePanel({ org, can, choices: { members: [], agents: [], labels: [], repositories: [], epics: [] }, selection: { numbers: new Set(["2"]), anchor: null }, onName() {}, onClose() {} });
    app.replaceChildren(panel.el);
    await panel.show();
    return panel.el;
  },
};
// render answers html from the frame that renders an MDX description, which starts hidden in the page.
async function render(html) {
  const renderer = body.children.findLast((el) => el.tagName === "IFRAME");
  for (const data of [{ ready: true }, { html, css: "" }]) tellWindow({ type: "message", source: renderer.contentWindow, data });
  await settled();
  await settled();
}
// changeTo has the issue be one of changes, and waits until what shows it has heard and read it again.
async function changeTo(changes) {
  answers[place] = { ...issue, ...changes };
  await settled();
  assert.ok(change(place), "what shows the issue follows it");
  await new Promise((resolve) => setTimeout(resolve, 350)); // a burst of changes is over after 250 ms
}
const documentIn = (el) => el.querySelector(".document-frame");
const wordsIn = (el) => /<body[^>]*>(.*)$/.exec(documentIn(el)?.getAttribute("srcdoc"))?.[1];
const statusIn = (el) => /In progress/.test(el.textContent);

test("a change of an issue leaves its description in its place", async (t) => {
  for (const [name, open] of Object.entries(places)) {
    for (const kind of ["issue", "epic"]) {
      for (const [format, description] of [["Markdown", markdown("one")], ["MDX", mdx("one")]]) {
        await t.test(`${name}, an ${kind}, ${format}`, async () => {
          answers[place] = { ...issue, kind, ...description };
          const el = await open();
          if (format === "MDX") {
            assert.match(el.textContent, /Rendering…/);
            await render("<p>one</p>");
          }
          const shown = documentIn(el), around = shown.parentElement;
          assert.equal(wordsIn(el), "<p>one</p>");
          await changeTo({ kind, ...description, status: "in_progress", version: 4 });
          assert.ok(statusIn(el), "the change shows");
          assert.ok(documentIn(el) === shown, "its frame stays");
          assert.ok(shown.parentElement === around && el.contains(around), "a frame that moves loads again");
          assert.doesNotMatch(el.textContent, /Rendering…/);
        });
      }
    }
  }
});

test("another description shows once it is rendered, as tall as the one before until it loads", async (t) => {
  for (const [name, open] of Object.entries(places)) {
    for (const [format, descriptionOf] of [["Markdown", markdown], ["MDX", mdx]]) {
      await t.test(name + ", " + format, async () => {
        answers[place] = { ...issue, ...descriptionOf("one") };
        const el = await open();
        if (format === "MDX") await render("<p>one</p>");
        documentIn(el).style.height = "900px";
        await changeTo({ ...descriptionOf("two"), version: 4 });
        if (format === "MDX") {
          assert.equal(wordsIn(el), "<p>one</p>", "the one shown stays until the other is rendered");
          assert.doesNotMatch(el.textContent, /Rendering…/);
          await render("<p>two</p>");
        }
        assert.equal(wordsIn(el), "<p>two</p>");
        assert.equal(documentIn(el).style.height, "900px");
      });
    }
  }
});
