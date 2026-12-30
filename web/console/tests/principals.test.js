import { test } from "node:test";
import assert from "node:assert/strict";

import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { author, authorFace, authorParts, mentionsIn, principal, principalFace, principalParts } from "../public/assets/lib/principal.js";
import { cardPlace, cardWords, mentioned, principalPath, shownPrincipal } from "../public/assets/lib/principaldata.js";
import { setAgents } from "../public/assets/lib/state.js";
import { agentAvatar, machineAvatar, personAvatar } from "../public/assets/lib/ui/people.js";

const acme = { id: "o1", slug: "acme", name: "Acme" };
const builder = { id: "a1", name: "Builder", username: "builder", description: "Implements issues" };
const heard = new Map(); // what the page hears of the window, by the event's type
Object.assign(globalThis, { window: globalThis, innerHeight: 900, addEventListener: (type, listener) => heard.set(type, listener) });
document.documentElement.clientWidth = 1440;

test("shownPrincipal reads every shape the API names a principal in", () => {
  const builder = { id: "a1", name: "Builder", username: "builder", description: "Implements issues", repositorySlug: null };
  const cases = [
    { name: "a person as a Principal", p: { id: "u1", displayName: "Noa Levi", username: "noa" },
      want: { id: "u1", name: "Noa Levi", username: "noa", kind: "person", description: null, repositorySlug: null } },
    { name: "an agent the organization lists", p: { id: "a1", displayName: "Builder" }, agent: builder,
      want: { id: "a1", name: "Builder", username: "builder", kind: "agent", description: "Implements issues", repositorySlug: null } },
    { name: "an Agent itself", p: builder, agent: builder,
      want: { id: "a1", name: "Builder", username: "builder", kind: "agent", description: "Implements issues", repositorySlug: null } },
    { name: "a repository's agent", p: { id: "a2", displayName: "Docs" }, agent: { id: "a2", name: "Docs", username: "docs", repositorySlug: "website" },
      want: { id: "a2", name: "Docs", username: "docs", kind: "agent", description: null, repositorySlug: "website" } },
    { name: "a Member", p: { userID: "u2", displayName: "Max Member", username: "max" },
      want: { id: "u2", name: "Max Member", username: "max", kind: "person", description: null, repositorySlug: null } },
    { name: "a Member who hasn't signed in", p: { userID: "u4", displayName: "Nia Newcomer" },
      want: { id: "u4", name: "Nia Newcomer", username: null, kind: "person", description: null, repositorySlug: null } },
    { name: "a grant's principal", p: { principalID: "k1", displayName: "Deploy key", kind: "api_key" },
      want: { id: "k1", name: "Deploy key", username: null, kind: "machine", description: null, repositorySlug: null } },
    { name: "an Actor of kind user", p: { id: "u3", displayName: "Olivia", username: "olivia", kind: "user" },
      want: { id: "u3", name: "Olivia", username: "olivia", kind: "person", description: null, repositorySlug: null } },
    { name: "an Actor of kind agent", p: { id: "a3", displayName: "Reviewer", kind: "agent" },
      want: { id: "a3", name: "Reviewer", username: null, kind: "agent", description: null, repositorySlug: null } },
    { name: "a job", p: { id: "j1", displayName: "ci", kind: "job" },
      want: { id: "j1", name: "ci", username: null, kind: "machine", description: null, repositorySlug: null } },
    { name: "a job as a Principal, which has no username", p: { id: "j1", displayName: "ci" },
      want: { id: "j1", name: "ci", username: null, kind: "machine", description: null, repositorySlug: null } },
  ];
  for (const c of cases) assert.deepEqual(shownPrincipal(c.p, c.agent), c.want, c.name);
});

test("cardWords says whose an agent is, and what it does", () => {
  const cases = [
    { name: "a person", shown: { kind: "person" }, org: "Kfirs", want: null },
    { name: "an organization's agent", shown: { kind: "agent" }, org: "Kfirs", want: "An agent of Kfirs." },
    { name: "a repository's agent", shown: { kind: "agent", repositorySlug: "website" }, org: "Kfirs", want: "An agent of repository website." },
    { name: "an agent that says what it does", shown: { kind: "agent", description: "Implements issues" }, org: "Kfirs", want: "An agent of Kfirs. Implements issues" },
    { name: "an agent of an organization not known", shown: { kind: "agent", description: "Implements issues" }, org: null, want: "Implements issues" },
    { name: "one that says nothing either", shown: { kind: "agent" }, org: null, want: null },
  ];
  for (const c of cases) assert.equal(cardWords(c.shown, c.org), c.want, c.name);
});

