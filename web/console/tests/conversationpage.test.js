// Tests of a Conversation page (lib/conversationpage.js): what its list says of a thread, which thread shows, by the
// address, how one starts, what the keys do there, and where the switch between conversations leads. The host shows it
// (lib/conversationhost.js), whose other places are in conversationhost.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ScrolledPage } from "./support/scrolledpage.js";
import { app, answers, asked, hold, resizeWindow, settled, tellWindow } from "./support/shell.js";

const { artifactSubject } = await import("../public/assets/lib/artifact.js");
const { orgPages } = await import("../public/assets/lib/assets.js");
const { agentSubject, privateSubject } = await import("../public/assets/lib/chat.js");
const { closeOverPage, compose, conversationElement, goToThread, openMessage, setOpen } = await import("../public/assets/lib/conversationhost.js");
const { conversationPageHeading, peopleOf, threadWords } = await import("../public/assets/lib/conversationpage.js");
const { h } = await import("../public/assets/lib/dom.js");
const { frame } = await import("../public/assets/lib/layout.js");
const state = await import("../public/assets/lib/state.js");
for (const part of ["agents", "repos"]) orgPages.set(part, await import("../public/assets/pages/org/" + part + ".js"));

const noa = { id: "u1", displayName: "Noa Levi", username: "noa" }, omer = { id: "u2", displayName: "Omer Katz", username: "omer" }, builder = { id: "a1", displayName: "Builder", username: "builder" };
state.setMe({ ...noa, emails: [] });
const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] };
const web = "/orgs/acme/repos/web/conversation";

// history keeps the address as a browser does, and moves are the addresses it was given on top of it.
const moves = [];
const moveTo = (address) => { if (address) location.href = new URL(address, location.href).href; };
history.replaceState = (kept, title, address) => { history.state = kept; moveTo(address); };
history.pushState = (kept, title, address) => { moves.push(address); history.replaceState(kept, title, address); };
// requests are the changes that the API was sent, each { method, path, body }, and olderPaths the path of the next page
// of each list that has one.
const requests = [], olderPaths = {}, read = globalThis.fetch;
globalThis.fetch = (url, options = {}) => {
  const path = new URL(url, location.href).pathname.replace(/^\/v1/, "");
  if ((options.method ?? "GET") === "GET") {
    return read(url, options).then((r) => ({ ...r, headers: { get: (name) => (name === "Link" && olderPaths[path] ? `</v1${olderPaths[path]}>; rel="next"` : r.headers.get(name)) } }));
  }
  requests.push({ method: options.method, path, body: JSON.parse(options.body) });
  return Promise.resolve({ status: 201, ok: true, headers: { get: () => null }, json: async () => answers[options.method + " " + path] });
};

const said = (id, body, extra = {}) => ({ id, version: 1, body, author: noa, createdAt: "2026-12-18T09:00:00Z", ...extra });
const threadOf = (id, messages, extra = {}) => ({ id, version: 1, createdAt: "2026-12-18T09:00:00Z", messages, ...extra });
const secrets = threadOf("t2", [said("m3", "@builder Two secrets share a limit.", { askedAgent: builder }), said("m4", "They do.", { author: builder })]);
const mirror = threadOf("t1", [said("m1", "# The mirror\n\nIt fell behind."), said("m2", "Fixed.", { author: omer })], { resolvedAt: "2026-12-18T10:00:00Z", resolvedBy: noa });

const scrolledPage = new ScrolledPage();
const page = () => conversationElement();
const rows = () => page().querySelectorAll(".thread-row");
const rowNamed = (title) => rows().find((row) => row.querySelector(".thread-row-title").textContent === title);
const shownRow = () => rows().filter((row) => row.getAttribute("aria-current")).map((row) => row.querySelector(".thread-row-title").textContent);
const title = () => page().querySelector(".open-thread-title")?.textContent ?? null;
const shownMessages = () => page().querySelectorAll(".message").filter((el) => !el.closest("[hidden]")).map((el) => el.id);
const composerText = () => page().querySelector(".composer-text");
const button = (words) => page().querySelectorAll(".button").find((el) => el.textContent === words);
const press = (el) => el.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, metaKey: false, ctrlKey: false, shiftKey: false });
function pressKeys() {
  let isTaken = false;
  tellWindow({ type: "keydown", key: "j", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => { isTaken = true; } });
  return isTaken;
}

