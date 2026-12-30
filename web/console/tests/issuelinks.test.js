// Tests of the words for a branch's links to issues (lib/issues.js): the branch page's meta line, and what made each link
// in its link dialog. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// Element is as much of a DOM element as lib/dom.js's h and lib/statusicons.js use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", title: "", innerHTML: "", children: [], attributes: new Map(), dataset: {}, style: { setProperty() {} } });
    this.classList = { add: (...names) => { this.className += " " + names.join(" "); } };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  addEventListener() {}
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {}, querySelectorAll: () => [] };
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
// The status icons read the statuses of the issues they show (lib/statusicons.js). Those reads aren't found here.
globalThis.fetch = async () => ({ ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) });
const { branchIssueLinks, linkHow } = await import("../public/assets/lib/issues.js");

// shown is what parts read as text: each status icon as its word in brackets, each link as its text, then where it
// leads.
const shown = (parts) => [parts].flat(Infinity).filter((p) => p != null).map((p) => (typeof p === "string" ? p
  : p.className.includes("status-icon") ? "[" + p.children.map((c) => c.attributes.get("aria-label") ?? c.children.join("")).join("") + "]" : p.children.join("") + " <" + p.attributes.get("href") + ">")).join("");

test("branchIssueLinks", () => {
  const org = { slug: "acme" };
  const issue = (number, verb, status = "todo") => ({ number, identifier: "ACME-" + number, title: "Issue " + number, verb, status });
  const tt = [
    { name: "no issue", issues: [], want: "" },
    { name: "one it fixes", issues: [issue(42, "fixes", "in_progress")], want: " · fixes [In progress]\u00a0ACME-42 </acme/issues/ACME-42>" },
    { name: "those it fixes, then those it is part of", issues: [issue(42, "fixes"), issue(43, "fixes", "in_review"), issue(30, "part-of", "merged")],
      want: " · fixes [Todo]\u00a0ACME-42 </acme/issues/ACME-42>, [In review]\u00a0ACME-43 </acme/issues/ACME-43> · part of [Merged]\u00a0ACME-30 </acme/issues/ACME-30>" },
    { name: "only one it is part of", issues: [issue(30, "part-of", "delivered")], want: " · part of [Delivered]\u00a0ACME-30 </acme/issues/ACME-30>" },
  ];
  for (const { name, issues, want } of tt) assert.equal(shown(branchIssueLinks(org, issues)), want, name);
});

test("linkHow", () => {
  const tt = [
    { name: "by its name", link: { linkOrigin: "name", verb: "fixes", verbOrigin: "text" }, want: "Linked by its name" },
    { name: "by its name, the description saying part of", link: { linkOrigin: "name", verb: "part-of", verbOrigin: "text" },
      want: "Linked by its name, and its description says part of" },
    { name: "by its description, as part of it", link: { linkOrigin: "description", verb: "part-of", verbOrigin: "text" },
      want: "Linked by its description, which says part of" },
    { name: "by its description, as fixing it", link: { linkOrigin: "description", verb: "fixes", verbOrigin: "text" }, want: "Linked by its description" },
    { name: "by its name, its verb set by hand", link: { linkOrigin: "name", verb: "part-of", verbOrigin: "hand" }, want: "Linked by its name, its verb set by hand" },
    { name: "by hand, with its verb", link: { linkOrigin: "hand", verb: "part-of", verbOrigin: "hand" }, want: "Linked by hand" },
    { name: "by hand, the description saying part of", link: { linkOrigin: "hand", verb: "part-of", verbOrigin: "text" },
      want: "Linked by hand, and its description says part of" },
  ];
  for (const { name, link, want } of tt) assert.equal(linkHow(link), want, name);
});
