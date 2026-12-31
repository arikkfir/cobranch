// Tests of an issue's activity (lib/issueactivity.js, lib/activity.js): what it shows and in what order, how what comes while
// its viewer reads waits, its filter, which the address holds, writing in it, and what it says where it can't be read or
// written in. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { builder as agent, noa, omer, said, threadOf } from "./support/threads.js";

const { body } = document;
// The agent has an ID as the API's are, since an address is asked for no other.
const builder = { ...agent, id: "01a2c93a-9b33-7efd-b206-bffc289da36a" }, dan = { id: "p3", displayName: "Dan Cohen", username: "dan" };
globalThis.location = new URL("http://console.test/acme/issues/ACME-2");
globalThis.history = { state: null, replaceState(state, title, address) { location.href = new URL(address, location.href).href; } };
Object.assign(body.constructor.prototype, { setSelectionRange() {}, requestSubmit() { this.dispatchEvent({ type: "submit", preventDefault() {} }); } });

// timeline is what the API holds of the activity: its entries, newest first, a page of pageSize of which it answers, how many
// of each type and by whom, and the status it refuses a read with. asked are the queries of the reads, and sent the messages.
const place = "/v1/orgs/acme/issues/2";
let timeline, asked, sent, update;
globalThis.fetch = async (url, { method = "GET", body: written, signal } = {}) => {
  const { pathname, searchParams } = new URL(url, location.href);
  const answer = (json, status = 200, next = null) => ({ status, ok: status < 400, headers: { get: (name) => (name === "Link" && next ? `<${next}>; rel="next"` : null) }, json: async () => json });
  if (method === "POST") {
    const posted = JSON.parse(written), message = said("m9", noa, { ...posted, createdAt: minute(9) });
    sent.push([pathname, posted]);
    return answer(pathname === place + "/chat/threads" ? threadOf([message], { id: "t9" }) : message, 201);
  }
  if (pathname === place + "/timeline/updates") return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
    update = (...entries) => resolve(answer({ entries, updatesCursor: "2" }));
  });
  if (pathname !== place + "/timeline") return answer({ agents: [{ ...builder, name: "Builder" }], members: [noa, omer, dan].map(({ id: userID, displayName, username }) => ({ userID, displayName, username })) });
  asked.push(searchParams.toString());
  if (timeline.refusal) return answer({ detail: "Broken" }, timeline.refusal);
  const types = searchParams.getAll("types"), kept = timeline.entries.filter(({ type }) => !types.length || types.includes(type)), start = Number(searchParams.get("cursor") ?? 0), end = start + timeline.pageSize;
  return answer({ entries: kept.slice(start, end), updatesCursor: "1", counts: { types: ["message", "action", "change"].map((type) => ({ type, entryCount: timeline.entries.filter((e) => e.type === type).length })),
    authors: [{ author: noa, entryCount: 1 }, { author: builder, entryCount: 2 }], keptCount: kept.length } }, 200, kept.length > end ? place + "/timeline?" + new URLSearchParams([...types.map((type) => ["types", type]), ["cursor", end]]) : null);
};
const { filterIn, filterParams } = await import("../public/assets/lib/activityfilter.js");
const { issueActivity } = await import("../public/assets/lib/issueactivity.js");
const { setAgents, setMe, unfollow } = await import("../public/assets/lib/state.js");

const settled = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve)); };
// minute is the time n minutes after the issue was opened.
const minute = (n) => new Date(Date.parse("2026-12-18T10:00:00Z") + n * 60000).toISOString();
// The entries of an activity: a thread whose last message came at minute n, and something that omer did then.
const talk = (id, n, ...messages) => ({ id: "e-" + id, type: "message", at: minute(n), thread: threadOf(messages, { id }) });
const did = (n, actor = omer) => ({ id: "a" + n, type: "action", at: minute(n), actor, event: { kind: "issue.changed", changes: [{ field: "title", from: "Old", to: "Name " + n }] } });
const web = { id: "r1", slug: "web", visibility: "private" };
const member = ["org.read", "issues.read", "issues.write", "messages.post", "agents.assign"];

beforeEach(() => {
  unfollow();
  Object.assign(location, { href: "http://console.test/acme/issues/ACME-2" });
  timeline = { entries: [], pageSize: 20, refusal: null };
  [asked, sent] = [[], []];
  setMe(noa);
  setAgents({ id: "o1", slug: "acme", name: "Acme" }, [{ ...builder, name: "Builder" }], true);
});

