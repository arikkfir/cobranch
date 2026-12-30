// Tests of the sentences on a list of issues: how they stand, what that and a phone's quick choices narrow the list to, and
// what a drag of a board's card does (lib/sentences/issues.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

// What lib/sentences/issues.js imports listens to the page as it loads, which this test doesn't look at.
Object.assign(globalThis, { window: globalThis, location: new URL("https://console.test/acme/issues"), matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {}, setInterval: () => 0 });
const { chosenFilter, dragSentence, issueStanding, listSentence, narrowedFilter, offeredChoices, standingGroups, standingOf } = await import("../public/assets/lib/sentences/issues.js");

// counted is the API's answer for a list of so many issues of each status, each with how many of its agents are in each
// state.
const counted = (statuses, agents = {}) => ({ count: Object.values(statuses).reduce((a, b) => a + b, 0),
  groups: Object.entries(statuses).map(([value, count]) => ({ value, count, groups: Object.entries(agents[value] ?? {}).map(([state, of]) => ({ value: state, count: of })) })) });
// said is the sentence in one text, each part that narrows the list in brackets, what waits for a person starred and a key in angles.
const said = ({ lead, rest }) => [lead, rest.map(({ words, key, narrowsTo, waits }) => (key ? "<" + key + ">" : narrowsTo ? "[" + words + "]" : words) + (waits ? "*" : "")).join("")].filter(Boolean).join(" ");

test("listSentence", async (t) => {
  const cases = [
    { name: "every part, the key of the one that is blocked known", statuses: { in_progress: 3, in_review: 2, blocked: 1, todo: 4, backlog: 1, delivered: 9 }, agents: { todo: { needs_you: 1, none: 3 }, in_progress: { needs_you: 1, working: 2 } }, key: "ACME-42",
      want: "11 issues are open. [Three are being built], [two wait in review], <ACME-42> is blocked, and [two wait for a person]*." },
    { name: "the one that is blocked, before its key is read", statuses: { in_progress: 1, blocked: 1, todo: 1 }, want: "Three issues are open. [One is being built], and [one is blocked]." },
    { name: "several blocked, which no key names", statuses: { blocked: 2, todo: 1 }, key: "ACME-42", want: "Three issues are open. [Two are blocked]." },
    { name: "a part of all of two", statuses: { todo: 2 }, agents: { todo: { needs_you: 2 } }, want: "Two issues are open. Both wait for a person*." },
    { name: "a part of all of more", statuses: { in_review: 13 }, want: "13 issues are open. All 13 wait in review." },
    { name: "a part of all, and one of some", statuses: { in_progress: 3 }, agents: { in_progress: { needs_you: 1 } }, want: "Three issues are open. All three are being built, and [one waits for a person]*." },
    { name: "one, about which all is said of it", statuses: { blocked: 1 }, agents: { blocked: { needs_you: 1 } }, key: "ACME-42", want: "One issue is open. It is blocked, and it waits for a person*." },
    { name: "more than ten, in figures", statuses: { in_progress: 14, todo: 1486 }, want: "1,500 issues are open. [14 are being built]." },
    { name: "none begun", statuses: { todo: 2, backlog: 1 }, want: "Three issues are open. None has started." },
    { name: "neither begun", statuses: { todo: 2 }, want: "Two issues are open. Neither has started." },
    { name: "one, not begun", statuses: { backlog: 1 }, want: "One issue is open. It hasn’t started." },
    { name: "merged, which begun and has nothing to say", statuses: { merged: 1, todo: 2 }, want: "Three issues are open." },
    { name: "none open", statuses: { delivered: 12, canceled: 1 }, want: "No issue is open. 13 are closed." },
    { name: "none open and one closed", statuses: { duplicate: 1 }, want: "No issue is open. One is closed." },
    { name: "an agent on a closed issue, which waits for nobody", statuses: { delivered: 1, todo: 1 }, agents: { delivered: { needs_you: 1 } }, want: "One issue is open. It hasn’t started." },
    { name: "in a repository", statuses: { in_progress: 1, todo: 1 }, isHere: true, want: "Two issues are open here. [One is being built]." },
    { name: "none open in a repository", statuses: { delivered: 2 }, isHere: true, want: "No issue is open here. Two are closed." },
    { name: "epics", statuses: { in_progress: 2, todo: 2 }, kind: "epic", want: "Four epics are open. [Two are under way]." },
    { name: "one epic", statuses: { in_progress: 1 }, kind: "epic", want: "One epic is open. It is under way." },
    { name: "in brief, only what waits for a person", statuses: { in_progress: 9, blocked: 1, todo: 1 }, agents: { in_progress: { needs_you: 2 } }, isBrief: true, want: "11 issues are open. [Two wait for a person]*." },
    { name: "in brief, with nothing that waits", statuses: { todo: 2 }, isBrief: true, want: "Two issues are open." },
    { name: "to a visitor, who reads no agent's work", answer: { count: 2, groups: [{ value: "in_progress", count: 1 }, { value: "todo", count: 1 }] }, want: "Two issues are open. [One is being built]." },
  ];
  for (const { name, statuses, agents, answer = counted(statuses, agents), want, ...options } of cases) {
    await t.test(name, () => assert.equal(said(listSentence(standingOf(answer), options)), want));
  }
});

