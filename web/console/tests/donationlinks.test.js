// Test of the installation's ways to donate, from what the page hands the Console (console.js) to the shell
// (lib/layout.js). A file of its own, since the shell is built once from the configuration: layout.test.js has the
// shell without them. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { app } from "./support/shell.js";

const { start } = await import("../public/assets/console.js");
const { frame } = await import("../public/assets/lib/layout.js");

test("the island has Donate where the installation has ways to donate, signed out too, and a phone's header has none", async () => {
  // The viewer's call never ends: the configuration is all that this test needs of the start.
  const loaded = Promise.resolve({ files: {}, me: new Promise(() => {}), donationLinks: [{ name: "Ko-fi", note: "Buy a coffee", url: "https://ko-fi.test/acme" }] });
  start(loaded, "/", () => false);
  await loaded;
  frame({ org: null, can: () => false, crumbs: [{ label: "Home" }], subject: null });
  const donateCount = (selector) => app.querySelectorAll(selector + " .island-donate").length;
  assert.deepEqual([donateCount(".island"), donateCount(".phone-header")], [1, 0]);
});
