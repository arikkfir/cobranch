// Tests of an issue's words as they are written (lib/issuedraft.js): Write and Preview, which shows the draft as the issue's page
// will show it once saved, and Edit, which saves them, over someone else's too. Preview asks the API to render the draft and shows
// only the latest answer: Markdown as the API rendered it, MDX through the browser's renderer, a note for an empty draft, and why
// a draft can't be shown. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { answers, sent, settled, statuses, tellWindow } from "./support/shell.js";

// The image's build adds the Console's DOMPurify, so a test run has none. This stand-in keeps an MDX page's HTML as
// it is.
registerHooks({ resolve: (specifier, context, next) => specifier.endsWith("/vendor/mdx/dompurify.js")
  ? { url: "data:text/javascript,export default { sanitize: (html) => ({ innerHTML: html, querySelectorAll: () => [] }) }", shortCircuit: true }
  : next(specifier, context) });

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
let posted = []; // what the page posted to its frames
const { createElement } = document;
document.createElement = (tag) => {
  const el = createElement(tag);
  if (tag === "iframe") el.contentWindow = { postMessage: (message) => posted.push(message) };
  return el;
};
// renders are what the API answers to the next previews, in order, each a response or a promise of one.
let renders = [];
const preview = "/orgs/acme/issues/preview", { fetch } = globalThis;
globalThis.fetch = async (url, options) => {
  if (!String(url).endsWith(preview)) return fetch(url, options);
  sent.push([options.method, preview, JSON.parse(options.body)]);
  return renders.shift();
};
const { editButton } = await import("../public/assets/lib/issuedraft.js");
const { ghostButton } = await import("../public/assets/lib/ui/actions.js");

// response is what the REST API answers: status, with body as its JSON.
const response = (status, body) => ({ status, ok: status < 300, headers: { get: () => null }, json: async () => body });
const { body } = document, place = "/orgs/acme/issues/2";
const issue = { id: "i2", identifier: "ACME-2", number: 2, kind: "issue", title: "Fix the footer", status: "todo", blockedBy: [], labels: [], version: 1,
  description: "Saved", descriptionFormat: "markdown", descriptionHTML: "<p>Saved</p>" };
const byClass = (el, name) => el.querySelectorAll("." + name);
const buttonNamed = (el, words) => el.querySelectorAll("button").find((x) => x.textContent.trim() === words);
let refreshedCount = 0, refreshErr = null; // how often the page was read again, and why it can't be

// editor opens the issue's Edit dialog, and answers its parts: its subject line, its text and their box, its views, preview's
// words, and the description among them.
function editor() {
  editButton({ org: { id: "o1", slug: "acme", name: "Acme" }, issue, can: () => true, refresh: async () => { refreshedCount++; if (refreshErr) throw refreshErr; }, fail: (err) => assert.fail(err), path: place, tag: '"1"' }, (attrs) => ghostButton("Edit", attrs)).click();
  const dialog = body.querySelectorAll("dialog").at(-1), [box, shown] = byClass(dialog, "draft-words");
  return { dialog, box, shown, text: box.querySelectorAll("textarea").at(-1), subject: dialog.querySelector(".draft-subject"), write: buttonNamed(dialog, "Write"), preview: buttonNamed(dialog, "Preview"),
    description: () => shown.querySelector(".issue-description") };
}
// rendererFrame is the frame that renders an MDX draft, which starts hidden in the page, and fromFrame hands the page a message
// from it, as its window would.
const rendererFrame = () => body.querySelectorAll("iframe").findLast((x) => x.parentElement === body);
const fromFrame = (frame, data) => tellWindow({ type: "message", source: frame.contentWindow, data });

beforeEach(() => {
  body.querySelectorAll("dialog").forEach((el) => el.remove());
  [sent.length, refreshedCount, refreshErr] = [0, 0, null];
  for (const all of [answers, statuses]) for (const path of Object.keys(all)) delete all[path];
});

