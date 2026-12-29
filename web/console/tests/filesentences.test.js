// Tests of what a file's page says (lib/sentences/files.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { commitNote, fileChanged, fileKind, lineRange, linesLeft } from "../public/assets/lib/sentences/files.js";

test("fileKind", async (t) => {
  const cases = [
    { name: "lines of a language", file: { lineCount: 102, language: "Go" }, want: "102 lines of Go" }, { name: "one line of none", file: { lineCount: 1 }, want: "1 line" },
    { name: "no lines", file: { lineCount: 0, language: "Go" }, want: "Empty" }, { name: "a picture", file: { isPicture: true, size: "2 KiB" }, want: "A picture, 2 KiB" },
    { name: "a link", file: { isLink: true }, want: "A link to another file" }, { name: "what doesn't show", file: { size: "4 MiB" }, want: "4 MiB" }, { name: "a large text", file: { size: "4 MiB", language: "SQL" }, want: "4 MiB of SQL" },
  ];
  for (const { name, file, want } of cases) await t.test(name, () => assert.equal(fileKind(file), want));
});

test("fileChanged", async (t) => {
  const at = new Date(Date.now() - 2 * 3600_000).toISOString(), author = { name: "noa", at };
  const cases = [
    { name: "by a conventional commit", commit: { message: "feat(api)!: rotate keys\n\nWhy", author }, want: "noa: rotate keys." },
    { name: "by one with a title that ends", commit: { message: "Rotate keys!", author }, want: "noa: Rotate keys!" },
    { name: "whose title only looks like a type", commit: { message: "fix:", author }, want: "noa: fix:." },
    { name: "by a principal", commit: { message: "Rotate keys", author: { ...author, principal: { displayName: "Noa Levi" } } }, want: "Noa Levi: Rotate keys." },
  ];
  for (const { name, commit, want } of cases) await t.test(name, () => assert.deepEqual(fileChanged("a.go", commit, "3 lines"), ["a.go changed 2 hours ago.", want]));
  await t.test("without a commit known", () => assert.deepEqual(fileChanged("a.go", undefined, "3 lines of Go"), ["a.go.", "3 lines of Go."]));
});

test("commitNote", async (t) => {
  const cases = [
    { name: "nothing to say", stands: {}, want: ["", ""] }, { name: "the first", stands: { isFirst: true }, want: [", where the file began", "Where the file began"] },
    { name: "one replaced since", stands: { isReplaced: true }, want: [". Its lines were replaced since", "Its lines were replaced since"] },
    { name: "the first, replaced since", stands: { isFirst: true, isReplaced: true }, want: [", where the file began. Its lines were replaced since", "Where the file began. Its lines were replaced since"] },
  ];
  for (const { name, stands, want } of cases) await t.test(name + ", after a branch and alone", () => assert.deepEqual([commitNote(stands, true), commitNote(stands, false)], want));
});

test("lineRange and linesLeft", () => {
  assert.deepEqual([[3, 3], [3, 5]].map(lineRange), ["line 3", "lines 3 to 5"]);
  assert.deepEqual([0, 1, 3].map(linesLeft), ["None of its lines are left", "1 line came with it", "3 lines came with it"]);
});
