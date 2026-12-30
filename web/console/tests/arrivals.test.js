// Tests of the pages of whoever comes in (lib/arrival.js): signing in (pages/sign-in.js), the first organization
// (pages/welcome.js) and letting an app in (pages/authorize.js), each opened with the answers that the servers give it.
// Where a sign-in returns is signin.test.js's. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

const app = document.createElement("div");
document.body.append(app);
document.getElementById = (id) => (id === "app" ? app : null);
const kept = new Map();
const moves = [];
Object.assign(globalThis, { window: globalThis, addEventListener() {}, setInterval: () => 0, requestAnimationFrame: () => 0, scrollTo() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  getComputedStyle: () => ({ getPropertyValue: () => "", colorScheme: "light" }), ResizeObserver: class { observe() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} },
  localStorage: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) }, history: { state: null, replaceState() {}, pushState: (state, title, address) => moves.push(address) },
  location: { href: "https://console.test/", origin: "https://console.test", host: "console.test", pathname: "/", search: "", hash: "", assign: (address) => moves.push(address) } });

// answers are what the servers answer, by method and path: a body, or a refusal's { status }. A read of anything else
// waits for good. calls are the ones that changed something, each with its body.
let answers = {};
const calls = [];
globalThis.fetch = (url, { method = "GET", body } = {}) => {
  const path = new URL(url, "https://console.test").pathname, answer = answers[method + " " + path];
  if (method !== "GET") calls.push([method + " " + path, body && JSON.parse(body)]);
  if (!answer) return new Promise(() => {});
  const status = answer.status ?? 200;
  return Promise.resolve({ status, ok: status < 400, headers: { get: () => null }, json: async () => answer });
};

const { setConfig, setMe, setOrgs } = await import("../public/assets/lib/state.js");
const { showSignIn } = await import("../public/assets/pages/sign-in.js");
const { showWelcome } = await import("../public/assets/pages/welcome.js");
const { showAuthorize } = await import("../public/assets/pages/authorize.js");
setConfig({ restURL: "", authURL: "/auth", gitURL: "", gitSSHURL: "" });

const noa = { id: "u1", displayName: "Noa Levi", username: "noa", version: 3, permissions: ["orgs.create"], emails: [{ email: "noa@example.com" }] };
const organization = (name) => ({ id: name, slug: name.toLowerCase(), name });
const invitation = (id, name, attrs) => ({ id, orgID: name, orgName: name, roleName: "Developer", email: "noa@example.com", expiresAt: "2027-01-05T12:00:00Z", ...attrs });
// joining is what the REST API answers the welcome page: what invited the viewer, whom they asked, and how many
// organizations they created of how many they may.
const joining = ({ invitations = [], requests = [], amount = 0, limit = 3 } = {}) => ({ "GET /v1/me/invitations": { invitations }, "GET /v1/me/join-requests": { joinRequests: requests.map((orgName) => ({ orgName })) },
  "GET /v1/me/usage": { organizations: { amount, limit } }, "GET /v1/me/organizations": { organizations: [organization("Acme")] } });

beforeEach(() => {
  app.replaceChildren();
  kept.clear();
  moves.length = calls.length = 0;
  Object.assign(location, { pathname: "/", search: "", hash: "" });
  setMe(noa);
  setOrgs([]);
});

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve)); };
const title = () => app.querySelector("h1").textContent;
const all = (selector) => app.querySelectorAll(selector).map((el) => el.textContent);
const button = (words) => app.querySelectorAll("button").find((el) => el.textContent === words);
const field = (name) => app.querySelector(`input[name=${name}]`);
const type = (name, value) => { field(name).value = value; field(name).dispatchEvent({ type: "input", bubbles: true }); };
const press = async (words) => { button(words).click(); await settle(); };
const submit = async () => { app.querySelector("form").dispatchEvent({ type: "submit", bubbles: true }); await settle(); };
const refusals = () => app.querySelectorAll(".notice-danger").filter((el) => !el.hidden).map((el) => el.textContent);

