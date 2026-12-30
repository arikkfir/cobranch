// Tests of the ask bar (lib/askbar.js): for whom and where it shows, that it always says who reads what is written, whom it
// asks, what becomes of what is sent, of what isn't and of what can't be, and that it holds no page back. What the
// conversation it stands in for does is in conversationhost.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { app, answers, asked as pathsAsked, hold, resizeWindow, settled, statuses, tellWindow } from "./support/shell.js";
import { ScrolledPage } from "./support/scrolledpage.js";

Object.defineProperty(document.body.constructor.prototype, "placeholder", { get() { return this.getAttribute("placeholder"); }, set(words) { this.setAttribute("placeholder", words); } });

const { agentSubject, archivedSubject, branchSubject, issueSubject, privateSubject } = await import("../public/assets/lib/chat.js");
const { h } = await import("../public/assets/lib/dom.js");
const { frame, showMove, showOutside } = await import("../public/assets/lib/layout.js");
const { askBarButton, askBarElement, isWritingInAskBar } = await import("../public/assets/lib/askbar.js");
const { compose, conversationElement, setOpen } = await import("../public/assets/lib/conversationhost.js");
const { readOnly, subjectOf } = await import("../public/assets/lib/organization.js");
const { pageCovered } = await import("../public/assets/lib/popovers.js");
const state = await import("../public/assets/lib/state.js");

const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, repo = { slug: "web" }, path = "/orgs/acme/repos/web";
const builder = { id: "a1", name: "Builder", username: "builder", description: "Writes changes" };
const everything = () => true, without = (...denied) => (permission) => !denied.includes(permission);
state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

// The subjects of the pages, for a viewer who may do what can says.
const subjects = {
  organization: (can) => privateSubject("org:acme", "Acme", false, "/orgs/acme/conversation", can),
  repository: (can) => privateSubject("repo:acme/web", "web", true, path + "/conversation", can),
  agent: (can) => agentSubject(org, builder, can),
  branch: (can) => branchSubject(org, repo, path, {}, "faster", can),
  main: (can) => branchSubject(org, repo, path, {}, "main", can),
  "a branch that isn't live": (can) => branchSubject(org, repo, path, {}, "gone", can),
  "an archived branch": (can) => archivedSubject(org, repo, path, {}, { id: "b1", name: "older", number: 400 }, can),
  issue: (can) => issueSubject(org, 42, "ACME-42", can),
};
for (const chat of ["/orgs/acme/conversation", path + "/conversation", "/orgs/acme/agents/a1/conversation", "/orgs/acme/issues/42/chat", path + "/archived-branches/b1/chat", ...["faster", "slower", "main"].map((name) => path + "/branches/" + name + "/chat")]) {
  answers[chat] = { threads: [], updatesCursor: "c1" };
  answers[chat + "/threads"] = { id: "t1", version: 1, createdAt: "2026-12-29T09:00:00Z", messages: [] };
}
Object.assign(answers, { [path + "/branches/faster"]: { name: "faster", number: 419 }, [path + "/branches/slower"]: { name: "slower", number: 420 }, [path + "/branches/main"]: { name: "main", number: 1 }, "/orgs/acme/members": { members: [] } });

let posted = []; // the messages posted: where, and what
let release = null; // what lets the next post be answered, while one is held
const { fetch } = globalThis;
globalThis.fetch = async (url, init = {}) => {
  if (init.method === "POST") {
    posted.push([new URL(url, location.href).pathname.replace(/^\/v1/, ""), JSON.parse(init.body)]);
    if (release) await release.promise;
  }
  return fetch(url, init);
};

