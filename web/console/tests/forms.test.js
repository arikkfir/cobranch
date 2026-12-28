// Tests of a form's failure banner (lib/forms.js): what it shows of an error, in which tone, and that the element its
// page placed stays the one it shows. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { failure } from "../public/assets/lib/forms.js";
import { banner } from "../public/assets/lib/ui/containers.js";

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