// opened is the activity of the issue for a viewer who holds permissions, once it was read, and the counts that it told.
async function opened(entries, { permissions = member, branches = [], ...rest } = {}) {
  timeline.entries = entries;
  const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: permissions }, counts = [];
  const page = { org, issue: { number: 2, identifier: "ACME-2", repository: web }, can: (p) => permissions.includes(p), choices: { repositories: [web] } };
  const activity = issueActivity(page, branches, "activity", { onCount: (count) => counts.push(count), ...rest });
  body.replaceChildren(activity.el);
  await activity.ready;
  await settled();
  return { activity, page, counts, el: activity.el };
}
const wordsOf = (el) => el?.textContent.replace(/\s+/g, " ").trim();
const buttonNamed = (el, name) => el.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") ?? wordsOf(button)) === name);
// entriesOf are the entries that el shows, each by its messages' words or its line's.
const entriesOf = (el) => el.querySelectorAll(".activity-entry").map((entry) => entry.querySelectorAll(".message-body").map(wordsOf).join(" / ") || wordsOf(entry.querySelector(".activity-line-words") ?? entry));
const chipsOf = (el) => el.querySelectorAll(".activity-chip").map(wordsOf);
const countIn = (el) => wordsOf(el.querySelector(".activity-heading-count"));
// readOn has el's viewer read further down than its top, or be back there.
const readOn = (el, isDown = true) => { el.querySelector(".activity-entries").top = isDown ? -300 : 0; };
const come = async (...entries) => { update(...entries); await settled(); };

test("what was said and what happened, newest first, under the composer, with how many there are", async () => {
  const { el, counts } = await opened([talk("t1", 9, said("m1", noa, { body: "Ship it." }), said("m2", omer, { body: "Done." })), did(5), talk("t2", 1, said("m3", omer, { body: "First." }))]);
  assert.deepEqual(entriesOf(el), ["Ship it. / Done.", "Omer Katz renamed it to “Name 5”", "First."]);
  assert.deepEqual([countIn(el), counts], ["3", [3]]);
  assert.deepEqual(asked, ["counts=true"]);
  assert.equal(el.querySelector("textarea").getAttribute("placeholder"), "Write a message, or @mention someone");
  assert.equal(el.querySelectorAll("button").some((button) => wordsOf(button) === "Resolve"), false, "nothing said on an issue is resolved");
});

test("actions in a row fold into one line, which opens and folds again", async () => {
  const { el } = await opened([did(9), did(8), did(7, builder), did(6), talk("t1", 5, said("m1", noa)), did(4), did(3), did(2)]);
  const folded = ["Omer Katz renamed it to “Name 9”", "3 more actions by Omer Katz and Builder", "Words.", ...[4, 3, 2].map((n) => `Omer Katz renamed it to “Name ${n}”`)];
  assert.deepEqual(entriesOf(el), folded, "three show whole");
  el.querySelector(".activity-fold").click();
  assert.deepEqual([entriesOf(el).length, el.querySelector(".activity-fold").getAttribute("aria-expanded")], [9, "true"]);
  assert.equal(document.activeElement, el.querySelector(".activity-fold"));
  el.querySelector(".activity-fold").click();
  assert.deepEqual(entriesOf(el), folded);
});

test("a button reads the entries before those that show", async () => {
  timeline.pageSize = 2;
  const { el } = await opened([did(9), talk("t1", 5, said("m1", noa, { body: "Later." })), talk("t2", 1, said("m2", noa, { body: "First." }))]);
  const older = buttonNamed(el, "Older activity");
  assert.deepEqual([entriesOf(el).length, older.hidden], [2, false]);
  older.click();
  await settled();
  assert.deepEqual([entriesOf(el).at(-1), older.hidden], ["First.", true]);
});