// show draws a page whose conversation is subject, or that has none, for a viewer who may do what can says.
async function show(subject, can = everything) {
  const main = frame({ org, can, crumbs: [{ label: "Page" }], subject });
  main.append(h("h1", {}, "Page"));
  await settled();
  return main;
}
const bar = () => askBarElement();
const text = () => bar().querySelector(".composer-text");
const form = () => bar().querySelector("form");
const mark = () => bar().querySelector(".ask-bar-mark")?.textContent;
const asked = () => bar().querySelector(".composer-asked")?.textContent ?? null;
const notice = () => bar().querySelector(".ask-bar-notice")?.textContent ?? null;
const rows = () => document.body.querySelectorAll(".ask-menu-row");
const composer = () => conversationElement().querySelector(".composer-text"); // the conversation's own
const pressKey = (key, more) => document.activeElement.dispatchEvent({ type: "keydown", key, bubbles: true, defaultPrevented: false, preventDefault() {}, stopPropagation() {}, ...more });
const pressConversationKeys = () => tellWindow({ type: "keydown", key: "j", ctrlKey: true, metaKey: false, preventDefault() {} });
const isWriting = () => document.activeElement === text();
// send writes words and sends them, as Enter does.
async function send(words) {
  text().value = words;
  text().focus();
  form().requestSubmit();
  await settled();
}

beforeEach(async () => {
  resizeWindow(1440);
  for (const path of Object.keys(statuses)) delete statuses[path];
  release = null;
  answers["/orgs/acme/agents"] = { agents: [builder] };
  await show(null);
  setOpen(false);
  posted = [];
});

test("the bar shows where its viewer may start a thread in the page's conversation, and that doesn't show", async (t) => {
  const cases = [
    { name: "an organization's page", of: "organization", want: true },
    { name: "a repository's", of: "repository", want: true },
    { name: "an agent's", of: "agent", want: true },
    { name: "an agent's, for who may not give work", of: "agent", can: without("agents.assign"), want: false },
    { name: "a branch's", of: "branch", want: true },
    { name: "a branch's, for who may not write there", of: "branch", can: without("messages.post"), want: false },
    { name: "a page of a branch that isn't live any more", of: "a branch that isn't live", want: false },
    { name: "an archived branch's", of: "an archived branch", want: true },
    { name: "an issue's", of: "issue", want: true },
    { name: "an issue's, for who may only read it", of: "issue", can: without("messages.post"), want: false },
    { name: "a page without a conversation", want: false },
  ];
  for (const { name, of, can = everything, want } of cases) {
    await t.test(name, async () => {
      await show(of ? subjects[of](can) : null, can);
      assert.deepEqual([!bar().hidden, !askBarButton().hidden], [want, want]);
      setOpen(true);
      await settled();
      assert.equal(bar().hidden, true, "never beside the conversation, which has a composer of its own");
    });
  }
  await t.test("a visitor's", async () => {
    await show(readOnly(subjects.branch(everything), org));
    assert.equal(bar().hidden, true);
  });
  await t.test("a page outside the shell", async () => {
    await show(subjects.organization(everything));
    showOutside({ class: "centered" }, h("h1", {}, "Sign in"));
    assert.equal(bar().hidden, true);
  });
});