test("cardPlace opens a card under its principal, over it when only that fits, inside the window", () => {
  const view = { width: 1440, height: 900 }, card = { width: 280, height: 120 };
  const cases = [
    { name: "under", anchor: { top: 100, bottom: 120, left: 300 }, want: { top: 128, left: 300 } },
    { name: "over, near the window's bottom", anchor: { top: 820, bottom: 840, left: 300 }, want: { top: 692, left: 300 } },
    { name: "under when neither fits", anchor: { top: 60, bottom: 80, left: 300 }, view: { width: 1440, height: 200 }, want: { top: 88, left: 300 } },
    { name: "kept off the right edge", anchor: { top: 100, bottom: 120, left: 1300 }, want: { top: 128, left: 1152 } },
    { name: "kept off the left edge", anchor: { top: 100, bottom: 120, left: 2 }, want: { top: 128, left: 8 } },
  ];
  for (const c of cases) assert.deepEqual(cardPlace(c.anchor, card, c.view || view), c.want, c.name);
});

test("principalPath leads to a principal's page: an agent's in its organization, else its username's address", () => {
  const kfirs = { slug: "kfirs", name: "Kfirs" };
  const cases = [
    { name: "a person", shown: { id: "u1", kind: "person", username: "dana" }, org: null, want: "@dana" },
    { name: "a person, with an organization shown", shown: { id: "u1", kind: "person", username: "dana" }, org: kfirs, want: "@dana" },
    { name: "an agent of the organization shown", shown: { id: "a1", kind: "agent", username: "builder" }, org: kfirs, want: "kfirs/agents/a1" },
    { name: "an agent of an organization not known", shown: { id: "a2", kind: "agent", username: "lint" }, org: null, want: "@lint" },
    { name: "a person with no username", shown: { id: "u2", kind: "person", username: null }, org: null, want: null },
    { name: "a machine", shown: { id: "k1", kind: "machine", username: null }, org: kfirs, want: null },
  ];
  for (const c of cases) assert.equal(principalPath(c.shown, c.org), c.want, c.name);
});

test("mentioned reads who a mention names from the attributes the API writes", () => {
  const cases = [
    { name: "a person", data: { username: "dana", kind: "user", id: "u1" }, text: "Dana Levi",
      want: { id: "u1", username: "dana", kind: "user", displayName: "Dana Levi" } },
    { name: "an agent", data: { username: "builder", kind: "agent", id: "a1" }, text: "Builder",
      want: { id: "a1", username: "builder", kind: "agent", displayName: "Builder" } },
    { name: "attributes missing", data: {}, text: "Someone", want: { id: null, username: null, kind: "user", displayName: "Someone" } },
  ];
  for (const c of cases) {
    assert.deepEqual(mentioned(c.data, c.text), c.want, c.name);
    assert.equal(shownPrincipal(mentioned(c.data, c.text)).kind, c.data.kind === "agent" ? "agent" : "person", c.name + ": its kind as shown");
  }
});

test("a commit's author is who an account holds, and unclaimed until one does", () => {
  setAgents({ id: "o1", slug: "acme", name: "Acme" }, [{ id: "a1", name: "Builder" }], true);
  const cases = [
    { name: "a user", principal: { id: "u1", displayName: "Noa Levi", username: "noa" }, avatar: "avatar-person", href: "/@noa" },
    { name: "an agent, with no username", principal: { id: "a1", displayName: "Builder" }, avatar: "avatar-agent", href: "/acme/agents/a1" },
    { name: "a login-less user", principal: { id: "u2", displayName: "Noa Levi" }, avatar: "avatar-unclaimed", href: null },
    { name: "nobody", avatar: "avatar-unclaimed", href: null },
  ];
  for (const c of cases) {
    const person = { name: "Noa Levi", email: "noa@example.com", principal: c.principal };
    const parts = authorParts(person);
    for (const drawn of [author(person), authorFace(person), parts.avatar]) assert.ok(drawn.outerHTML.includes(c.avatar), c.name);
    for (const drawn of [author(person), parts.name]) assert.equal(drawn.getAttribute("href"), c.href, c.name);
  }
});