// show draws the Conversation page of the viewer's conversation about repository web, at address, whose threads are the
// newest first.
async function show(address = "/acme/web/conversation", threads = [secrets, mirror]) {
  await showOther();
  answers[web] = { threads };
  location.href = "https://cobranch.test" + address;
  frame({ org, can: () => true, crumbs: [{ label: "Conversation" }], subject: { ...privateSubject("repo:acme/web", "web", true, web, () => true), placement: "page" } }).append(h("h1", {}, "Conversation"));
  await settled();
  await settled();
}
async function showOther() {
  location.href = "https://cobranch.test/acme/issues";
  frame({ org, can: () => true, crumbs: [{ label: "Issues" }], subject: null }).append(h("h1", {}, "Issues"));
  await settled();
}
// showCode draws a page of repository web that has the same conversation over it.
async function showCode() {
  location.href = "https://cobranch.test/acme/web";
  frame({ org, can: () => true, crumbs: [{ label: "Code" }], subject: { ...privateSubject("repo:acme/web", "web", true, web, () => true) } }).append(h("h1", {}, "Code"));
  await settled();
}

beforeEach(() => {
  resizeWindow(1440);
  moves.length = requests.length = 0;
});

test("threadWords", () => {
  const cases = [
    { name: "a message of one line", bodies: ["Why does it fail?"], want: { title: "Why does it fail?", words: "" } },
    { name: "a message of more, whose rest it says", bodies: ["# The mirror\n\nIt fell behind.\n- [ ] Fix it"], want: { title: "The mirror", words: "It fell behind. Fix it" } },
    { name: "a thread, whose newest message it says", bodies: ["Why does it fail?", "It has no space.", "Freed."], want: { title: "Why does it fail?", words: "Freed." } },
    { name: "whom it was put to stays out of its title", bodies: ["@builder, @critic Look at this."], want: { title: "Look at this.", words: "" } },
    { name: "someone it speaks of stays in", bodies: ["Ask @noa first."], want: { title: "Ask @noa first.", words: "" } },
    { name: "a fence and a table's rule are no words", bodies: ["```go\nfunc main() {}\n```"], want: { title: "func main() {}", words: "" } },
    { name: "a deleted message is passed over", bodies: [null, "What is left."], want: { title: "What is left.", words: "" } },
    { name: "a thread of deleted messages", bodies: [null, null], want: { title: "Deleted messages", words: "" } },
    { name: "a message of a rule alone", bodies: ["---"], want: { title: "No words", words: "" } },
    { name: "a thread whose messages haven't come yet", bodies: [], want: { title: "No words", words: "" } },
  ];
  for (const { name, bodies, want } of cases) assert.deepEqual(threadWords(bodies.map((body, i) => said("m" + i, body ?? "", body === null ? { deletedAt: "2026-12-18T10:00:00Z" } : {}))), want, name);
});

test("peopleOf names the viewer first, everyone once, and an agent that was asked and hasn't answered yet", () => {
  assert.equal(peopleOf([said("m1", "Hi.", { author: omer }), said("m2", "Hi."), said("m3", "Look.", { author: omer, askedAgent: builder })]), "You, Omer Katz and Builder");
  assert.equal(peopleOf([said("m1", "Hi.", { author: omer })]), "Omer Katz");
});

test("an artifact's page writes to the conversation of its repository, whose note says so", async () => {
  const can = () => true;
  Object.assign(answers, { "/orgs/acme/artifacts/a1": { id: "a1", title: "Queue times", repository: { slug: "web" } }, "/orgs/acme/repos/web": { slug: "web" } });
  const { chat, askBarNote } = await artifactSubject(org, can, "a1"), repository = privateSubject("repo:acme/web", "web", true, web, can);
  assert.deepEqual([chat, askBarNote], [repository.chat, repository.askBarNote]);
});

test("without a thread in its address, the newest shows whole beside the list, which marks it", async () => {
  await show();
  assert.deepEqual([rows().length, page().querySelector(".thread-list-count").textContent, shownRow(), title(), shownMessages()],
    [2, "2 threads", ["Two secrets share a limit."], "Two secrets share a limit.", ["message-m3", "message-m4"]]);
  assert.equal(rowNamed("The mirror").querySelector(".thread-row-foot").textContent.startsWith("ResolvedYou and Omer Katz"), true);
  assert.equal(page().querySelector(".app-conversation-header"), null, "the page has a heading of its own");
});

