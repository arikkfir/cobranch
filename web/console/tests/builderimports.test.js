// Tests of the Console's modules: a module that calls one of the component builders (lib/ui/) imports it, or defines a
// thing of that name itself. A page draws most of its states only now and then, such as a secret just made, so a missing
// import would throw there long after every other check passed. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const assets = new URL("../public/assets/", import.meta.url);

// modulesUnder are the JavaScript modules under dir of the assets, each as its file's URL.
const modulesUnder = (dir) => readdirSync(new URL(dir, assets), { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
  .map((entry) => new URL(entry.name, pathToFileURL(entry.parentPath + "/")));

// builders are the names that the modules of lib/ui/ export.
const builders = new Set(modulesUnder("lib/ui/").flatMap((path) => [...readFileSync(path, "utf8").matchAll(/^export (?:async )?(?:const|function|class) (\w+)/gm)].map(([, name]) => name)));

// code is source without its comments, strings and regular expressions, which name builders without calling them.
const code = (source) => source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
  .replace(/(?<=[=(,:]\s*)\/(?:[^/\\\n]|\\.)+\/[a-z]*/g, "null");

// unknownBuilders are the builders that source calls and neither imports nor defines: as a constant, a function, a
// parameter or a name taken out of an object.
function unknownBuilders(source) {
  const text = code(source);
  const called = new Set([...text.matchAll(/(?<![\w.$])(\w+)\(/g)].map(([, name]) => name).filter((name) => builders.has(name)));
  const imported = new Set([...text.matchAll(/import\s*\{([^}]*)\}/g)].flatMap(([, names]) => names.split(",").map((name) => name.trim().split(/\s+as\s+/).pop())));
  const defined = (name) => new RegExp("(?:const|let|var|function|class)\\s+" + name + "\\b|[({,]\\s*(?:\\w+\\s*:\\s*)?" + name + "\\s*(?:=[^=>][^,)}]*)?[,)}]").test(text);
  return [...called].filter((name) => !imported.has(name) && !defined(name)).sort();
}

test("unknownBuilders", async (t) => {
  const cases = [
    { name: "a builder that is imported", source: `import { card } from "./ui/containers.js";\ncard({});`, want: [] },
    { name: "a builder that is called and not imported", source: `import { card } from "./ui/containers.js";\ncard({}, notice("info"));`, want: ["notice"] },
    { name: "an import under another name", source: `import { card as surface } from "./ui/containers.js";\nsurface({});`, want: [] },
    { name: "a constant, a function and a parameter of a builder's name", source: `const card = () => 1;\nfunction notice() {}\nconst draw = (well, { fact }) => well() + fact();\ncard(); notice();`, want: [] },
    { name: "a method, a comment, a string and a regular expression", source: `// card() draws it\nrows.card(); const words = "call notice() here"; const classes = /^(well|fact(-code)?)$/;`, want: [] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(unknownBuilders(c.source), c.want));
});

test("a module imports each component builder it calls", () => {
  const unknown = modulesUnder("./").flatMap((path) => unknownBuilders(readFileSync(path, "utf8")).map((name) => path.pathname.slice(assets.pathname.length) + ": " + name + "()"));
  assert.deepEqual(unknown, []);
});