test("it says who reads what is written, before a word and beside the words", async (t) => {
  const cases = [
    { of: "organization", want: "Only you", hint: "Ask, or give an agent work", unasking: "Write a note only you read" },
    { of: "repository", want: "web only you", hint: "Ask about this repository, or give an agent work", unasking: "Write a note only you read" },
    { of: "agent", want: "Only you and Builder", hint: "Talk to Builder, or give it work" },
    { of: "branch", want: "#419 everyone who reads it", hint: "Ask about this change: why, what else it touches, what it risks", unasking: "Write to everyone who reads this branch" },
    { of: "main", want: "main everyone who reads it", hint: "Ask about main, or give an agent work", unasking: "Write to everyone who reads this branch" },
    { of: "an archived branch", want: "#400 everyone who reads it", hint: "Ask about this change: why, what else it touches, what it risks", unasking: "Write to everyone who reads this branch" },
    { of: "issue", want: "ACME-42 everyone who reads it", hint: "Ask about this issue, or give an agent work", unasking: "Write to everyone who reads this issue" },
  ];
  for (const { of, want, hint, unasking } of cases) {
    await t.test(of, async () => {
      await show(subjects[of](everything));
      assert.deepEqual([mark(), text().placeholder], [want, hint]);
      assert.equal(text().getAttribute("aria-describedby"), bar().querySelector(".ask-bar-mark").id, "a screen reader hears it with the field");
      text().value = "Why?";
      assert.equal(mark(), want);
      if (!unasking) return;
      await show(null);
      await show(subjects[of](without("agents.assign")), without("agents.assign"));
      assert.deepEqual([mark(), text().placeholder, !!bar().querySelector(".ask-bar-lead-agent")], [want, unasking, false], "it offers no work to give to who may give none");
      text().value = "";
    });
  }
  await t.test("a list's page has words of its own, and its subject's readers", async () => {
    await show(subjectOf({ hint: "Ask about these issues, or give an agent work" }, { org }, subjects.organization(everything)));
    assert.deepEqual([mark(), text().placeholder], ["Only you", "Ask about these issues, or give an agent work"]);
    const hint = ({ sub }) => (sub === "month" ? "Ask about the month" : undefined);
    for (const [sub, want] of [["month", "Ask about the month"], ["", "Ask, or give an agent work"]]) {
      await show(null);
      await show(subjectOf({ hint }, { org, sub }, subjects.organization(everything)));
      assert.equal(text().placeholder, want, "by the part of it that shows: " + sub);
    }
  });
});

test("the bar stays on the subject that it names until the next page's is known", async () => {
  await show(subjects.issue(everything));
  const { promise, resolve } = Promise.withResolvers();
  await show(promise);
  assert.deepEqual([mark(), !!bar().inert, !!askBarButton().inert], ["ACME-42 everyone who reads it", true, true], "and takes no word for it");
  text().focus();
  assert.equal(isWritingInAskBar(), false, "whoever writes there writes to no page");
  resolve(subjects.repository(everything));
  await settled();
  assert.deepEqual([mark(), bar().inert, askBarButton().inert], ["web only you", false, false]);
});

test("a branch says once whether it is still live", async () => {
  const live = path + "/branches/faster", subject = subjects.branch(everything);
  await show(subject);
  setOpen(true);
  await settled();
  const readCount = pathsAsked.length;
  setOpen(false);
  assert.deepEqual([bar().hidden, bar().inert], [false, false], "so the bar is there as the conversation goes");
  await show(subject);
  assert.equal(pathsAsked.slice(readCount).includes(live), false);
  const release = hold(live, 1);
  await show(subjects.branch(everything));
  await show(subjects.issue(everything));
  release();
  await settled();
  assert.equal(mark(), "ACME-42 everyone who reads it", "and late, once its viewer is elsewhere, to nobody");
});

