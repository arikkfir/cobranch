// Tests of who reads a message for some people alone (lib/readers.js): what its mark says, and whom a text names who won't
// read it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { usernamesIn } from "../public/assets/lib/mentiondata.js";
import { allWords, letWords, narrowest, onlyWords, wontRead, wontReadWords } from "../public/assets/lib/readers.js";

const person = (id, name, username = id) => ({ id, name, username, kind: "person" });
const noa = person("noa", "Noa Levi"), dan = person("dan", "Dan Cohen"), other = person("dan2", "Dan Bar"), omer = person("omer", "Omer Katz");
const agent = { id: "builder", name: "Release Builder", username: "builder", kind: "agent" };

test("the mark names who alone reads a message", () => {
  for (const [readers, want, wantAll] of [
    [[], "Only you", "Only you read it."],
    [[noa], "Only Noa and you", "Only Noa Levi and you read it."],
    [[noa, agent], "Only Noa, Release Builder and you", "Only Noa Levi, Release Builder and you read it."],
    [[dan, other], "Only Dan Cohen, Dan Bar and you", "Only Dan Cohen, Dan Bar and you read it."],
    [[noa, dan, omer, agent], "Only Noa, Dan, Omer, 1 other and you", "Only Noa Levi, Dan Cohen, Omer Katz, Release Builder and you read it."],
    [[noa, dan, other, omer, agent], "Only Noa, Dan Cohen, Dan Bar, 2 others and you", "Only Noa Levi, Dan Cohen, Dan Bar, Omer Katz, Release Builder and you read it."],
  ]) assert.deepEqual([onlyWords(readers), allWords(readers)], [want, wantAll]);
});

test("the usernames that a text mentions", () => {
  for (const [text, want] of [
    ["@noa and @Dan, see @noa", ["noa", "dan"]], ["(@noa)", ["noa"]], ["`@noa` and\n```\n@dan\n```\n@omer", ["omer"]], ["noa@example.com, a/@dan", []], ["@ nobody", []], ["@noa.", ["noa"]],
  ]) assert.deepEqual(usernamesIn(text), want, text);
});

test("whom a text names or asks who won't read it", () => {
  const known = [noa, dan, agent];
  for (const [text, askedID, readerIDs, want] of [
    ["@noa and @dan", undefined, ["noa"], [dan]], ["@noa", undefined, ["noa"], []], ["Look", "builder", ["noa"], [agent]], ["@dan @builder", "builder", ["noa"], [dan, agent]], ["@stranger", undefined, ["noa"], []],
  ]) assert.deepEqual(wontRead(text, askedID, known, readerIDs), want, text);
  assert.deepEqual([wontReadWords([dan]), letWords([dan]), wontReadWords([dan, agent]), letWords([dan, agent])], ["Dan Cohen won’t read this.", "Let Dan read it", "Dan Cohen and Release Builder won’t read this.", "Let them read it"]);
});

test("texts that become one are for those that each is for", () => {
  for (const [named, others, want] of [[null, null, null], [[noa], null, [noa]], [null, [noa], [noa]], [[noa, dan], [dan, omer], [dan]], [[noa], [dan], []]]) assert.deepEqual(narrowest(named, others), want);
});