test("Write and Preview switch between the text box and the draft as it will show", async () => {
  const e = editor();
  assert.equal(e.text.value, "Saved");
  assert.deepEqual([e.write.getAttribute("aria-pressed"), e.preview.getAttribute("aria-pressed"), e.box.hidden, e.shown.hidden], ["true", "false", false, true]);
  renders = [response(200, { descriptionFormat: "markdown", descriptionHTML: "<p>Saved</p>" })];
  e.preview.click();
  assert.deepEqual([e.write.getAttribute("aria-pressed"), e.preview.getAttribute("aria-pressed"), e.box.hidden, e.shown.hidden], ["false", "true", true, false]);
  assert.equal(e.description().textContent, "Rendering…");
  await settled();
  e.write.click();
  assert.deepEqual([e.write.getAttribute("aria-pressed"), e.preview.getAttribute("aria-pressed"), e.box.hidden, e.shown.hidden], ["true", "false", false, true]);
  assert.equal(document.activeElement, e.text);
});

test("Preview asks the API to render the draft and shows its answer", async (t) => {
  const cases = [
    { name: "Markdown, as the API rendered it", draft: "Hi @ada", answer: response(200, { descriptionFormat: "markdown", descriptionHTML: "<p>Hi <a class=\"mention\">Ada</a></p>" }),
      check: (shown) => assert.match(byClass(shown, "document-frame")[0].getAttribute("srcdoc"), /<body class="document"><p>Hi <a class="mention">Ada<\/a><\/p>$/) },
    { name: "an empty draft", draft: "", answer: response(200, { descriptionFormat: "markdown" }),
      check: (shown) => assert.equal(shown.textContent, "Nothing to preview yet.") },
    { name: "a draft the API refuses", draft: "x".repeat(10), answer: response(400, { title: "Bad Request", detail: "the description is too long" }),
      check: (shown) => {
        const [notice] = byClass(shown, "notice-danger");
        assert.equal(notice.textContent, "This draft can’t be previewedthe description is too long");
      } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const e = editor();
      e.text.value = c.draft;
      sent.length = 0;
      renders = [c.answer];
      e.preview.click();
      await settled();
      assert.deepEqual(sent, [["POST", preview, { description: c.draft }]]);
      c.check(e.description());
    });
  }
});

test("an MDX draft renders in the browser, as the issue's page renders it", async (t) => {
  const cases = [
    { name: "a draft that renders", answer: { html: "<p>Built</p>", css: "" },
      check: (shown) => assert.match(byClass(shown, "document-frame")[0].getAttribute("srcdoc"), /<body class="document"><p>Built<\/p>$/) },
    { name: "a draft that can't be shown", answer: { error: "unexpected character at 1:3" },
      check: (shown) => {
        assert.equal(byClass(shown, "notice-danger")[0].textContent, "This description can’t be shownUnexpected character at 1:3. Its source is below.");
        assert.match(byClass(shown, "document-frame")[0].getAttribute("srcdoc"), /<pre><code>&lt;Aside type=&quot;tip&quot;>Built&lt;\/Aside><\/code><\/pre>$/);
      } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const draft = '<Aside type="tip">Built</Aside>';
      const e = editor();
      e.text.value = draft;
      renders = [response(200, { descriptionFormat: "mdx" })];
      e.preview.click();
      await settled();
      assert.equal(e.description().textContent, "Rendering…");
      const description = e.description().querySelector(".issue-description");
      assert.equal(description.getAttribute("aria-busy"), "true");
      posted = [];
      fromFrame(rendererFrame(), { ready: true });
      assert.deepEqual(posted.map(({ id, description }) => ({ id, description })), [{ id: "description", description: draft }]);
      fromFrame(rendererFrame(), c.answer);
      await settled();
      await settled();
      assert.equal(description.getAttribute("aria-busy"), null);
      c.check(e.description());
    });
  }
});

test("Preview shows the latest draft's answer, whichever answer comes last", async () => {
  const e = editor();
  const resolvers = [];
  renders = [0, 1].map(() => new Promise((resolve) => resolvers.push(resolve)));
  e.text.value = "first";
  e.preview.click();
  e.write.click();
  e.text.value = "second";
  e.preview.click();
  resolvers[1](response(200, { descriptionFormat: "markdown", descriptionHTML: "<p>second</p>" }));
  await settled();
  resolvers[0](response(200, { descriptionFormat: "markdown", descriptionHTML: "<p>first</p>" }));
  await settled();
  assert.match(byClass(e.shown, "document-frame")[0].getAttribute("srcdoc"), /<body class="document"><p>second<\/p>$/);
});

