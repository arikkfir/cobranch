// Tests of a thread in words (lib/threadwords.js), as the lists of an agent's chats have it. Run with `node --test web/console/tests/`.
import "./support/dom.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { threadWords } from "../public/assets/lib/threadwords.js";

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
  for (const { name, bodies, want } of cases) assert.deepEqual(threadWords(bodies.map((body, i) => ({ id: "m" + i, body: body ?? "", deletedAt: body === null ? "2026-12-18T10:00:00Z" : null }))), want, name);
});
