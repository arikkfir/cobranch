// Tests of lib/webhookdata.js, what the form of a webhook makes of what it holds: the body it sends, the events it wants,
// what it watches and which webhooks a header may copy from. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { branchField, copyLabel, copySources, wantedEvents, watchedIssues, webhookBody } from "../public/assets/lib/webhookdata.js";

test("webhookBody", async (t) => {
  const cases = [
    {
      name: "a new header sends its value",
      headers: [["Authorization", "Bearer sk-1"]],
      want: [{ name: "Authorization", value: "Bearer sk-1" }],
    },
    {
      name: "a sealed header left empty goes by its name alone, which keeps its value",
      headers: [["Authorization", ""], ["X-Team", "web"]],
      want: [{ name: "Authorization" }, { name: "X-Team", value: "web" }],
    },
    {
      name: "names are trimmed, values are not",
      headers: [[" X-Token ", " t "]],
      want: [{ name: "X-Token", value: " t " }],
    },
    { name: "no headers sends none", headers: [], want: [] },
    {
      name: "a copied header goes by its name and the webhook it copies from, with no value",
      headers: [[" Authorization ", "", "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"], ["anthropic-version", "2023-06-01"]],
      want: [{ name: "Authorization", fromWebhookID: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" }, { name: "anthropic-version", value: "2023-06-01" }],
    },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const body = webhookBody(" https://hooks.example.com/fire ", ["push"], "text", c.headers);
      assert.deepEqual(body, { url: "https://hooks.example.com/fire", events: ["push"], bodyFormat: "text", branches: [], issues: [], headers: c.want });
    });
  }
  const watches = [
    { name: "empty fields send empty lists, which watch everything", branches: "", issues: "", want: [[], []] },
    { name: "names and numbers are split at commas and trimmed", branches: " live-3, release/2.4 ", issues: "12, 31", want: [["live-3", "release/2.4"], [12, 31]] },
    { name: "empty words are dropped", branches: "live-3,, ,", issues: ",12,", want: [["live-3"], [12]] },
    { name: "an issue may keep its #", branches: "", issues: "#12, 31", want: [[], [12, 31]] },
    { name: "a quoted name keeps its commas", branches: 'live-3, "release,2024"', issues: "", want: [["live-3", "release,2024"], []] },
    { name: "a quoted name doubles its own quotes", branches: '"say""hi"', issues: "", want: [['say"hi'], []] },
  ];
  for (const c of watches) {
    await t.test(c.name, () => {
      const body = webhookBody("https://hooks.example.com", ["run.ended"], "text", [], c.branches, c.issues);
      assert.deepEqual([body.branches, body.issues], c.want);
    });
  }
  await t.test("a webhook that wants no event is refused unsent", () => {
    assert.throws(() => webhookBody("https://hooks.example.com", [], "event", []), { message: "Choose at least one event.", status: 400 });
  });
});

test("branchField", async (t) => {
  const cases = [
    { name: "no branches is an empty field", branches: [], want: "" },
    { name: "names are comma-separated", branches: ["live-3", "release/2.4"], want: "live-3, release/2.4" },
    { name: "a name with a comma is quoted", branches: ["live-3", "release,2024"], want: 'live-3, "release,2024"' },
    { name: "a name with a quote is quoted, its quote doubled", branches: ['say"hi'], want: '"say""hi"' },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.equal(branchField(c.branches), c.want));
    await t.test(c.name + ", and reads back as the same names", () => {
      assert.deepEqual(webhookBody("https://hooks.example.com", ["push"], "event", [], branchField(c.branches)).branches, c.branches);
    });
  }
});

test("watchedIssues", async (t) => {
  const refused = [
    { name: "a word", issues: "12, twelve", word: "twelve" },
    { name: "zero", issues: "0", word: "0" },
    { name: "a negative number", issues: "-4", word: "-4" },
    { name: "a fraction", issues: "1.5", word: "1.5" },
    { name: "a bare #", issues: "#", word: "#" },
  ];
  for (const c of refused) {
    await t.test(c.name + " is refused unsent", () => {
      assert.throws(() => watchedIssues(c.issues), { message: "Issues are numbers, such as 12 or 31. “" + c.word + "” is not one.", status: 400 });
    });
  }
});

test("copyLabel", async (t) => {
  const cases = [
    { name: "a long path keeps its last two parts", url: "https://api.anthropic.com/v1/claude_code/routines/trig_01Ab7Qk3/fire", want: "api.anthropic.com/…/trig_01Ab7Qk3/fire" },
    { name: "a path of two parts stays whole", url: "https://deploy.example.com/hooks/cobranch", want: "deploy.example.com/hooks/cobranch" },
    { name: "a path of one part stays whole", url: "https://hooks.example.com/cobranch", want: "hooks.example.com/cobranch" },
    { name: "no path is the host alone", url: "https://hooks.example.com/", want: "hooks.example.com" },
    { name: "a port stays with the host", url: "https://hooks.example.com:8443/a/b/c", want: "hooks.example.com:8443/…/b/c" },
    { name: "what isn't a URL stays as it is", url: "not a url", want: "not a url" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.equal(copyLabel(c.url), c.want));
  }
});

test("copySources", async (t) => {
  const routine = { id: "w1", headerNames: ["Authorization", "anthropic-version"] };
  const bare = { id: "w2", headerNames: [] };
  const other = { id: "w3", headerNames: ["X-Token"] };
  const cases = [
    { name: "a new webhook may copy from every webhook with headers", exceptID: null, want: [routine, other] },
    { name: "a changed webhook doesn't copy from itself", exceptID: "w1", want: [other] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(copySources([routine, bare, other], c.exceptID), c.want));
  }
});

test("wantedEvents", async (t) => {
  const cases = [
    { name: "a new webhook sends what is checked", checked: ["push"], current: [], want: ["push"] },
    { name: "unchecking a listed kind drops it", checked: ["push"], current: ["push", "run.ended"], want: ["push"] },
    { name: "a kind the Console doesn't list yet is kept", checked: ["push"], current: ["push", "branch.renamed"], want: ["push", "branch.renamed"] },
    { name: "the auto-merge kind is listed, so unchecking it drops it", checked: [], current: ["auto_merge.changed"], want: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(wantedEvents(c.checked, c.current), c.want));
  }
});