test("an answer to an earlier Preview renders nothing", async () => {
  const e = editor();
  const resolvers = [];
  renders = [0, 1].map(() => new Promise((resolve) => resolvers.push(resolve)));
  e.text.value = "<Aside>first</Aside>";
  e.preview.click();
  e.write.click();
  e.text.value = "second";
  e.preview.click();
  resolvers[1](response(200, { descriptionFormat: "markdown", descriptionHTML: "<p>second</p>" }));
  await settled();
  const frames = document.body.children.filter((x) => x.tagName === "IFRAME").length;
  resolvers[0](response(200, { descriptionFormat: "mdx" }));
  await settled();
  assert.equal(document.body.children.filter((x) => x.tagName === "IFRAME").length, frames);
  assert.match(byClass(e.shown, "document-frame")[0].getAttribute("srcdoc"), /<body class="document"><p>second<\/p>$/);
});

test("Edit saves the words from the version that it opened with, refuses an issue without a subject line, and is left by Cancel", async () => {
  answers[place] = {};
  const left = editor();
  left.dialog.querySelectorAll(".dialog-actions button").find((x) => x.textContent === "Cancel").click();
  await settled();
  assert.deepEqual([left.dialog.open, sent], [false, []]);
  const e = editor();
  e.subject.value = "  ";
  e.dialog.querySelector("form").requestSubmit();
  await settled();
  assert.deepEqual([e.dialog.querySelector("[role=alert]").textContent, sent], ["Write the subject line of the issue.", []]);
  [e.subject.value, e.text.value] = [" Fix the header ", "Written"];
  e.dialog.querySelector("form").requestSubmit();
  await settled();
  await settled();
  assert.deepEqual([sent, refreshedCount, e.dialog.open], [[["PATCH", place, { title: "Fix the header", description: "Written" }]], 1, false]);
});

test("Edit keeps the words when someone changed the issue meanwhile, and then saves them over theirs", async () => {
  answers[place] = { version: 4 };
  const e = editor(), tags = [], heard = globalThis.fetch;
  globalThis.fetch = (url, options = {}) => {
    if (options.method === "PATCH") tags.push(options.headers["If-Match"]);
    if (options.method === "PATCH" && tags.length === 1) return Promise.resolve(response(412, { title: "Changed" }));
    return heard(url, options);
  };
  e.text.value = "Mine";
  e.dialog.querySelector("form").requestSubmit();
  await settled();
  await settled();
  const notice = e.dialog.querySelector(".notice-warning"), action = e.dialog.querySelector(".dialog-actions [type=submit]");
  assert.match(notice.textContent, /^Someone changed it meanwhile\s*What you wrote is still here\./);
  assert.deepEqual([action.textContent, e.text.value, e.dialog.open, refreshedCount], ["Save mine", "Mine", true, 1], "the page under it shows theirs");
  e.dialog.querySelector("form").requestSubmit();
  await settled();
  await settled();
  globalThis.fetch = heard;
  assert.deepEqual([tags, e.dialog.open], [['"1"', '"4"'], false]);
});

test("Edit says that someone changed the issue even where the page under it can't be read again", async () => {
  answers[place] = { version: 4 };
  refreshErr = new Error("The page can't be read");
  const e = editor(), heard = globalThis.fetch;
  globalThis.fetch = (url, options = {}) => (options.method === "PATCH" ? Promise.resolve(response(412, { title: "Changed" })) : Promise.resolve(response(200, { version: 4 })));
  e.dialog.querySelector("form").requestSubmit();
  await settled();
  await settled();
  globalThis.fetch = heard;
  assert.match(e.dialog.querySelector(".notice-warning").textContent, /^Someone changed it meanwhile/);
});

test("a viewer who may not write the issue has no Edit", () => {
  assert.equal(editButton({ can: () => false }, () => assert.fail("built")), null);
});