test("a part narrows the list to the issues it stands for", () => {
  const { rest } = listSentence(standingOf(counted({ in_progress: 1, todo: 1 }, { todo: { needs_you: 1 } })));
  assert.deepEqual(rest.filter(({ narrowsTo }) => narrowsTo).map(({ narrowsTo }) => narrowsTo), [{ property: "status", value: "in_progress" }, { property: "agent", value: "needs_you" }]);
});

test("standingGroups", () => assert.deepEqual([false, true].map(standingGroups), [["status", "agent"], ["status"]]));

const is = (property, ...values) => ({ property, operator: values.length > 1 ? "any_of" : "is", values });
const isNot = (property, ...values) => ({ property, operator: "none_of", values });
const all = (...conditions) => ({ match: "all", conditions }), any = (...conditions) => ({ match: "any", conditions });
const open = isNot("status", "canceled", "duplicate"), needsYou = { property: "agent", value: "needs_you" };

test("narrowedFilter", async (t) => {
  const cases = [
    { name: "a filter that asks for nothing", filter: all(), to: needsYou, want: all(is("agent", "needs_you")) },
    { name: "after what it asks of other properties", filter: all(open), to: needsYou, want: all(open, is("agent", "needs_you")) },
    { name: "in place of what it asks of the same one", filter: all(is("priority", "high"), open, is("labels", "l1")), to: { property: "status", value: "in_review" }, want: all(is("priority", "high"), is("status", "in_review"), is("labels", "l1")) },
    { name: "in place of two that it asks of the same one", filter: all(open, is("labels", "l1"), is("status", "todo", "in_review")), to: { property: "status", value: "in_review" }, want: all(is("status", "in_review"), is("labels", "l1")) },
    { name: "one condition, any of which is all of them", filter: any(open), to: needsYou, want: all(open, is("agent", "needs_you")) },
    { name: "any of several", filter: any(open, is("labels", "l1")), to: needsYou, want: null },
    { name: "any of one and the search", filter: any(open), hasSearch: true, to: needsYou, want: null },
  ];
  for (const { name, filter, to, hasSearch, want } of cases) await t.test(name, () => assert.deepEqual(narrowedFilter(filter, to, hasSearch), want));
});

test("a quick choice asks beside what the filter asks, and only narrows it", async (t) => {
  const working = { property: "agent", value: "working" };
  const cases = [
    { name: "a filter that asks for nothing", filter: all(), to: needsYou, want: all(is("agent", "needs_you")) },
    { name: "one that asks for nothing, any of it met", filter: any(), to: needsYou, want: all(is("agent", "needs_you")) },
    { name: "beside another value of the same property", filter: all(is("agent", "working"), open), to: needsYou, want: all(is("agent", "working"), open, is("agent", "needs_you")) },
    { name: "beside several values of the same property", filter: all(is("agent", "asleep", "working")), to: working, want: all(is("agent", "asleep", "working"), is("agent", "working")) },
    { name: "one condition, any of them met, which a search widens", filter: any(open), to: needsYou, want: null },
    { name: "several, any of them met", filter: any(open, is("labels", "l1")), to: needsYou, want: null },
  ];
  for (const { name, filter, to, want } of cases) await t.test(name, () => assert.deepEqual(chosenFilter(filter, to), want));
});

