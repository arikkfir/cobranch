// Tests of how a thread arranges its replies (lib/replytree.js): under what they answer, down to the level where they quote
// it instead, and which a long thread leaves out. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { replyTree } from "../public/assets/lib/replytree.js";

// messagesOf are the messages that text lists, each by its ID and, after a <, the message it answers.
const messagesOf = (text) => text.split(" ").map((one) => {
  const [id, answeredMessageID] = one.split("<");
  return { id, answeredMessageID };
});
// drawn is a tree as text: each reply, with ^ and what it quotes, and its own replies in brackets.
const drawn = (replies) => replies.map(({ m, quoted, replies: own }) => m.id + (quoted ? "^" + quoted.id : "") + (own.length ? "(" + drawn(own) + ")" : "")).join(" ");

test("where each reply stands", async (t) => {
  const cases = [
    { name: "a message alone", messages: "a", want: "" },
    { name: "one that names nothing answers the first", messages: "a b c", want: "b c" },
    { name: "one that names a message the thread doesn't have, too", messages: "a b c<x", want: "b c" },
    { name: "under what it answers, beside those before it", messages: "a b<a c<b d<a e<b", want: "b(c e) d" },
    { name: "four levels move in", messages: "a b<a c<b d<c e<d", want: "b(c(d(e)))" },
    { name: "a deeper one stands after what it quotes", messages: "a b<a c<b d<c e<d f<e", want: "b(c(d(e f^e)))" },
    { name: "however deep, and before the next at the fourth level", messages: "a b<a c<b d<c e<d f<d g<e h<g", want: "b(c(d(e g^e h^g f)))", showsAll: true },
  ];
  for (const { name, messages, want, showsAll } of cases) {
    await t.test(name, () => {
      const { replies, hidden } = replyTree(messagesOf(messages), { showsAll });
      assert.deepEqual([drawn(replies), hidden], [want, []]);
    });
  }
});

test("a long thread shows the replies that came last, and what they answer", async (t) => {
  const cases = [
    { name: "five replies all show", messages: "a b c d e f", want: "b c d e f", hidden: "" },
    { name: "of six, the last two", messages: "a b c d e f g", want: "f g", hidden: "b c d e" },
    { name: "with every message they answer", messages: "a b c<b d e f<c g", want: "b(c(f)) g", hidden: "d e" },
    { name: "and those that must stay, with what they answer", messages: "a b c<b d e f g", kept: ["c"], want: "b(c) f g", hidden: "d e" },
    { name: "until its viewer asks for all", messages: "a b c d e f g", showsAll: true, want: "b c d e f g", hidden: "" },
  ];
  for (const { name, messages, kept = [], showsAll, want, hidden } of cases) {
    await t.test(name, () => {
      const tree = replyTree(messagesOf(messages), { keeps: (m) => kept.includes(m.id), showsAll });
      assert.deepEqual([drawn(tree.replies), tree.hidden.map((m) => m.id).join(" ")], [want, hidden]);
    });
  }
});