test("whom it asks", async (t) => {
  const threads = path + "/branches/faster/chat/threads", ownThreads = "/orgs/acme/conversation/threads";
  const cases = [
    { name: "with no agent picked, it asks which", of: "branch", pick: 0, rows: ["BuilderWrites changes", "No agent, just post itEveryone who reads this branch sees it"], want: [[threads, { body: "Why?", askedAgentID: "a1" }]] },
    { name: "or none", of: "branch", pick: 1, rows: ["BuilderWrites changes", "No agent, just post itEveryone who reads this branch sees it"], want: [[threads, { body: "Why?" }]] },
    { name: "or none, where only its viewer reads", of: "organization", pick: 1, rows: ["BuilderWrites changes", "No agent, keep it as a noteOnly you read it, and nobody answers"], want: [[ownThreads, { body: "Why?" }]] },
    { name: "in an organization without an agent", of: "organization", agents: [], pick: 0, rows: ["No agent, keep it as a noteOnly you read it, and nobody answers"], want: [[ownThreads, { body: "Why?" }]] },
    { name: "on an agent's page, that agent", of: "agent", rows: [], want: [["/orgs/acme/agents/a1/conversation/threads", { body: "Why?" }]] },
    { name: "without agents.assign, nobody", of: "branch", can: without("agents.assign"), rows: [], want: [[threads, { body: "Why?" }]] },
  ];
  for (const { name, of, can = everything, agents = [builder], pick, rows: wantRows, want } of cases) {
    await t.test(name, async () => {
      answers["/orgs/acme/agents"] = { agents };
      await show(subjects[of](can), can);
      await send("Why?");
      assert.deepEqual(rows().map((row) => row.textContent), wantRows);
      if (wantRows.length) {
        assert.deepEqual([posted, text().value, document.activeElement.getAttribute("aria-label")], [[], "Why?", "Ask which agent?"], "nothing goes before one is picked");
        pressKey("Enter");
        assert.deepEqual([posted, rows().length], [[], wantRows.length], "nor by Enter pressed twice");
        rows()[pick].click();
        await settled();
      }
      assert.deepEqual(posted, want);
    });
  }
  await t.test("Escape goes back to the words", async () => {
    await show(subjects.branch(everything));
    await send("Why?");
    pressKey("Escape");
    assert.deepEqual([rows().length, isWriting(), text().value, posted], [0, true, "Why?", []]);
    text().value = "";
  });
  await t.test("whoever writes on is asked again, once they send all of it", async () => {
    await show(subjects.branch(everything));
    await send("Why?");
    pressKey("A");
    assert.deepEqual([rows().length, isWriting()], [0, true]);
    const release = hold("/orgs/acme/agents", 1);
    form().requestSubmit();
    text().value = "Why? And since when?";
    release();
    await settled();
    await settled();
    assert.deepEqual([rows().length, posted], [0, []], "nor does a slow list of agents open over other words than those sent");
    text().value = "";
  });
  await t.test("agents that couldn't be read", async (t) => {
    t.after(() => { delete statuses["/orgs/acme/agents"]; });
    await show(null);
    await show(subjects.branch(everything));
    statuses["/orgs/acme/agents"] = 500;
    await send("Why?");
    await settled();
    assert.deepEqual([rows().length, notice(), text().value, posted], [0, "The agents couldn’t be read: Refused", "Why?", []]);
    text().value = "";
  });
});

test("what it sent opens in the page's conversation, with the focus, and the bar goes", async () => {
  await show(subjects.agent(everything));
  await send("Why?");
  assert.deepEqual([bar().hidden, conversationElement().hidden, document.activeElement === conversationElement()], [true, false, true]);
  setOpen(false);
  await settled();
  assert.deepEqual([bar().hidden, text().value], [false, ""]);
  const release = hold("/orgs/acme/agents/a1/conversation", 1), island = app.querySelector(".island button");
  await send("Why?");
  island.focus();
  release();
  await settled();
  await settled();
  assert.deepEqual([conversationElement().hidden, document.activeElement === island], [false, true], "unless its viewer put that elsewhere meanwhile");
});

test("a viewer who moved on before it was sent stays where they are", async () => {
  await show(subjects.agent(everything));
  release = Promise.withResolvers();
  await send("Why?");
  await show(subjects.issue(everything));
  release.resolve();
  await settled();
  assert.deepEqual([conversationElement().hidden, mark(), text().value], [true, "ACME-42 everyone who reads it", ""]);
  await show(subjects.agent(everything));
  assert.equal(text().value, "", "and it isn't left to be sent again");
});