test("under the list, a note says which pages' ask bar writes there too, to whoever may start a thread there", async (t) => {
  const can = () => true, notes = () => page().querySelectorAll(".thread-list-note").map((el) => el.textContent);
  const organization = privateSubject("org:acme", "Acme", false, "/orgs/acme/conversation", can);
  const repository = privateSubject("repo:acme/web", "web", true, web, can), agent = agentSubject(org, builder, can);
  const cases = [
    { name: "a repository's, whose branches have their own", subject: repository, want: ["On the pages of this repository and of its artifacts, the ask bar writes here too, unless the page is about a branch. What you ask there starts a thread in this list."] },
    { name: "the organization's, whose repositories, with their artifacts, agents and issues have their own", subject: organization,
      want: ["On the organization’s pages, the ask bar writes here too, unless the page is about a repository or one of its artifacts, an agent or an issue. What you ask there starts a thread in this list."] },
    { name: "an agent's", subject: agent, want: ["On this agent’s pages, the ask bar writes here too. What you ask there starts a thread in this list."] },
    { name: "one who only reads it", subject: { ...repository, post: false }, want: [] },
  ];
  for (const { name, subject, want } of cases) {
    await t.test(name, async () => {
      await showOther();
      answers[subject.chat] = { threads: [secrets] };
      location.href = "https://cobranch.test" + subject.pageHref;
      frame({ org, can, crumbs: [{ label: "Conversation" }], subject: { ...subject, placement: "page" } }).append(h("h1", {}, "Conversation"));
      await settled();
      await settled();
      assert.deepEqual(notes(), want);
    });
  }
});

test("a thread, or a message, that the address names shows, a resolved one too, and says how it was resolved", async (t) => {
  for (const hash of ["#thread-t1", "#message-m2"]) {
    await t.test(hash, async () => {
      await show("/acme/web/conversation" + hash);
      assert.deepEqual([shownRow(), shownMessages(), page().querySelector(".open-thread-header .status-word").title.startsWith("Resolved by you ")], [["The mirror"], ["message-m1", "message-m2"], true]);
      assert.equal(!!button("Reopen"), true);
    });
  }
});

test("an address whose message is gone says so, over the newest thread", async () => {
  await show("/acme/web/conversation#message-gone");
  const saysSo = () => page().querySelectorAll(".notice").some((el) => !el.hidden && el.textContent.includes("This message isn't in this conversation"));
  assert.equal(saysSo(), true);
  assert.deepEqual(shownRow(), ["Two secrets share a limit."]);
  press(rowNamed("The mirror"));
  await settled();
  assert.equal(saysSo(), false, "until another is opened");
});

test("a press on a row goes to its thread's address, and Back to the one before", async () => {
  await show();
  press(rowNamed("The mirror"));
  await settled();
  assert.deepEqual([moves, shownRow()], [["/acme/web/conversation#thread-t1"], ["The mirror"]]);
  location.hash = "";
  assert.equal(goToThread(), true);
  await settled();
  assert.deepEqual(shownRow(), ["Two secrets share a limit."]);
  location.href = "https://cobranch.test/acme/web";
  assert.equal(goToThread(), false, "another page's address isn't for it");
});

test("what is written in a thread's composer stays there as another shows", async () => {
  await show();
  composerText().value = "Half a thought";
  press(rowNamed("The mirror"));
  await settled();
  assert.equal(composerText().value, "");
  press(rowNamed("Two secrets share a limit."));
  await settled();
  assert.equal(composerText().value, "Half a thought");
});

test("what is written in a thread that no longer shows waits there for the viewer's return to the page", async () => {
  await show("/acme/web/conversation#thread-t1");
  composerText().value = "Half a thought";
  press(rowNamed("Two secrets share a limit."));
  await settled();
  await show("/acme/web/conversation#thread-t1");
  assert.equal(composerText().value, "Half a thought");
  composerText().value = "";
});

