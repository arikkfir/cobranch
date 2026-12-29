// Tests of where the shell credits Cobranch's makers for whoever is signed out, who has no avatar's menu to say it at its
// foot (lib/layout.js; that menu's is in island.test.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { app } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { frame, showPanel } = await import("../public/assets/lib/layout.js");

const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: [] };
const footers = () => app.querySelectorAll("footer").map((footer) => footer.textContent);

test("a page that a signed-out visitor reads ends in the credit, whichever page it is", () => {
  for (const title of ["Acme", "web"]) {
    frame({ org, can: () => false, crumbs: [{ label: title }], subject: null }).append(h("h1", {}, title));
    assert.deepEqual([footers(), app.querySelector("main").closest("footer")], [["Cobranch is a Kfirs project"], null], title);
  }
  showPanel({ title: "No such organization" });
  assert.deepEqual(footers(), [], "a panel outside the shell has none");
});