test("what comes", async (t) => {
  const first = talk("t1", 1, said("m1", noa, { body: "Ship it." })), fromOmer = said("m2", omer, { body: "Done.", createdAt: minute(5) }), fromBuilder = said("m3", builder, { body: "Tested.", createdAt: minute(6) });
  const replied = talk("t1", 5, ...first.thread.messages, fromOmer), line = "Omer Katz renamed it to “Name 7”";
  const cases = [
    { name: "shows at the top for whoever is there, and a reply raises its thread", isDown: false, comes: [replied], shows: ["Ship it. / Done.", "Omer Katz renamed it to “Name 3”"], isNew: ["Done."] },
    { name: "waits while its viewer reads further down", comes: [replied], pill: "1 new, from Omer", then: ["Ship it. / Done.", "Omer Katz renamed it to “Name 3”"], isNew: ["Done."] },
    { name: "is counted by its messages, and told by who wrote them", comes: [did(7), talk("t1", 6, ...first.thread.messages, fromOmer, fromBuilder)], pill: "3 new, from Omer and Builder", then: [line, "Ship it. / Done. / Tested.", "Omer Katz renamed it to “Name 3”"], isNew: ["Done.", "Tested."] },
    { name: "never waits when its viewer wrote it elsewhere", comes: [talk("t1", 5, ...first.thread.messages, said("m2", noa, { body: "And mine.", createdAt: minute(5) }))], shows: ["Ship it. / And mine.", "Omer Katz renamed it to “Name 3”"], isNew: [] },
    { name: "nor when it only edits a message", comes: [talk("t1", 1, said("m1", noa, { body: "Ship it now.", version: 2, editedAt: minute(5) }))], shows: ["Omer Katz renamed it to “Name 3”", "Ship it now."], isNew: [] },
  ];
  for (const { name, isDown = true, comes, pill = null, shows, then = shows, isNew } of cases) {
    await t.test(name, async () => {
      const { el } = await opened([did(3), first]), before = entriesOf(el);
      readOn(el, isDown);
      await come(...comes);
      const news = el.querySelector(".activity-pill");
      assert.deepEqual([wordsOf(news) ?? null, entriesOf(el)], [pill, shows ?? before]);
      news?.click();
      assert.deepEqual([entriesOf(el), el.querySelector(".activity-pill")], [then, null]);
      assert.deepEqual(el.querySelectorAll(".message").filter((m) => m.querySelector(".message-new")).map((m) => wordsOf(m.querySelector(".message-body"))), isNew);
    });
  }
});

test("what waits shows once its viewer is back at the top", async () => {
  const { el } = await opened([did(3)]);
  readOn(el);
  await come(did(7));
  assert.equal(entriesOf(el).length, 1);
  readOn(el, false);
  document.dispatchEvent({ type: "scroll" });
  assert.deepEqual([entriesOf(el).length, el.querySelector(".activity-pill")], [2, null]);
});

test("the filter is in the address, and asks the API for what it keeps", async () => {
  location.search = "?types=message,nonsense&view=mine";
  const { el } = await opened([talk("t1", 9, said("m1", noa)), did(5)]);
  assert.deepEqual([asked, chipsOf(el), countIn(el), entriesOf(el)], [["types=message&counts=true"], ["Messages"], "1 of 2", ["Words."]]);
  assert.equal(wordsOf(el.querySelector(".activity-heading > button")), "Filter · 1");
  el.querySelector(".activity-chip > button").click();
  await settled();
  assert.deepEqual([location.search, asked.at(-1), chipsOf(el), countIn(el), entriesOf(el).length], ["?view=mine", "counts=true", [], "2", 2]);
});

test("the filter in the address of an epic's page is that of the issue in its side panel, while that shows one", async () => {
  location.search = "?issue=ACME-5&types=message";
  const { page, el } = await opened([talk("t1", 9, said("m1", noa)), did(5)]);
  assert.deepEqual([asked, chipsOf(el)], [["counts=true"], []]);
  const panel = issueActivity(page, [], "panelActivity");
  await panel.ready;
  assert.deepEqual([asked.at(-1), chipsOf(panel.el)], ["types=message&counts=true", ["Messages"]]);
});

test("the menu of the filter", async () => {
  const { el } = await opened([talk("t1", 9, said("m1", noa)), did(5)]);
  el.querySelector(".activity-heading > button").click();
  const rows = () => body.querySelectorAll(".filter-row").map((row) => [row.getAttribute("aria-label"), row.getAttribute("aria-checked") === "true", row.getAttribute("aria-disabled") === "true"]);
  const press = async (name) => { body.querySelectorAll(".filter-row").find((row) => row.getAttribute("aria-label") === name).click(); await settled(); };
  assert.deepEqual(rows(), [["Messages", true, false], ["Actions", true, false], ["Changes", true, false], ["Anyone", true, true], ["Noa Levi", false, false], ["Builder", false, false]]);
  await press("Changes");
  assert.deepEqual([asked.at(-1), chipsOf(el)], ["types=message&types=action&counts=true", ["Messages", "Actions"]]);
  await press("Builder");
  assert.deepEqual([location.search, asked.at(-1)], ["?types=message%2Caction&authors=" + builder.id, "types=message&types=action&authors=" + builder.id + "&counts=true"]);
  assert.deepEqual(rows().slice(0, 4), [["Messages", true, true], ["Actions", false, true], ["Changes", false, true], ["Anyone", false, false]], "nobody writes an action");
  assert.equal(wordsOf(body.querySelector(".filter-menu-note")), "Actions and changes hide, because nobody writes them.");
  body.querySelector(".filter-menu-clear").click();
  await settled();
  assert.deepEqual([location.search, chipsOf(el)], ["", []]);
});