test("New thread shows a composer, and the thread that it starts takes its address", async () => {
  await show();
  press(button("New thread"));
  await settled();
  assert.deepEqual([location.hash, title(), shownRow(), shownMessages(), document.activeElement === composerText()], ["#thread-new", "New thread", [], [], true]);
  const started = threadOf("t3", [said("m5", "Which runs wait?")]);
  Object.assign(answers, { ["POST " + web + "/threads"]: started, [web + "/threads/t3"]: started });
  composerText().value = "Which runs wait?";
  page().querySelector(".composer").requestSubmit();
  await settled();
  await settled();
  assert.deepEqual(requests.map(({ method, path, body }) => [method, path, body.body]), [["POST", web + "/threads", "Which runs wait?"]]);
  assert.deepEqual([location.hash, title(), shownRow(), rows().length], ["#thread-t3", "Which runs wait?", ["Which runs wait?"], 3]);
});

test("a conversation without threads has no list, and says what would start one", async () => {
  await show("/acme/web/conversation", []);
  assert.deepEqual([page().querySelector(".thread-list").hidden, title(), !!page().querySelector(".empty-state"), !!composerText()], [true, null, true, true]);
});

test("the first thread that starts elsewhere joins one that its viewer is about to start", async (t) => {
  t.after(() => { delete answers[web + "/updates"]; });
  answers[web + "/updates"] = { updates: [{ kind: "thread.started", thread: mirror }], updatesCursor: "c2" };
  const release = hold(web + "/updates", 1);
  await show("/acme/web/conversation", []);
  composerText().value = "Half a thought";
  delete answers[web + "/updates"];
  release();
  await settled();
  assert.deepEqual([rows().length, title(), page().querySelector(".empty-state").textContent.includes("Start another thread"), composerText().value], [1, "New thread", true, "Half a thought"]);
  composerText().value = "";
});

test("the thread that the address names once older ones are read shows, whichever it named before", async (t) => {
  t.after(() => { delete olderPaths[web]; });
  olderPaths[web] = web + "/older";
  answers[web + "/older"] = { threads: [mirror] };
  const release = hold(web + "/older", 1);
  await show("/acme/web/conversation#message-gone", [secrets]);
  location.hash = "#thread-t1";
  release();
  await settled();
  await settled();
  assert.deepEqual([shownRow(), shownMessages()], [["The mirror"], ["message-m1", "message-m2"]]);
});

test("a phone shows the list, or the thread that the address names, whose way back is the list", async () => {
  resizeWindow(390);
  const showsThread = () => page().querySelector(".conversation-columns").classList.contains("conversation-columns-thread");
  await show();
  assert.deepEqual([showsThread(), shownRow()], [false, []]);
  press(rowNamed("The mirror"));
  await settled();
  assert.deepEqual([showsThread(), shownRow()], [true, ["The mirror"]]);
  scrolledPage.scrollTo({ top: 900 });
  press(button("Threads"));
  await settled();
  assert.deepEqual([showsThread(), location.hash, scrolledPage.scrollTop], [false, "", 0], "from its top");
  document.body.focus();
  press(button("New thread"));
  await settled();
  assert.deepEqual([showsThread(), document.activeElement === composerText()], [true, true], "a new one has the focus in its composer");
});

test("nothing closes it, no button of the shell opens it, and its keys lead to its composer", async () => {
  await show();
  const buttons = app.querySelectorAll('[aria-label="Conversation"]').filter((el) => el.tagName === "BUTTON");
  assert.deepEqual(buttons.map((el) => el.hidden), [true, true]);
  document.body.focus();
  assert.deepEqual([pressKeys(), page().hidden, document.activeElement === composerText()], [true, false, true]);
  closeOverPage();
  assert.equal(page().hidden, false);
  await showOther();
  assert.equal(page().hidden, true, "a page without a conversation has it no more");
});

test("the Console opens a message, and starts a thread, in it", async () => {
  await show();
  openMessage("m1");
  await settled();
  assert.deepEqual([location.hash, shownRow()], ["#message-m1", ["The mirror"]]);
  compose("Why does it wait?");
  await settled();
  assert.deepEqual([location.hash, title(), composerText().value], ["#thread-new", "New thread", "Why does it wait?"]);
});