test("what couldn't be sent", async (t) => {
  const threads = "/orgs/acme/agents/a1/conversation/threads";
  for (const { name, status, want } of [
    { name: "stays, with why", status: 403, want: "It didn’t send: Refused. Your words are still here." },
    { name: "stays, while Cobranch doesn't answer", status: 0, want: "It didn’t send: Cobranch doesn’t answer. Your words are still here." },
  ]) {
    await t.test(name, async () => {
      await show(subjects.agent(everything));
      statuses[threads] = status;
      await send("Why?");
      const failing = async () => { await send("Why?"); assert.deepEqual([notice(), text().value, isWriting(), conversationElement().hidden], [want, "Why?", true, true]); };
      await failing();
      text().dispatchEvent(new Event("input", { bubbles: true }));
      assert.equal(notice(), null, "it goes as they write on");
      await failing();
      bar().querySelector('.ask-bar-notice [aria-label="Dismiss"]').click();
      assert.deepEqual([notice(), isWriting()], [null, true], "and as they close it");
      await failing();
      await show(null);
      assert.equal(bar().hidden, true, "and with the words, which wait in their conversation");
      await show(subjects.agent(everything));
      assert.deepEqual([notice(), text().value], [null, "Why?"]);
      text().value = "";
    });
  }
  await t.test("gives the focus back, which its button lost as it was busy", async () => {
    await show(subjects.agent(everything));
    statuses[threads] = 403;
    release = Promise.withResolvers();
    await send("Why?");
    document.activeElement.blur();
    release.resolve();
    await settled();
    assert.equal(isWriting(), true);
    text().value = "";
  });
  await t.test("opens the bar that a phone closed meanwhile", async () => {
    resizeWindow(390);
    await show(subjects.agent(everything));
    askBarButton().click();
    statuses[threads] = 403;
    release = Promise.withResolvers();
    await send("Why?");
    bar().querySelector(".ask-bar-close").click();
    release.resolve();
    await settled();
    assert.deepEqual([askBarButton().getAttribute("aria-expanded"), text().value, isWriting()], ["true", "Why?", true]);
    text().value = "";
  });
  await t.test("waits in its conversation, for a viewer who moved on", async () => {
    await show(subjects.agent(everything));
    statuses[threads] = 403;
    release = Promise.withResolvers();
    await send("Why?");
    await show(subjects.issue(everything));
    release.resolve();
    await settled();
    assert.deepEqual([notice(), text().value], ["What you wrote in Builder didn’t send: Refused. Your words wait there.", ""]);
    text().value = "Another";
    text().dispatchEvent(new Event("input", { bubbles: true }));
    assert.equal(notice(), "What you wrote in Builder didn’t send: Refused. Your words wait there.", "to one who writes in another conversation's bar too");
    text().value = "";
    await show(null);
    assert.deepEqual([bar().hidden, !!form(), notice()], [false, false, "What you wrote in Builder didn’t send: Refused. Your words wait there."], "on a page without a bar too");
    await show(subjects.agent(everything));
    assert.deepEqual([notice(), text().value], [null, "Why?"]);
    text().value = "";
  });
  await t.test("waits there for one whose next page is still read, too", async () => {
    await show(subjects.agent(everything));
    statuses[threads] = 403;
    release = Promise.withResolvers();
    await send("Why?");
    showMove();
    release.resolve();
    await settled();
    await show(null);
    assert.equal(notice(), "What you wrote in Builder didn’t send: Refused. Your words wait there.");
    await show(subjects.agent(everything));
    assert.equal(text().value, "Why?");
    text().value = "";
  });
  await t.test("comes back to whoever writes there by then", async () => {
    for (const [name, leave] of [["another page and back", async () => { await show(subjects.issue(everything)); await show(subjects.agent(everything)); }], ["the conversation opened", async () => { setOpen(true); await settled(); }]]) {
      await show(subjects.agent(everything));
      statuses[threads] = 403;
      release = Promise.withResolvers();
      await send("Why?");
      await leave();
      const field = () => (conversationElement().hidden ? text() : composer());
      assert.equal(field().value, "", "words on their way are no draft: " + name);
      field().value = "And since when?";
      release.resolve();
      await settled();
      assert.equal(field().value, "Why?\n\nAnd since when?", name);
      assert.match(app.textContent, /Refused/, name);
      field().value = "";
      setOpen(false);
      await settled();
    }
  });
});