const providers = [{ id: "github", name: "GitHub" }, { id: "google", name: "Google" }];

test("signing in offers each provider, and first the one of last time", async () => {
  answers = { "GET /auth/providers": { providers, seeded: [] } };
  await showSignIn();
  assert.deepEqual([title(), document.title, all(".way-in")], ["Sign in to Cobranch", "Sign in · Cobranch", ["GContinue with GitHub", "GContinue with Google"]]);
  app.querySelectorAll(".way-in")[1].click();
  await showSignIn();
  assert.deepEqual([title(), all(".way-in")], ["Welcome back", ["GContinue with Googlelast time", "GContinue with GitHub"]]);
});

test("a sign-in that failed says why, and forgets the provider of last time", async () => {
  answers = { "GET /auth/providers": { providers, seeded: [] } };
  kept.set("cobranch.sign-in-provider", "google");
  Object.assign(location, { pathname: "/sign-in", search: "?error=email_taken" });
  await showSignIn();
  assert.deepEqual([title(), refusals(), all(".way-in")[0], kept.get("cobranch.sign-in-provider")],
    ["Sign in to Cobranch", ["Another account already holds your email, through a different identity provider. Sign in with that one."], "GContinue with GitHub", ""]);
});

test("signing in says what stands in its way", async (t) => {
  const cases = [
    { name: "no provider", answer: { providers: [], seeded: [] }, want: ["Sign-in isn't set up yet"] },
    { name: "an Auth server that fails", answer: { status: 503 }, want: ["Sign-in isn't answering"] },
    { name: "something else in its place", answer: { message: "Coming back soon" }, want: ["Sign-in isn't answering"] },
    { name: "demo users alone", answer: { providers: [], seeded: [{ subject: "noa", displayName: "Noa Levi" }] }, want: [], ways: ["Noa Levinoa"] },
  ];
  for (const { name, answer, want, ways = [] } of cases) await t.test(name, async () => {
    answers = { "GET /auth/providers": answer };
    await showSignIn();
    assert.deepEqual([all(".notice-title"), all(".way-in"), all(".panel-or")], [want, ways, []]);
  });
});

test("Try again asks an Auth server that failed again, and leaves the focus on the page's title", async () => {
  answers = { "GET /auth/providers": { status: 503 } };
  await showSignIn();
  answers = { "GET /auth/providers": { providers, seeded: [] } };
  await press("Try again");
  assert.deepEqual([all(".way-in").length, document.activeElement.tagName], [2, "H1"]);
});

test("whoever belongs nowhere keeps or picks their username once, then says where they will work", async (t) => {
  const taken = (username, isTaken) => ({ ["GET /v1/usernames/" + username]: { username, taken: isTaken } });
  await t.test("one that they keep", async () => {
    answers = { ...joining(), ...taken("noa", true) };
    await showWelcome();
    assert.equal(title(), "Pick your name here");
    await submit();
    assert.deepEqual([title(), calls, document.activeElement.tagName], ["Where will you work?", [], "H1"]);
    await showWelcome();
    assert.equal(title(), "Where will you work?");
  });
  await t.test("another", async () => {
    kept.clear();
    answers = { ...joining(), ...taken("noa", true), ...taken("noa-l", false), "PATCH /v1/me": { ...noa, username: "noa-l" } };
    await showWelcome();
    type("username", "noa-l");
    await submit();
    assert.deepEqual([title(), calls], ["Where will you work?", [["PATCH /v1/me", { username: "noa-l" }]]]);
  });
  await t.test("one that somebody holds", async () => {
    kept.clear();
    calls.length = 0;
    answers = { ...joining(), ...taken("noa-l", true), ...taken("dana", true) };
    await showWelcome();
    type("username", "dana");
    await submit();
    assert.deepEqual([title(), calls, all(".form-field-error")], ["Pick your name here", [], ["dana is taken. Pick another."]]);
  });
});