test("what the viewer wrote goes with the conversation to its other places", async () => {
  await show();
  composerText().value = "Half a thought";
  await showOther();
  await showCode();
  setOpen(true);
  await settled();
  await settled();
  assert.equal(page().querySelectorAll(".composer-text").some((el) => el.value === "Half a thought"), true);
  assert.equal(page().querySelector(".app-conversation-page-link").getAttribute("href"), "/acme/web/conversation");
  setOpen(false);
});

test("the ask bar has no place there, and what was written in it waits in New thread", async () => {
  const askBar = () => app.querySelector(".app-ask-bar"), askBarText = () => askBar().querySelector(".composer-text");
  await showCode();
  askBarText().value = "Which runs wait?";
  await show();
  assert.deepEqual([askBar().hidden, title(), composerText().value === "Which runs wait?"], [true, "Two secrets share a limit.", false]);
  press(button("New thread"));
  await settled();
  assert.equal(composerText().value, "Which runs wait?");
  await showCode();
  assert.deepEqual([askBar().hidden, askBarText().value], [false, "Which runs wait?"]);
  askBarText().value = "";
});

test("a composer has the height of its words as its thread shows, since one that is out of the page has none", async () => {
  await show();
  press(button("New thread"));
  await settled();
  composerText().value = "Which runs wait?\n\nAnd which failed?";
  composerText().scrollHeight = 76;
  press(rowNamed("The mirror"));
  await settled();
  press(button("New thread"));
  await settled();
  assert.deepEqual([composerText().value.length, composerText().style.height], [35, "76px"]);
  composerText().value = "";
});

test("an agent's page has its heading, over the threads of the viewer's conversation with it", async () => {
  const id = "01a2c449-0000-7000-8000-000000000001", { default: showAgents, placement, subject } = orgPages.get("agents");
  const critic = { id, name: "Critic", username: "critic" }, conversationPath = "/orgs/acme/agents/" + id + "/conversation";
  Object.assign(answers, { ["/orgs/acme/agents/" + id]: critic, [conversationPath]: { threads: [secrets] } });
  state.setAgents(org, [critic], true);
  await showOther();
  location.href = "https://cobranch.test/acme/agents/" + id + "/conversation";
  const route = { org, can: () => true, sub: id, rest: ["conversation"] };
  const main = frame({ ...route, crumbs: [{ label: "Conversation" }], subject: { ...await subject(route), placement: placement(route) } });
  await showAgents({ ...route, main });
  await settled();
  await settled();
  assert.deepEqual([main.querySelector("h1").textContent.startsWith("Your conversation with Critic."), main.querySelectorAll(".segment").find((el) => el.getAttribute("aria-current"))?.textContent], [true, "AgentCritic"]);
  assert.deepEqual([asked.includes(conversationPath), page().hidden, shownRow()], [true, false, ["Two secrets share a limit."]]);
});

test("the switch between conversations", async (t) => {
  const places = (heading) => heading.querySelectorAll(".segment").map((el) => [el.textContent, el.getAttribute("href"), el.getAttribute("aria-current")]);
  answers["/orgs/north/repos"] = { repositories: [] };
  answers["/orgs/north/agents"] = { agents: [] };
  const north = { ...org, slug: "north", name: "North" };
  location.href = "https://cobranch.test/north/storefront/conversation";
  const heading = conversationPageHeading(north, "repository", "storefront", "Only you see it.");
  await settled();
  await t.test("has none for what the organization doesn't have", () => assert.deepEqual(places(heading), [["OrganizationNorth", "/north/conversation", null], ["Repositorystorefront", "/north/storefront/conversation", "page"]]));
  await t.test("leads back to the repository whose conversation was open last", () => {
    location.href = "https://cobranch.test/north/agents/a1/conversation";
    assert.deepEqual(places(conversationPageHeading(north, "agent", "Builder", "It knows its tasks.")),
      [["OrganizationNorth", "/north/conversation", null], ["Repositorystorefront", "/north/storefront/conversation", null], ["AgentBuilder", "/north/agents/a1/conversation", "page"]]);
  });
  await t.test("shows the organization's", () => {
    location.href = "https://cobranch.test/north/conversation";
    assert.deepEqual(places(conversationPageHeading(north, "organization", "North", "Only you see it."))[0], ["OrganizationNorth", "/north/conversation", "page"]);
  });
});