test("words stay as they are while they are sent", async () => {
  await show(subjects.agent(everything));
  release = Promise.withResolvers();
  await send("Why?");
  assert.deepEqual([text().value, text().readOnly], ["Why?", true]);
  release.resolve();
  await settled();
  setOpen(false);
  await settled();
  assert.deepEqual([text().value, !!text().readOnly], ["", false]);
});

test("an answer that comes while the next page is read opens no conversation", async () => {
  await show(subjects.agent(everything));
  release = Promise.withResolvers();
  await send("Why?");
  showMove();
  release.resolve();
  await settled();
  assert.equal(conversationElement().hidden, true);
  await show(subjects.agent(everything));
  assert.deepEqual([conversationElement().hidden, text().value], [true, ""], "nor once that shows");
});

test("whoever writes goes on writing as the bar and the conversation take each other's place", async () => {
  await show(subjects.organization(everything));
  text().value = "Start with the limit";
  text().focus();
  pressConversationKeys();
  await settled();
  assert.deepEqual([bar().hidden, composer().value, document.activeElement === composer()], [true, "Start with the limit", true]);
  pressConversationKeys();
  await settled();
  assert.deepEqual([conversationElement().hidden, text().value, isWriting()], [true, "Start with the limit", true]);
  await show(subjects.branch(everything));
  await send("Why?");
  pressConversationKeys();
  await settled();
  assert.deepEqual([rows().length, composer().value, document.activeElement === composer()], [0, "Why?", true], "so does whoever is asked which agent");
  composer().value = "";
  pressConversationKeys();
  await settled();
  document.activeElement.blur();
  pressConversationKeys();
  await settled();
  assert.equal(document.activeElement === composer(), false, "and nobody else is given the focus");
  pressConversationKeys();
  await settled();
  assert.equal(isWriting(), false);
  await show(subjects.organization(everything));
  text().value = "";
});

test("whoever closes a branch's conversation that was open first goes on in the bar", async (t) => {
  const slower = () => Object.assign(branchSubject(org, repo, path, {}, "slower", everything), { placement: "beside" });
  for (const { name, again } of [{ name: "at once", again: 0 }, { name: "and after its page drew itself again", again: 1 }]) {
    await t.test(name, async () => {
      await show(slower());
      await settled();
      for (let count = 0; count < again; count++) await show(slower());
      composer().value = "Half a thought";
      composer().focus();
      const answer = hold(path + "/branches/slower", 1);
      pressConversationKeys();
      assert.deepEqual([bar().hidden, bar().inert, mark(), text().value, isWriting()], [false, false, "#420 everyone who reads it", "Half a thought", true]);
      answer();
      text().value = "";
      setOpen(true);
    });
  }
  await t.test("where they hear why what they sent didn't go", async () => {
    await show(slower());
    await settled();
    statuses[path + "/branches/slower/chat/threads"] = 403;
    release = Promise.withResolvers();
    composer().value = "Why?";
    composer().closest("form").requestSubmit();
    const answer = hold(path + "/branches/slower", 1);
    pressConversationKeys();
    release.resolve();
    await settled();
    answer();
    assert.deepEqual([notice(), text().value], ["It didn’t send: Refused. Your words are still here.", "Why?"]);
    text().value = "";
    setOpen(true);
  });
});

test("its draft is the conversation's, which has its own by subject", async () => {
  await show(subjects.organization(everything));
  text().value = "Start with the limit";
  await show(subjects.branch(everything));
  assert.equal(text().value, "", "what only its viewer reads is never carried to a branch");
  await show(subjects.organization(everything));
  assert.equal(text().value, "Start with the limit");
  setOpen(true);
  await settled();
  assert.equal(composer().value, "Start with the limit");
  composer().value = "Start with the tests";
  setOpen(false);
  await settled();
  assert.equal(text().value, "Start with the tests");
  text().value = "";
});