test("a filter that keeps nothing says of what there is none", async (t) => {
  for (const [search, want] of [["?types=change", "ACME-2 has no changes."], ["?types=change,action", "ACME-2 has no changes and no actions."], ["?authors=" + builder.id, "Builder wrote no message on ACME-2."]]) {
    await t.test(search, async () => {
      location.search = search;
      const { el } = await opened([]);
      assert.equal(wordsOf(el.querySelector(".activity-empty")), "Nothing here passes this filter" + want);
    });
  }
});

test("the filter that an address holds", () => {
  const one = "01a2c93a-9070-751c-ba8a-57e0f11c8238", other = "01a2c93a-9b33-7efd-b206-bffc289da36a";
  for (const [search, filter] of [["", { types: null, authors: [], open: false }], ["?types=action,change", { types: ["action", "change"], authors: [], open: false }], [`?authors=${one},${other}`, { types: null, authors: [one, other], open: false }],
    ["?types=review_comment&open=true", { types: ["review_comment"], authors: [], open: true }]]) {
    assert.deepEqual(filterIn(search), filter);
    assert.deepEqual(filterIn("?" + new URLSearchParams(filterParams(filter))), filter);
  }
  for (const [search, filter] of [["?types=constructor,__proto__", { types: null, authors: [], open: false }], [`?authors=nope,${one},${one}`, { types: null, authors: [one], open: false }], ["?open=1", { types: null, authors: [], open: false }]]) assert.deepEqual(filterIn(search), filter, "what the API would refuse goes");
});

test("a message posted shows at the top at once, with what waited", async () => {
  const { el } = await opened([did(3)]);
  readOn(el);
  await come(did(7));
  const text = el.querySelector("textarea");
  text.value = "Ready.";
  text.closest("form").requestSubmit();
  await settled();
  assert.deepEqual(sent, [[place + "/chat/threads", { body: "Ready." }]]);
  assert.deepEqual([entriesOf(el)[0], entriesOf(el).length, text.value], ["Ready.", 3, ""]);
  assert.equal(asked.at(-1), "limit=1&counts=true", "how many there are is asked again");
});

test("a message posted that the filter would hide shows, and the filter goes", async () => {
  location.search = "?types=action";
  const { el } = await opened([did(3), talk("t1", 1, said("m1", omer))]);
  const text = el.querySelector("textarea");
  text.value = "Ready.";
  text.closest("form").requestSubmit();
  await settled();
  assert.deepEqual([entriesOf(el), chipsOf(el), location.search], [["Ready.", "Omer Katz renamed it to “Name 3”", "Words."], [], ""]);
});

test("any message can be answered, under it", async () => {
  const { el } = await opened([talk("t1", 5, said("m1", noa, { body: "Ship it." }), said("m2", omer, { body: "Done." }))]);
  buttonNamed(el, "Reply to Omer Katz").click();
  const reply = el.querySelector(".thread-reply textarea");
  reply.value = "Thanks.";
  reply.closest("form").requestSubmit();
  await settled();
  assert.deepEqual(sent, [[place + "/chat/threads/t1/messages", { body: "Thanks.", answeredMessageID: "m2" }]]);
  assert.equal(wordsOf(el.querySelector(".thread-reply .thread-reply .message-body")), "Thanks.");
});

