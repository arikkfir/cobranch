// Tests of what a tool's call changes in a file (lib/callchange.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { callChange, lineChange } from "../public/assets/lib/callchange.js";

// signs start a line of each kind, as signed writes one.
const signs = { context: " ", added: "+", removed: "-", place: "@" };
const signed = (lines) => lines.map(({ kind, text }) => signs[kind] + text);
const cases = (t, says, rows) => Promise.all(rows.map(([name, asked, want]) => t.test(name, () => assert.deepEqual(says(...asked), want))));

test("lineChange", (t) => {
  const many = Array.from({ length: 1001 }, (_, i) => "line " + i);
  return cases(t, (...texts) => signed(lineChange(...texts)), [
    ["nothing", ["", ""], []], ["the same", ["a\nb", "a\nb"], [" a", " b"]], ["a new text", ["", "a\nb"], ["+a", "+b"]], ["a text that goes", ["a\nb", ""], ["-a", "-b"]],
    ["a line within", ["a\nb\nc", "a\nB\nc"], [" a", "-b", "+B", " c"]], ["lines after one", ["a\nz", "a\nb\nc\nz"], [" a", "+b", "+c", " z"]], ["a line that moves", ["a\nb\nc", "b\nc\na"], ["-a", " b", " c", "+a"]],
    ["an empty line", ["a\nb", "a\n\nb"], [" a", "+", " b"]], ["too many lines to compare", [many.join("\n"), many.join("\n")], [...many.map((line) => "-" + line), ...many.map((line) => "+" + line)]],
  ]);
});

test("callChange", (t) => {
  const says = (name, args) => { const change = callChange(name, args); return change && [change.asked, signed(change.lines), change.addedCount, change.removedCount]; };
  const patch = "*** Begin Patch\n*** Update File: a.go\n@@ func a() {\n a\n\n-b\n+c\n@@\n+d\n*** Add File: b.go\n+e\n*** End Patch";
  return cases(t, says, [
    ["an edit", ["edit", { path: "a.go", oldString: "a\nb", newString: "a\nc" }], [{ path: "a.go" }, [" a", "-b", "+c"], 1, 1]], ["an edit of every place", ["edit", { path: "a.go", oldString: "a", newString: "b", replaceAll: true }], [{ path: "a.go", replaceAll: true }, ["-a", "+b"], 1, 1]],
    ["a file it writes", ["write", { path: "a.go", content: "a\n\nb\n" }], [{ path: "a.go" }, ["+a", "+", "+b"], 3, 0]], ["an empty file", ["write", { path: "a.go", content: "" }], [{ path: "a.go" }, [], 0, 0]],
    ["a patch of two files", ["apply_patch", { patchText: patch }], [{ path: "a.go, b.go" }, ["@Update File: a.go", "@func a() {", " a", " ", "-b", "+c", "+d", "@Add File: b.go", "+e"], 3, 1]],
    ["a file it reads", ["read", { path: "a.go" }], null], ["content that isn't a file's", ["post", { content: "a" }], null], ["no arguments", ["edit", undefined], null], ["arguments that were cut", ["edit", "{\"path\": \"a"], null],
  ]);
});
