// Tests of what a load of the Console asks for: index.html names the files of every directory of modules and
// stylesheets under assets/, and lib/assets.js links every stylesheet among them. A module of a directory left out would
// load late, and a stylesheet never, and nothing else would say so. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";
import { load } from "../public/assets/lib/assets.js";

const publicDir = new URL("../public/", import.meta.url);

// framesOnly are the directories the page leaves to the frames that draw a diagram or an MDX page: the frames' own
// files, and the outside packages, which only a build puts there.
const framesOnly = /^(frames|vendor)\//;

// filesByDir are the files on disk by their directory under assets/, "" for its own, as index.html hands them to load.
const filesByDir = {};
for (const path of readdirSync(new URL("assets/", publicDir), { recursive: true })) {
  const [, dir, file] = /^(.*\/)?([^/]+\.\w+)$/.exec(path) || [];
  if (file && !framesOnly.test(path)) (filesByDir[dir || ""] ||= []).push(file);
}

test("index.html names the files of every directory under assets/", () => {
  const named = [...readFileSync(new URL("index.html", publicDir), "utf8").matchAll(/"([^"]*)" \(listFiles "\/assets([^"]*)"\)/g)];
  for (const [, dir, listed] of named) assert.equal(listed, (dir && "/" + dir).replace(/\/$/, ""), "the files under the name " + JSON.stringify(dir));
  assert.deepEqual(named.map(([, dir]) => dir).sort(), Object.keys(filesByDir).sort());
});

test("load links every stylesheet under assets/, the shared ones first", async () => {
  const sheetsByDir = Object.fromEntries(Object.entries(filesByDir).map(([dir, files]) => [dir, files.filter((f) => f.endsWith(".css"))]));
  const loading = load(sheetsByDir);
  const links = document.head.children;
  for (const link of links) link.dispatchEvent({ type: "load" });
  await loading;
  const linked = links.map((link) => link.getAttribute("href").slice(new URL("assets/", publicDir).href.length));
  const components = sheetsByDir["ui/"].map((f) => "ui/" + f).sort();
  assert.deepEqual(linked.slice(0, 4 + components.length), ["fonts.css", "tokens.css", "console.css", "components.css", ...components]);
  assert.deepEqual([...linked].sort(), Object.entries(sheetsByDir).flatMap(([dir, files]) => files.map((f) => dir + f)).sort());
});