test("a page's words go in it, for its viewer to finish, or in the conversation where that shows", async () => {
  await show(subjects.organization(everything));
  compose("Write a report about ", true);
  await settled();
  assert.deepEqual([text().value, document.activeElement === text(), conversationElement().hidden, asked()], ["Write a report about ", true, true, null]);
  compose("Write a report about ", true);
  assert.equal(text().value, "Write a report about ", "once, however often it is pressed");
  text().value = "Start with the limit";
  compose("Write a report about ", true);
  assert.equal(text().value, "Start with the limit\n\nWrite a report about ", "after what they wrote");
  text().value = "";
  await show(subjects.branch(without("messages.post")), without("messages.post"));
  compose("Write a report about ", true);
  await settled();
  assert.deepEqual([bar().hidden, conversationElement().hidden], [true, false], "a page without the bar opens its conversation, as before");
});

test("on a phone its button opens it, and Close, Escape and a move close it", async () => {
  resizeWindow(390);
  await show(subjects.organization(everything));
  const isOpen = () => [askBarButton().getAttribute("aria-expanded") === "true", bar().classList.contains("app-ask-bar-open")];
  assert.deepEqual(isOpen(), [false, false]);
  for (const [name, close] of [["Close", () => bar().querySelector(".ask-bar-close").click()], ["Escape", () => text().dispatchEvent({ type: "keydown", key: "Escape", bubbles: true })]]) {
    askBarButton().click();
    assert.deepEqual([...isOpen(), document.activeElement === text()], [true, true, true], name);
    close();
    assert.deepEqual([...isOpen(), document.activeElement === askBarButton()], [false, false, true], name);
  }
  const presses = [text(), askBarButton()].map((el, i) => {
    if (!i) askBarButton().click();
    const event = { type: "keydown", key: "Escape", bubbles: true };
    el.dispatchEvent(event);
    return Boolean(event.defaultPrevented);
  });
  assert.deepEqual(presses, [true, false], "the Escape that closes it is its own, and the next one is the page's");
  askBarButton().click();
  text().value = "Start with the limit";
  showMove();
  assert.deepEqual(isOpen(), [false, false]);
  await show(subjects.organization(everything));
  assert.equal(text().value, "Start with the limit", "its words stay");
  text().value = "";
});

test("it holds no page back: it is no part of the page, nor does its menu cover it", async () => {
  const main = await show(subjects.organization(everything));
  await send("Why?");
  assert.deepEqual([rows().length, main.contains(bar()), app.contains(bar()), pageCovered()], [2, false, true, false]);
  pressKey("Escape");
  await show(subjects.organization(everything));
  assert.deepEqual([text().value, isWriting()], ["Why?", true], "a page drawn again leaves it");
  await show(subjectOf({ hint: "Ask about these issues" }, { org }, subjects.organization(everything)));
  assert.deepEqual([text().value, isWriting(), text().placeholder], ["Why?", true, "Ask, or give an agent work"], "and so does one of the same conversation that says something else");
  await send("Why?");
  await show(subjects.issue(everything));
  assert.equal(rows().length, 0, "but its menu goes with it");
  await show(subjects.organization(everything));
  text().value = "";
});

test("a reader at the page's end stays there as the bar takes its room, and one elsewhere where they are", async (t) => {
  for (const { name, height = 2000, from, want } of [{ name: "at its end", from: 1400, want: 1480 }, { name: "elsewhere", from: 700, want: 700 }, { name: "on a page that fits the window", height: 600, from: 0, want: 0 }]) {
    await t.test(name, async () => {
      await show(subjects.organization(everything));
      setOpen(true);
      await settled();
      const page = new ScrolledPage({ windowHeight: 600 });
      Object.defineProperty(page, "scrollHeight", { get: () => height + (bar().hidden ? 0 : 80) });
      page.scrollTop = from;
      setOpen(false);
      assert.equal(page.scrollTop, want);
    });
  }
});