test("a principal is drawn by what it is, and reached by its page or by the focus", () => {
  setAgents(acme, [builder], true);
  const noa = { id: "u1", displayName: "Noa Levi", username: "noa" };
  const page = (href) => ` href="${href}" data-nav=""`, held = ' tabindex="0"', aside = ' tabindex="-1" aria-hidden="true"';
  const cases = [
    { name: "a person", p: noa, avatar: (opts) => personAvatar("Noa Levi", opts), reach: page("/@noa"), shown: "Noa Levi" },
    { name: "a person of the API's kind user", p: { ...noa, kind: "user" }, avatar: (opts) => personAvatar("Noa Levi", opts), reach: page("/@noa"), shown: "Noa Levi" },
    { name: "a person with no page", p: { id: "u4", displayName: "Nia Newcomer", kind: "user" }, avatar: (opts) => personAvatar("Nia Newcomer", opts), reach: held, shown: "Nia Newcomer" },
    { name: "a person nested in a link", p: noa, opts: { nested: true }, avatar: (opts) => personAvatar("Noa Levi", opts), reach: "", shown: "Noa Levi" },
    { name: "an agent the organization lists", p: { id: "a1", displayName: "Builder" }, avatar: (opts) => agentAvatar("Builder", opts), reach: page("/acme/agents/a1"), shown: "Builder" },
    { name: "an agent the caller names one", p: { id: "a2", displayName: "Reviewer", username: "reviewer" }, opts: { agent: true, org: { slug: "beta", name: "Beta" } }, avatar: (opts) => agentAvatar("Reviewer", opts), reach: page("/beta/agents/a2"), shown: "Reviewer" },
    { name: "a job", p: { id: "j1", displayName: "ci/test", kind: "job" }, avatar: (opts) => machineAvatar("ci/test", { kind: "job", ...opts }), shown: "ci/test" },
    { name: "a machine without a kind, which is a job", p: { id: "j1", displayName: "ci/test" }, avatar: (opts) => machineAvatar("ci/test", { kind: "job", ...opts }), shown: "ci/test" },
    { name: "an API key", p: { id: "k1", displayName: "Deploy key", kind: "api_key" }, avatar: (opts) => machineAvatar("Deploy key", { kind: "api_key", ...opts }), shown: "Deploy key" },
    { name: "an app", p: { id: "p1", displayName: "Claude Code", kind: "app" }, avatar: (opts) => machineAvatar("Claude Code", { kind: "app", ...opts }), shown: "Claude Code" },
  ];
  for (const { name, p, opts, avatar, reach, shown } of cases) {
    const tag = reach?.includes("href") ? "a" : "span", words = `<span class="principal-name">${shown}</span>`;
    const parts = principalParts(p, { ...opts, size: 32 }, "row-name"), face = principalFace(p, { ...opts, size: 24 });
    if (reach === undefined) {
      assert.equal(principal(p, opts).outerHTML, `<span class="principal" title="${shown}">${avatar().outerHTML}${words}</span>`, name);
      assert.equal(parts.avatar.outerHTML, avatar({ size: 32 }).outerHTML, name + ": its avatar");
      assert.equal(parts.name.outerHTML, `<span class="row-name">${shown}</span>`, name + ": its name");
      assert.equal(face.outerHTML, avatar({ size: 24, alone: true }).outerHTML, name + ": its face alone says who it is");
      continue;
    }
    assert.equal(principal(p, opts).outerHTML, `<${tag} class="principal"${reach}>${avatar().outerHTML}${words}</${tag}>`, name);
    assert.equal(parts.avatar.outerHTML, tag === "a" ? `<a class="principal-face"${reach}${aside}>${avatar({ size: 32 }).outerHTML}</a>` : avatar({ size: 32 }).outerHTML, name + ": its avatar");
    assert.equal(parts.name.outerHTML, `<${tag} class="principal row-name"${reach}>${words}</${tag}>`, name + ": its name");
    assert.equal(face.outerHTML, `<${tag} class="principal-face"${reach}${tag === "a" ? "" : ' role="img"'} aria-label="${shown}">${avatar({ size: 24 }).outerHTML}</${tag}>`, name + ": its face alone says who it is");
  }
});