test("the invitation that the address names comes first, with the one primary action", async () => {
  kept.set("cobranch.username-kept-by", noa.id);
  answers = joining({ invitations: [invitation("i1", "Acme"), invitation("i2", "Orchard", { invitedBy: { id: "dan", displayName: "Dan Cohen" } })], requests: ["Umbrella", "Initech"] });
  location.hash = "#i2";
  await showWelcome();
  assert.deepEqual([all(".invitations-title"), all(".invitation-name"), all(".invitation-terms"), app.querySelectorAll(".button-primary").map((el) => el.getAttribute("aria-label")), all(".panel-note-waits")],
    [["Two organizations invited you"], ["Orchard", "Acme"], ["By Dan Cohen, as Developer, to noa@example.com, until January 5", "As Developer, to noa@example.com, until January 5"], ["Join Orchard"], ["You asked to join Umbrella and Initech. Their managers answer."]]);
});

test("Join accepts an invitation and opens its organization, and Decline leaves the rest", async () => {
  kept.set("cobranch.username-kept-by", noa.id);
  answers = { ...joining({ invitations: [invitation("i1", "Acme")] }), "POST /v1/me/invitations/i1/decline": {}, "POST /v1/me/invitations/i1/accept": organization("Acme") };
  await showWelcome();
  assert.deepEqual(all(".invitations-title"), ["Acme invited you"]);
  await press("Join");
  assert.deepEqual([calls.map(([call]) => call), moves], [["POST /v1/me/invitations/i1/accept"], ["/acme"]]);
  setOrgs([]);
  await showWelcome();
  Object.assign(answers, joining());
  await press("Decline");
  assert.deepEqual([calls.at(-1)[0], all(".invitation")], ["POST /v1/me/invitations/i1/decline", []]);
});

test("an organization's address follows its name until the viewer writes one", async () => {
  setOrgs([organization("Orchard")]);
  answers = { ...joining({ amount: 1 }), "POST /v1/orgs": { status: 409, detail: "The address noa-works is taken." } };
  await showWelcome();
  assert.deepEqual([title(), all(".panel-section-meta"), all(".panel-note")], ["Another organization", ["You created 1 of 3"], []]);
  type("name", "Noa’s Works");
  assert.deepEqual([field("slug").value, all(".form-field-help")[1]], ["noa-s-works", "It will be at console.test/noa-s-works."]);
  type("slug", "noa-works");
  type("name", "Noa Levi’s Works");
  await submit();
  assert.deepEqual([calls, refusals(), button("Start it").disabled], [[["POST /v1/orgs", { slug: "noa-works", name: "Noa Levi’s Works" }]], ["The address noa-works is taken."], false]);
  type("slug", "");
  type("name", "Acme");
  assert.equal(field("slug").value, "acme");
});

test("Ask to join another asks which one, and Back keeps what was typed", async () => {
  kept.set("cobranch.username-kept-by", noa.id);
  answers = { ...joining(), "POST /v1/orgs/acme/join-requests": {} };
  await showWelcome();
  type("name", "Orchard");
  await press("Ask to join another");
  assert.deepEqual([title(), document.activeElement === field("slug")], ["Ask to join", true]);
  await press("Back");
  assert.deepEqual([title(), field("name").value], ["Where will you work?", "Orchard"]);
  await press("Ask to join another");
  type("slug", "acme");
  type("note", "I write the docs.");
  Object.assign(answers, joining({ requests: ["Acme"] }));
  await submit();
  assert.deepEqual([calls, title(), all(".panel-note-waits")], [[["POST /v1/orgs/acme/join-requests", { note: "I write the docs." }]], "Where will you work?", ["You asked to join Acme. Its managers answer."]]);
});

test("whoever may start no organization is asked which one they join", async (t) => {
  const cases = [
    { name: "at the limit", viewer: noa, usage: { amount: 3 }, want: "You created 3 organizations, and a user may create at most 3 here. An administrator can create more for you." },
    { name: "without the permission", viewer: { ...noa, permissions: [] }, want: "An organization holds repositories, issues and agents." },
  ];
  for (const { name, viewer, usage, want } of cases) await t.test(name, async () => {
    kept.set("cobranch.username-kept-by", noa.id);
    setMe(viewer);
    answers = joining(usage);
    await showWelcome();
    assert.deepEqual([app.querySelector(".panel-text > p").textContent, all(".panel-section-title"), all(".button-primary")], [want, ["Ask to join one"], ["Ask to join"]]);
  });
});