test("who may not write is told why, and a stranger how to come in", async (t) => {
  const reader = ["org.read", "issues.read"], says = "You read this. Writing here takes the permission to post messages in web.";
  const cases = [{ name: "a reader", permissions: reader, viewer: noa, says }, { name: "someone signed in, visiting", permissions: [], viewer: noa, says: "Members of Acme write here." }, { name: "a stranger", permissions: [], viewer: null, says: "Members of Acme write here.", enters: true }];
  for (const { name, permissions, viewer, says: want, enters = false } of cases) {
    await t.test(name, async () => {
      setMe(viewer);
      const { el } = await opened([talk("t1", 5, said("m1", omer))], { permissions });
      assert.equal(wordsOf(el.querySelector(".composer-card-note p")), want);
      assert.equal(el.querySelector(".composer-card-note a")?.getAttribute("href") ?? null, enters ? "/sign-in?return=%2Facme%2Fissues%2FACME-2" : null);
      assert.deepEqual([el.querySelector("textarea"), el.querySelectorAll("button").filter((button) => /^Reply/.test(wordsOf(button)))], [null, []]);
    });
  }
});

test("an activity that can't be read says so in place of the rest, and is read again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  timeline.refusal = 500;
  const org = { slug: "acme", name: "Acme", viewerPermissions: member };
  const { el } = issueActivity({ org, issue: { number: 2, identifier: "ACME-2", repository: web }, can: (p) => member.includes(p), choices: { repositories: [] } }, [], "activity");
  body.replaceChildren(el);
  await flush();
  const shown = () => [el.querySelector(".notice-danger:not([hidden])") !== null, el.querySelector(".composer-card").hidden, el.querySelector(".activity-heading > button").hidden];
  assert.deepEqual(shown(), [true, true, true]);
  timeline.refusal = null;
  timeline.entries = [did(3)];
  t.mock.timers.tick(3000);
  await flush();
  assert.deepEqual([shown(), entriesOf(el).length], [[false, false, false], 1]);
});

test("an activity that the API refuses says why, and isn't asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  for (const refusal of [400, 401, 403, 404]) {
    asked = [];
    timeline.refusal = refusal;
    const { el } = issueActivity({ org: { slug: "acme", name: "Acme", viewerPermissions: member }, issue: { number: 2, identifier: "ACME-2", repository: web }, can: (p) => member.includes(p), choices: { repositories: [] } }, [], "activity");
    body.replaceChildren(el);
    await flush();
    t.mock.timers.tick(60000);
    await flush();
    assert.deepEqual([asked.length, wordsOf(el.querySelector(".notice-danger:not([hidden])"))], [1, "The activity can’t be read: Broken"], String(refusal));
  }
});

test("a link to a message shows it once a read that failed at first succeeds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
  Object.assign(location, { search: "?types=message", hash: "#message-m1" });
  Object.assign(timeline, { refusal: 500, entries: [talk("t1", 1, said("m1", omer, { body: "Here." }))] });
  const { el } = issueActivity({ org: { slug: "acme", name: "Acme", viewerPermissions: member }, issue: { number: 2, identifier: "ACME-2", repository: web }, can: (p) => member.includes(p), choices: { repositories: [] } }, [], "activity");
  body.replaceChildren(el);
  await flush();
  const isMissing = () => el.querySelectorAll(".notice:not([hidden])").some((notice) => /isn.t in this/.test(wordsOf(notice)));
  assert.deepEqual([isMissing(), location.search], [false, "?types=message"]);
  timeline.refusal = null;
  t.mock.timers.tick(3000);
  await flush();
  assert.deepEqual([isMissing(), location.search, entriesOf(el)], [false, "?types=message", ["Here."]]);
});

test("a pill of what waited goes with the filter that changes", async () => {
  const { el } = await opened([did(3)]);
  readOn(el);
  await come(did(7));
  assert.notEqual(wordsOf(el.querySelector(".activity-news")), "");
  el.querySelector(".activity-heading > button").click();
  body.querySelectorAll(".filter-row").find((row) => row.getAttribute("aria-label") === "Changes").click();
  await settled();
  assert.equal(wordsOf(el.querySelector(".activity-news")), "");
});

test("a link to a message that the filter hides, or on an older page, shows it", async () => {
  timeline.pageSize = 1;
  Object.assign(location, { search: "?types=action", hash: "#message-m1" });
  const { el } = await opened([did(9), did(8), talk("t1", 1, said("m1", omer, { body: "Here." }))]);
  await settled();
  assert.deepEqual([location.search, el.querySelector(".message-linked") && wordsOf(el.querySelector(".message-linked .message-body"))], ["", "Here."]);
});

