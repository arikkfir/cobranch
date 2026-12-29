// Tests of how the sidebar shows an organization's sections (lib/sidebar.js, lib/sections.js): the items it draws, that it
// draws them again as they change, and that it hides its places until it knows what each holds. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, change, settled } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { readSection, remember } = await import("../public/assets/lib/sections.js");
const { sidebar } = await import("../public/assets/lib/sidebar.js");

const item = (key) => ({ key, label: "Item " + key, href: "/acme/things/" + key });
// organization is an organization of its own for a test.
let orgCount = 0;
const organization = () => ({ id: "o" + ++orgCount, slug: "org" + orgCount, name: "Acme" });
const draw = (org) => sidebar(org, () => true, "");

test("the items of a section", async (t) => {
  const listPath = "/things";
  answers[listPath] = {};
  const cases = [
    { name: "are those read", act: () => {}, want: ["Item 1"] },
    { name: "start with what the viewer opened, as soon as they do", act: (org) => remember(org, "things", item("2")), want: ["Item 2", "Item 1"] },
    { name: "are read again once their list changes, however lately they were read, each time", act: async (org, listed) => {
      for (const key of ["2", "3"]) {
        listed.push(item(key));
        assert.ok(change(listPath), "nothing follows the list");
        await settled();
      }
    }, want: ["Item 1", "Item 2", "Item 3"] },
    { name: "aren't those of another organization", act: () => remember(organization(), "things", item("2")), want: ["Item 1"] },
  ];
  for (const { name, act, want } of cases) {
    await t.test(name, async () => {
      const org = organization(), listed = [item("1")];
      orgPages.clear();
      orgPages.set("things", { nav: { label: "Things", items: async () => ({ items: [...listed], count: listed.length, follow: [[listPath, '"1"']] }) } });
      const shown = draw(org).querySelector(".app-sidebar-section");
      await settled();
      await act(org, listed);
      assert.deepEqual({ items: shown.querySelectorAll(".nav-sub-item-label").map((label) => label.textContent), count: shown.querySelector(".nav-item-count").textContent }, { items: want, count: String(listed.length) });
    });
  }
});

test("the sidebar hides its places until each section was read once", async (t) => {
  const cases = [{ read: [], hidden: true }, { read: ["things"], hidden: true }, { read: ["others"], hidden: true }, { read: ["things", "others"], hidden: false }];
  for (const { read, hidden } of cases) {
    await t.test(read.length ? read.join(" and ") + " read" : "none read", async () => {
      const org = organization();
      orgPages.clear();
      for (const part of ["things", "others"]) orgPages.set(part, { nav: { label: part, items: async () => ({ items: [] }) } });
      await Promise.all(read.map((part) => readSection(org, part)));
      const places = draw(org).querySelector(".app-sidebar-nav");
      assert.equal(places.getAttribute("aria-busy"), hidden ? "true" : null);
      await settled();
      assert.equal(places.getAttribute("aria-busy"), null);
    });
  }
});