// asked has the consent page ask about an app that sends the viewer back to redirectURI, and pick is a press on the
// option of value, which turns its radio's others off as a browser does.
const asked = async (redirectURI = "https://claude.ai/callback") => {
  answers = { "GET /auth/authorizations/t1": { client: { id: "https://claude.ai/client.json", name: "Claude" }, redirectURI } };
  await showAuthorize(["t1"]);
};
const pick = (value) => {
  const radio = app.querySelector(`input[value=${value}]`);
  for (const other of app.querySelectorAll(`input[name=${radio.getAttribute("name")}]`)) other.checked = other === radio;
  radio.dispatchEvent({ type: "change", bubbles: true });
};

test("letting an app in sends what the viewer chose", async (t) => {
  const cases = [
    { name: "as it opens", choose() {}, press: "Allow", want: { allow: true, access: "read", organizations: null } },
    { name: "in two organizations, one of them let go", choose() { pick("write"); pick("picked"); button("Acme").click(); button("Orchard").click(); button("Acme").click(); }, press: "Allow", want: { allow: true, access: "write", organizations: ["Orchard"] } },
    { name: "not now", choose() {}, press: "Not now", want: { allow: false } },
  ];
  for (const { name, choose, press: words, want } of cases) await t.test(name, async () => {
    setMe(noa);
    setOrgs([organization("Acme"), organization("Orchard")]);
    moves.length = calls.length = 0;
    await asked();
    choose();
    answers["POST /auth/authorizations/t1"] = { redirectURL: "https://claude.ai/callback?code=1" };
    await press(words);
    assert.deepEqual([calls, moves], [[["POST /auth/authorizations/t1", want]], ["https://claude.ai/callback?code=1"]]);
  });
});

test("an app waits for an organization to act in, and one that runs the installation acts in all", async () => {
  setMe({ ...noa, permissions: ["installation.manage"] });
  setOrgs([organization("Acme")]);
  await asked();
  pick("picked");
  assert.equal(button("Allow").disabled, true);
  button("Acme").click();
  assert.deepEqual([button("Allow").disabled, button("Acme").getAttribute("aria-pressed"), button("Acme").className], [false, "true", "button button-inverse button-s"]);
  pick("administer");
  assert.deepEqual([app.querySelector("input[value=picked]").disabled, app.querySelector("input[value=all]").checked, app.querySelector(".consent-picks").hidden], [true, true, true]);
});

test("the consent page says what the viewer must know before they answer", async () => {
  await asked("http://localhost:4444/callback");
  assert.deepEqual([title(), all(".fact"), all(".notice-warning")], ["Claude wants to act as you", ["AppClaude", "Fromclaude.ai", "Sends you toThis computer (localhost)", "AsNoa Levi", "Emailnoa@example.com"],
    ["Claude gets your approval on this computer. Allow it only if you started it here just now."]]);
  answers["POST /auth/authorizations/t1"] = { status: 500 };
  await press("Allow");
  assert.deepEqual([refusals(), button("Allow").disabled, button("Not now").disabled], [["Cobranch couldn't record your answer. Try again."], false, false]);
});

test("an answer that comes too late starts another step, with the focus on its title", async (t) => {
  const cases = [
    { name: "a request that ended", status: 404, want: "Cobranch can't ask you about this app" },
    { name: "a session that ended", status: 401, want: "Sign in to Cobranch" },
  ];
  for (const { name, status, want } of cases) await t.test(name, async () => {
    setMe(noa);
    await asked();
    Object.assign(answers, { "GET /auth/providers": { providers, seeded: [] }, "POST /auth/authorizations/t1": { status } });
    await press("Allow");
    assert.deepEqual([title(), document.activeElement.tagName], [want, "H1"]);
  });
});
