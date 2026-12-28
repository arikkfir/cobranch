// Tests of what a person fills in (lib/ui/forms.js): the markup of a Checkbox, a Radio, a Switch and an Option, and the
// name and the description that each gives to assistive technology. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { checkbox, option, radio, switchControl } from "../public/assets/lib/ui/forms.js";

// markupOf is el's markup with its IDs counted from 1, whatever was drawn before it.
function markupOf(el) {
  const counted = [];
  return el.outerHTML.replace(/form-\d+/g, (id) => "form-" + ((counted.includes(id) ? counted : (counted.push(id), counted)).indexOf(id) + 1));
}

for (const { name, drawn, markup } of [
  { name: "a Checkbox", drawn: checkbox({ name: "shared", value: "yes" }), markup: `<input class="checkbox" type="checkbox" name="shared" value="yes"></input>` },
  { name: "a disabled Checkbox that its page lays out", drawn: checkbox({ class: "row-pick", disabled: true }), markup: `<input class="checkbox row-pick" type="checkbox" disabled></input>` },
  { name: "a Radio", drawn: radio({ name: "method", value: "squash", required: true }), markup: `<input class="radio" type="radio" name="method" value="squash" required="true"></input>` },
  { name: "a Switch, which says it is one", drawn: switchControl({ "aria-label": "Hide whitespace" }), markup: `<input class="switch" type="checkbox" role="switch" aria-label="Hide whitespace"></input>` },
  { name: "an Option", drawn: option(checkbox({ value: "owner" }), "Owner"), markup: `<label class="option"><input class="checkbox" type="checkbox" value="owner"></input><span>Owner</span></label>` },
  { name: "an Option with help, which describes its control and isn't in its name", drawn: option(radio({ name: "where", value: "all" }), "Everywhere", "Including what comes later."),
    markup: `<label class="option"><input class="radio" type="radio" name="where" value="all" aria-labelledby="form-1" aria-describedby="form-2"></input><span id="form-1">Everywhere</span><span class="option-help" id="form-2">Including what comes later.</span></label>` },
  { name: "an Option of code that its page lays out", drawn: option(checkbox(), h("code", {}, "repo.read"), null, { class: "row-pick" }),
    markup: `<label class="option row-pick"><input class="checkbox" type="checkbox"></input><span><code>repo.read</code></span></label>` },
]) {
  test(name, () => assert.equal(markupOf(drawn), markup));
}

test("a box starts on when it is said to be, and tells of a change", () => {
  for (const build of [checkbox, radio, switchControl]) {
    let changeCount = 0;
    const el = build({ checked: true, onchange: () => changeCount++ });
    assert.equal(el.checked, true);
    el.dispatchEvent({ type: "change" });
    assert.equal(changeCount, 1);
  }
});