test("the quick choices that a view leaves to make", async (t) => {
  const cases = [
    { name: "one that asks for none", filter: all(open), want: ["needs-you", "mine", "working"] },
    { name: "one that asks for one by itself", filter: all(open, is("assignee", "me")), want: ["needs-you", "working"] },
    { name: "one that asks for more of the same property", filter: all(is("agent", "asleep", "working"), isNot("assignee", "me")), want: ["needs-you", "mine", "working"] },
  ];
  for (const { name, filter, want } of cases) await t.test(name, () => assert.deepEqual(offeredChoices(filter).map(({ id }) => id), want));
});

test("how an issue stands, beside its identifier on a phone", async (t) => {
  const updatedAt = new Date(Date.now() - 12 * 60000).toISOString(), assignee = { displayName: "Builder" };
  const cases = [
    { name: "nothing holds it", issue: {}, want: { words: "12 min ago", tone: "neutral" } },
    { name: "blocked by one, whatever its agent does", issue: { blockedBy: ["KF-61"], assignee, drive: { state: "working" } }, want: { words: "Blocked by KF-61", tone: "danger" } },
    { name: "blocked by several", issue: { blockedBy: ["KF-61", "KF-62", "KF-63"] }, want: { words: "Blocked by KF-61 +2", tone: "danger" } },
    { name: "a plan waits for a yes", issue: { assignee, drive: { state: "needs_you", needs: "approval" } }, want: { words: "Builder’s plan waits for a yes", tone: "warning" } },
    { name: "a question waits for an answer", issue: { assignee, drive: { state: "needs_you", needs: "answer" } }, want: { words: "Builder asks a question", tone: "warning" } },
    { name: "the work stopped", issue: { assignee, drive: { state: "needs_you", needs: "resume" } }, want: { words: "Builder stopped", tone: "warning" } },
    { name: "it waits for a person, and says no more", issue: { assignee, drive: { state: "needs_you" } }, want: { words: "Builder waits for a person", tone: "warning" } },
    { name: "an agent works", issue: { assignee, drive: { state: "working" } }, want: { words: "Builder is working", tone: "ai" } },
    { name: "an agent is paused", issue: { assignee, drive: { state: "working", paused: true } }, want: { words: "Builder is paused", tone: "neutral" } },
    { name: "the agent of an issue assigned to nobody since", issue: { drive: { state: "asleep" } }, want: { words: "Its agent is asleep", tone: "neutral" } },
    { name: "an agent whose work ended", issue: { assignee, drive: { state: "ended" } }, want: { words: "12 min ago", tone: "neutral" } },
  ];
  for (const { name, issue, want } of cases) await t.test(name, () => assert.deepEqual(issueStanding({ updatedAt, ...issue }), want));
  const inEpic = [[{ status: "todo" }, "Todo", "neutral"], [{ status: "delivered" }, "Delivered", "neutral"], [{ status: "in_progress", assignee, drive: { state: "needs_you", needs: "approval" } }, "Its plan waits", "warning"], [{ status: "in_progress", assignee, drive: { state: "working" } }, "Builder is working", "ai"]];
  for (const [issue, words, tone] of inEpic) await t.test("in its epic: " + words, () => assert.deepEqual(issueStanding({ updatedAt, ...issue }, { isInEpic: true }), { words, tone }));
});

test("what dragging a card of a board does", async (t) => {
  const cases = [
    { groupBy: ["status"], want: "Drag a card to change its status. The branches move it too: a card slides right by itself as its branch is reviewed, merged and delivered." },
    { groupBy: ["priority"], want: "Drag a card to change its priority." },
    { groupBy: ["status", "assignee"], want: "Drag a card to change its status, or to another lane to change whom it is assigned to." },
    { groupBy: ["status", "agent"], want: "Drag a card along its lane to change its status. Its lane is its agent’s state, which only the agent’s work changes." },
    { groupBy: ["estimate", "creator"], want: "Drag a card along its lane to change its size. Its lane is who created it, which nothing changes." },
  ];
  for (const { groupBy, want } of cases) await t.test(groupBy.join(" and "), () => assert.equal(dragSentence(groupBy), want));
});
