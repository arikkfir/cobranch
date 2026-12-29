// Tests of the colours of a file's lines (lib/codecolours.js): which of their words are comments, strings and keywords in
// the file's language. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { colouredLines } from "../public/assets/lib/codecolours.js";

// marked is each of a file's lines with what is told apart in it in brackets, after the first letter of its kind.
const marked = (name, text) => colouredLines(name, text).map((line) => (typeof line === "string" ? line : line.map((part) => (typeof part === "string" ? part : part.kind[0] + "[" + part.text + "]")).join("")));

test("colouredLines", async (t) => {
  const cases = [
    { name: "Go", file: "a.go", text: 'func f() { return "a // b" } // why', want: ['k[func] f() { k[return] s["a // b"] } c[// why]'] },
    { name: "a comment and a string over several lines, each line by itself", file: "a.go", text: "/* a\n\nb */ x := `c\nd`", want: ["c[/* a]", "", "c[b */] x := s[`c]", "s[d`]"] },
    { name: "a quote that is escaped", file: "a.js", text: String.raw`'it\'s' + "\"" // x`, want: [String.raw`s['it\'s'] + s["\""] c[// x]`] },
    { name: "a rune that is a quote", file: "a.go", text: `if c == '"' || c == '\\'' {`, want: [`k[if] c == s['"'] || c == s['\\''] {`] },
    { name: "a regular expression, whose quotes open nothing", file: "a.js", text: `x.split(/["'/]/) // "y"`, want: [`x.split(/["'/]/) c[// "y"]`] },
    { name: "a division", file: "a.js", text: "a / b / 'c'", want: ["a / b / s['c']"] },
    { name: "a word that holds a keyword, or a property's", file: "a.go", text: "format returned", want: ["format returned"] },
    { name: "YAML, whose words may hold an apostrophe", file: "a.yaml", text: "why: it's on # so\nurl: a#b\nok: 'yes'", want: ["why: it's k[on] c[# so]", "url: a#b", "ok: s['yes']"] },
    { name: "a shell's count of arguments", file: "a.sh", text: 'if [ $# = 0 ]; then echo "none"; fi', want: ['k[if] [ $# = 0 ]; k[then] echo s["none"]; k[fi]'] },
    { name: "SQL, in either case", file: "a.sql", text: "SELECT 'it''s' from t -- all", want: ["k[SELECT] s['it''s'] k[from] t c[-- all]"] },
    { name: "HTML", file: "a.html", text: '<a href="/x">it\'s for</a> <!-- b -->', want: ["k[<a] href=s[\"/x\"]k[>]it's fork[</a]k[>] c[<!-- b -->]"] },
    { name: "a file known by its whole name", file: "Dockerfile", text: "FROM scratch", want: ["k[FROM] scratch"] },
    { name: "a name that every object has", file: "constructor", text: "if", want: ["if"] },
    { name: "a language that isn't known", file: "a.txt", text: 'if "a"', want: ['if "a"'] },
    { name: "a text too long to read meanwhile", file: "a.go", text: "if ".repeat(70_000).trim(), want: ["if ".repeat(70_000).trim()] },
    { name: "a string that nothing closes, and the quotes in it", file: "a.js", text: `x = "a \\"if\\" // b\nif`, want: [`x = "a \\"if\\" // b`, "k[if]"] },
    { name: "Windows' line ends stay", file: "a.go", text: "if\r\nx", want: ["k[if]\r", "x"] },
  ];
  for (const { name, file, text, want } of cases) await t.test(name, () => assert.deepEqual(marked(file, text), want));
});

test("a text of quotes that nothing closes is read at once", async (t) => {
  // Each took ten seconds where every quote in it was read to its line's end.
  const filled = (start, unit) => start + unit.repeat((200_000 - start.length) / unit.length);
  const cases = [
    { name: "a string's", file: "a.go", text: filled('"', '\\"') },
    { name: "a string's of a language whose words hold apostrophes", file: "a.yaml", text: filled("'", "\\'") },
    { name: "a template's", file: "a.js", text: filled("`", "\\`") },
    { name: "a rune's", file: "a.go", text: filled("'", "\\\\") },
    { name: "a regular expression's classes", file: "a.js", text: filled("=", "/[") },
  ];
  for (const { name, file, text } of cases) {
    await t.test(name, () => {
      const start = performance.now();
      assert.deepEqual(colouredLines(file, text), [text]);
      assert.ok(performance.now() - start < 3000, "it took " + Math.round(performance.now() - start) + " ms");
    });
  }
});