test("a page that draws itself again keeps its activity, unless its viewer may do something else there", async () => {
  const { activity, page } = await opened([did(3)]);
  assert.equal(issueActivity(page, [], "activity", { kept: activity }), activity);
  assert.notEqual(issueActivity({ ...page, can: () => false }, [], "activity", { kept: activity }), activity);
});

// writing is the composer that form is in el: its text, the mark that says who reads what it writes, what it warns of, and
// what its viewer does there. The menu that the mark opens is the page's.
function writing(el, form = el.querySelector(".composer-card")) {
  const text = form.querySelector("textarea"), mark = form.querySelector(".composer-readers"), menu = () => body.querySelector(".reader-menu");
  const field = () => menu().querySelector("input[role=combobox]");
  return { form, text, mark, menu, field, reads: () => wordsOf(mark), warns: () => wordsOf(form.querySelector(".composer-warning")) ?? null,
    choices: () => menu().querySelectorAll(".reader-menu-choice").map(wordsOf),
    pick: (at) => { if (!menu()) mark.click(); const radio = menu().querySelectorAll("[type=radio]")[at]; radio.checked = true; radio.dispatchEvent(new Event("change")); },
    find: async (words) => { field().value = words; field().dispatchEvent(new Event("input")); await settled(); return menu().querySelectorAll("[role=option]").map((row) => wordsOf(row.querySelector("strong"))); },
    enter: () => field().dispatchEvent({ type: "keydown", key: "Enter" }),
    named: () => menu().querySelectorAll(".reader-menu-name").map(wordsOf),
    write: async (words) => { text.value = words; text.dispatchEvent(new Event("input")); await settled(); }, send: async () => { form.requestSubmit(); await settled(); } };
}

// clear leaves nothing in c for the next test, since what isn't sent stays.
const clear = (c) => { c.pick(0); return c.write(""); };

test("a message is for everyone, or for those its writer names, alone", async () => {
  const { el } = await opened([did(3)]), c = writing(el);
  assert.equal(c.reads(), "ACME-2everyone who reads it");
  c.mark.click();
  assert.deepEqual(c.choices(), ["Everyone who reads ACME-2Now and later. ACME-2 is private to Acme.", "Only those I nameNobody else sees that it exists, owners included."]);
  c.pick(1);
  assert.equal(c.reads(), "Only those you name");
  assert.deepEqual(await c.find("noa"), [], "its writer reads it anyway");
  assert.deepEqual(await c.find("om"), ["Omer Katz"]);
  c.enter();
  await c.find("bui");
  c.enter();
  assert.deepEqual([c.named(), c.reads(), await c.find("om")], [["Omer Katz", "Builder"], "Only Omer, Builder and you", []]);
  buttonNamed(c.menu(), "Remove Builder").click();
  assert.equal(c.reads(), "Only Omer and you");
  await c.write("Between us.");
  await c.send();
  assert.deepEqual(sent, [[place + "/chat/threads", { body: "Between us.", readerIDs: ["p2"] }]]);
  assert.equal(c.reads(), "Only Omer and you", "the next message is for no more people by surprise");
  c.pick(0);
  await c.write("For all.");
  await c.send();
  assert.deepEqual([sent[1][1], c.reads()], [{ body: "For all." }, "ACME-2everyone who reads it"]);
});

test("a message for those named isn't sent before one is", async () => {
  const { el } = await opened([]), c = writing(el);
  c.pick(1);
  c.mark.click();
  assert.equal(c.menu(), null);
  await c.write("Between us.");
  await c.send();
  assert.deepEqual([sent, document.activeElement === c.field()], [[], true]);
  await clear(c);
});

test("whom the text names who won't read it is said before it is sent, and one press lets them", async () => {
  const { el } = await opened([]), c = writing(el);
  await c.write("@dan look");
  assert.equal(c.warns(), null, "everyone reads it");
  c.pick(1);
  await c.find("omer");
  c.enter();
  assert.equal(c.warns(), "Dan Cohen won’t read this.Let Dan read it");
  await c.write("@dan and @builder, look");
  assert.equal(c.warns(), "Builder and Dan Cohen won’t read this.Let them read it");
  await c.write("`@dan` look, @omer");
  assert.equal(c.warns(), null);
  await c.write("@dan look");
  buttonNamed(c.form, "Let Dan read it").click();
  assert.deepEqual([c.warns(), c.reads()], [null, "Only Omer, Dan and you"]);
  await clear(c);
});