test("a person and an agent open their card, under the pointer or with the focus, and a machine opens none", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  setAgents(acme, [builder], true);
  const cards = () => document.body.querySelectorAll(".principal-card");
  const cases = [
    { name: "a person", p: { id: "u1", displayName: "Noa Levi", username: "noa" }, says: ["Noa Levi", "@noa", "Person"], face: personAvatar("Noa Levi", { size: 40 }) },
    { name: "an agent", p: { id: "a1", displayName: "Builder" }, says: ["Builder", "@builder", "Agent", "An agent of Acme. Implements issues"], face: agentAvatar("Builder", { size: 40 }) },
    { name: "one nested in a link", p: { id: "a1", displayName: "Builder" }, opts: { nested: true }, says: ["Builder", "@builder", "Agent", "An agent of Acme. Implements issues"], face: agentAvatar("Builder", { size: 40 }) },
    { name: "a job", p: { id: "j1", displayName: "ci/test", kind: "job" } },
    { name: "an API key", p: { id: "k1", displayName: "Deploy key", kind: "api_key" } },
  ];
  for (const { name, p, opts, says, face } of cases) {
    const parts = principalParts(p, opts);
    for (const [drawn, el] of Object.entries({ principal: principal(p, opts), "its avatar": parts.avatar, "its name": parts.name, "its face": principalFace(p, opts) })) {
      for (const [type, left, delay] of [["mouseenter", "mouseleave", 300], ["focus", "blur", 0]]) {
        document.body.append(el);
        el.dispatchEvent({ type });
        t.mock.timers.tick(delay);
        const what = name + ": " + drawn + " on " + type;
        assert.equal(cards().length, says ? 1 : 0, what);
        if (says) {
          const [card] = cards();
          assert.equal(card.textContent, says.join(""), what);
          assert.equal(card.querySelector(".avatar").outerHTML, face.outerHTML, what);
          assert.equal(el.getAttribute("aria-describedby"), card.id, what);
        }
        el.dispatchEvent({ type: left });
        t.mock.timers.tick(150);
        assert.equal(cards().length, 0, what + ", then left");
        assert.equal(el.getAttribute("aria-describedby"), null, what + ", then left");
        el.remove();
      }
    }
  }
});

test("a mention in a document's frame becomes a Principal, which opens its card on the page", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  setAgents(acme, [builder], true);
  const cases = [
    { name: "a person", data: `data-username="noa" data-kind="user" data-id="u1"`, text: "Noa Levi", href: "/@noa", names: "mention principal", face: personAvatar("Noa Levi") },
    { name: "an agent of the organization shown", data: `data-username="builder" data-kind="agent" data-id="a1"`, text: "Builder", href: "/acme/agents/a1", names: "mention mention-agent principal", face: agentAvatar("Builder") },
  ];
  for (const { name, data, text, href, names, face } of cases) {
    const a = h("a", { class: "mention", href: "https://elsewhere.test/", ...Object.fromEntries([...data.matchAll(/(\S+)="(\w+)"/g)].map(([, attribute, value]) => [attribute, value])) }, text);
    const rendered = h("div", {}, a), frame = Object.assign(h("iframe"), { contentDocument: { querySelectorAll: () => [a] } });
    document.body.append(rendered, frame);
    mentionsIn(frame);
    assert.equal(a.outerHTML, `<a class="${names}" href="${href}" ${data}>${face.outerHTML}<span class="principal-name">${text}</span></a>`, name);
    a.dispatchEvent({ type: "focus" });
    t.mock.timers.tick(0);
    assert.equal(document.body.querySelector(".principal-card-name").textContent, text, name + ": its card");
    a.dispatchEvent({ type: "blur" });
    t.mock.timers.tick(150);
    rendered.remove(); frame.remove();
  }
});

test("Escape closes the card alone, and the page hears the next one", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const el = principal({ id: "u1", displayName: "Noa Levi", username: "noa" });
  document.body.append(el);
  el.dispatchEvent({ type: "focus" });
  t.mock.timers.tick(0);
  const pressed = [1, 2].map(() => {
    let isTaken = false;
    heard.get("keydown")({ key: "Escape", preventDefault: () => { isTaken = true; } });
    return [document.body.querySelectorAll(".principal-card").length, isTaken];
  });
  assert.deepEqual(pressed, [[0, true], [0, false]]);
  el.remove();
});
