// Tests of what the pages that list artifacts open with, and what one's own page says (lib/sentences/artifacts.js), and of
// the counts every page's sentences say (lib/sentences/words.js). A list that can't be read says nothing: its page fails
// (lib/pagefailure.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { when, whenExactly } from "../public/assets/lib/format.js";
import { deletion, noMatch, olderVersion, organizationArtifacts, repositoryArtifacts, versionName } from "../public/assets/lib/sentences/artifacts.js";
import { countOf, opening } from "../public/assets/lib/sentences/words.js";

const day = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * day).toISOString();
const agent = { id: "builder" }, person = { id: "noa", username: "noa" }, key = { id: "importer" };
// by is an artifact that writer, an agent, a person or an API key, wrote, made and last changed so many days ago.
const by = (writer, createdDays, updatedDays = createdDays) => ({ agent: writer === agent ? agent : undefined, createdBy: writer, createdAt: daysAgo(createdDays), updatedAt: daysAgo(updatedDays) });
// listed is an artifact that the viewer may list, not open: it says neither its writer nor its dates.
const listed = { owner: person };

test("organizationArtifacts", async (t) => {
  const cases = [
    { name: "none", artifacts: [], want: ["No artifacts yet.", "Ask an agent in a conversation for a document, a diagram, a report or a page, and it shows here."] },
    { name: "none is public", artifacts: [], visitor: true, want: ["No public artifacts.", "What people and agents write shows here once it is made public."] },
    { name: "one, new", artifacts: [by(agent, 1)], want: ["One artifact by an agent.", "It is new this week."] },
    { name: "one, older", artifacts: [by(person, 30, 3)], want: ["One artifact by a person.", "It last changed 3 days ago."] },
    { name: "many, some new", artifacts: [by(agent, 1), by(person, 2), by(person, 40)], want: ["Three artifacts by people and agents.", "Two are new this week."] },
    { name: "many, one new", artifacts: [by(agent, 1), by(agent, 8)], want: ["Two artifacts by agents.", "One is new this week."] },
    { name: "many, all new", artifacts: [by(person, 0), by(person, 6)], want: ["Two artifacts by people.", "All are new this week."] },
    { name: "many, none new", artifacts: [by(person, 90, 45), by(agent, 60, 8)], want: ["Two artifacts by people and agents.", "The last change was 1 week ago."] },
    { name: "many, all old", artifacts: [by(person, 90, 45), by(person, 60, 50)], want: ["Two artifacts by people.", "The last change was on " + when(daysAgo(45)) + "."] },
    { name: "many, for a visitor", artifacts: [by(person, 1), by(person, 9)], visitor: true, want: ["Two public artifacts by people.", "One is new this week."] },
    { name: "a writer who is unknown", artifacts: [by(agent, 1), listed], want: ["Two artifacts.", "One is new this week."] },
    { name: "a writer who is unknown, beside both", artifacts: [by(agent, 1), by(person, 2), listed], want: ["Three artifacts.", "Two are new this week."] },
    { name: "one by an API key", artifacts: [by(key, 1)], want: ["One artifact.", "It is new this week."] },
    { name: "an API key's beside an agent's", artifacts: [by(key, 1), by(agent, 9)], want: ["Two artifacts.", "One is new this week."] },
    { name: "an API key's beside both", artifacts: [by(key, 1), by(agent, 9), by(person, 9)], want: ["Three artifacts.", "One is new this week."] },
    { name: "one that only lists", artifacts: [listed], want: ["One artifact.", "You may see that it exists, not open it."] },
    { name: "many that only list", artifacts: [listed, listed], want: ["Two artifacts.", "You may see that they exist, not open them."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(organizationArtifacts(c.artifacts, { visitor: c.visitor }), c.want));
});

test("repositoryArtifacts", async (t) => {
  const cases = [
    { name: "none", count: 0, want: ["No artifacts live with this repository yet.", "Ask an agent for a document, a diagram, a report or a page about it, and it shows here."] },
    { name: "none is public", count: 0, visitor: true, want: ["No public artifacts live with this repository.", "What people and agents write about it shows here once it is made public."] },
    { name: "one", count: 1, want: ["One artifact lives with this repository.", "It keeps each of its versions."] },
    { name: "many", count: 4, want: ["Four artifacts live with this repository.", "People and agents write them, and each keeps its versions."] },
    { name: "many, for a visitor", count: 2, visitor: true, want: ["Two public artifacts live with this repository.", "People and agents write them, and each keeps its versions."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(repositoryArtifacts(c.count, { visitor: c.visitor }), c.want));
});

test("noMatch", async (t) => {
  const cases = [
    { name: "any artifact", sought: {}, want: "There is no artifact here." },
    { name: "a kind", sought: { kind: "report" }, want: "There is no report here." },
    { name: "the viewer's own", sought: { mine: true }, want: "There is no artifact of yours here." },
    { name: "an agent's, in a repository", sought: { byAgents: true, repositoryName: "web" }, want: "There is no artifact by an agent in web." },
    { name: "read by all", sought: { kind: "page", audience: "public" }, want: "There is no page here that everyone reads." },
    { name: "read by the organization", sought: { audience: "organization" }, want: "There is no artifact here that the organization reads." },
    { name: "read by the repository's readers", sought: { audience: "repository" }, want: "There is no artifact here that its repository\u2019s readers read." },
    { name: "private", sought: { audience: "private" }, want: "There is no artifact here kept to you or shared with you." },
    { name: "an audience that isn't known", sought: { audience: "nobody" }, want: "There is no artifact here." },
    { name: "words", sought: { words: "queue depth" }, want: "No artifact says \u201cqueue depth\u201d." },
    { name: "words, under every filter", sought: { kind: "report", mine: true, byAgents: true, repositoryName: "web", words: "queue" }, want: "No report of yours by an agent in web says \u201cqueue\u201d." },
  ];
  for (const { name, sought, want } of cases) await t.test(name, () => assert.equal(noMatch(sought), want));
});

test("what an artifact's page says of its versions", async (t) => {
  const createdAt = "2026-12-18T09:00:00Z", author = { displayName: "Noa Levi" };
  const cases = [
    { name: "one written for a reason", said: versionName({ number: 2, note: "After the review" }), want: "After the review" },
    { name: "one that doesn't say why", said: versionName({ number: 2, note: "" }), want: "Version 2" },
    { name: "an older one", said: olderVersion({ number: 2, author, createdAt }, 3), want: "This is version 2, written by Noa Levi on " + whenExactly(createdAt) + ". The artifact shows version 3." },
    { name: "an older one, whose writer is gone", said: olderVersion({ number: 2, createdAt }, 3), want: "This is version 2, written on " + whenExactly(createdAt) + ". The artifact shows version 3." },
    { name: "deleting one", said: deletion(1), want: "It goes for everyone it is shared with, and links to it stop working. This can\u2019t be undone." },
    { name: "deleting three", said: deletion(3), want: "Its three versions go for everyone it is shared with, and links to it stop working. This can\u2019t be undone." },
  ];
  for (const { name, said, want } of cases) await t.test(name, () => assert.equal(said, want));
});

test("countOf and opening", async (t) => {
  const cases = [
    { name: "none", said: countOf(0, "artifact"), want: "no artifacts" },
    { name: "one", said: countOf(1, "artifact"), want: "one artifact" },
    { name: "up to ten in words", said: countOf(10, "artifact"), want: "ten artifacts" },
    { name: "more in figures", said: countOf(1234, "artifact"), want: (1234).toLocaleString() + " artifacts" },
    { name: "a plural of its own", said: countOf(2, "repository", "repositories"), want: "two repositories" },
    { name: "at a sentence's start", said: opening(3, "branch", "branches"), want: "Three branches" },
    { name: "in figures at a sentence's start", said: opening(12, "branch", "branches"), want: "12 branches" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(c.said, c.want));
});