test("an agent asked who won't read it is said as soon as it is picked, and no longer once nobody is asked", async () => {
  const { el } = await opened([]), c = writing(el);
  c.pick(1);
  await c.find("omer");
  c.enter();
  c.text.focus();
  Object.assign(c.text, { selectionStart: 4, selectionEnd: 4 });
  await c.write("@bui");
  c.text.dispatchEvent({ type: "keydown", key: "Enter" });
  c.text.value = "Look"; // before the agents are read, and so before it is asked
  await settled();
  assert.equal(c.warns(), "Builder won’t read this.Let Builder read it");
  buttonNamed(c.form, "Ask nobody").click();
  assert.equal(c.warns(), null);
  await clear(c);
});

test("a message for some says so, and its answers start with its readers, whom they can only narrow", async () => {
  const { el } = await opened([talk("t1", 5, said("m1", noa, { body: "All." }), said("m2", omer, { body: "Us.", readers: [noa, omer, builder] }), said("m3", omer, { body: "Two.", readers: [omer, noa] }))]);
  assert.deepEqual(el.querySelectorAll(".message").map((m) => wordsOf(m.querySelector(".composer-readers")) ?? null), [null, "Only Omer, Builder and you", "Only Omer and you"]);
  buttonNamed(el, "Reply to Omer Katz").click();
  const c = writing(el, el.querySelector(".thread-reply .composer-card"));
  assert.equal(c.reads(), "Only Omer, Builder and you");
  c.mark.click();
  assert.deepEqual(c.choices()[0], "Everyone who reads what it answersOmer Katz, Builder and you.");
  await c.write("@dan look");
  assert.equal(c.warns(), "Dan Cohen won’t read this.", "nobody lets in one who doesn't read what it answers");
  c.pick(1);
  assert.deepEqual([await c.find("dan"), await c.find("o")], [[], ["Omer Katz"]]);
  c.enter();
  await c.send();
  assert.deepEqual(sent, [[place + "/chat/threads/t1/messages", { body: "@dan look", answeredMessageID: "m2", readerIDs: ["p2"] }]]);
  el.querySelectorAll("button").filter((button) => button.getAttribute("aria-label") === "Reply to Omer Katz").at(-1).click();
  const last = writing(el, el.querySelectorAll(".thread-reply .composer-card").at(-1));
  assert.deepEqual([last.reads(), last.mark.tagName], ["Only Omer and you", "SPAN"], "two have nobody to leave out");
});

test("an agent among a message's readers keeps its whole name and its face", async () => {
  setAgents({ id: "o1", slug: "acme", name: "Acme" }, [{ ...builder, name: "Release Builder" }], true);
  const { el } = await opened([talk("t5", 5, said("m5", noa, { body: "All." }), said("m6", omer, { body: "Us.", readers: [noa, omer, { ...builder, displayName: "Release Builder" }] }))]);
  assert.equal(wordsOf(el.querySelector(".message .composer-readers")), "Only Omer, Release Builder and you");
  buttonNamed(el, "Reply to Omer Katz").click();
  const c = writing(el, el.querySelector(".thread-reply .composer-card"));
  assert.equal(c.reads(), "Only Omer, Release Builder and you");
  c.pick(1);
  await c.find("rel");
  assert.equal(c.menu().querySelectorAll("[role=option] .avatar-agent").length, 1);
  await clear(c);
});

test("who reads what wasn't sent stays with it as its page draws its activity anew", async () => {
  const first = writing((await opened([])).el);
  first.pick(1);
  await first.find("omer");
  first.enter();
  await first.write("Half a thought");
  unfollow();
  const again = writing((await opened([])).el);
  assert.deepEqual([again.text.value, again.reads()], ["Half a thought", "Only Omer and you"]);
  await clear(again);
});

test("a reply that wasn't sent still warns once its page draws its activity anew", async () => {
  const entries = [talk("t6", 5, said("m7", noa, { body: "All." }), said("m8", omer, { body: "Us.", readers: [noa, omer] }))];
  const { el } = await opened(entries);
  buttonNamed(el, "Reply to Omer Katz").click();
  await writing(el, el.querySelector(".thread-reply .composer-card")).write("@dan look");
  unfollow();
  const again = await opened(entries), c = writing(again.el, again.el.querySelector(".thread-reply .composer-card"));
  assert.deepEqual([c.text.value, c.warns()], ["@dan look", "Dan Cohen won’t read this."]);
  await c.write("");
});
