// Takes pictures of the Console's pages on the local stack (dev/stack.sh), light and dark, and lays each page's out on
// one sheet: its Figma screen, before a change and after it (../README.md, "Pictures of the pages").
//
//   node web/console/tools/shots/shots.js before|after|sheet <set> [--width 1440] [--height 900]
//
// A set, of pages.json, names pages and the demo user who sees them. sheet takes no pictures, and lays out those there
// are. STACK_PORT is the stack's port, as for dev/stack.sh.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parseArgs } from "node:util";

// Not an import, so that a machine that has Playwright on its NODE_PATH, as agents' machines may, needs no other.
const { chromium } = createRequire(import.meta.url)("playwright");

const consoleURL = "https://localhost:" + (process.env.STACK_PORT || 8443);
const drawTimeoutMs = 30000;
const schemes = ["light", "dark"];
const kinds = ["figma", "before", "after"];

// pageDrawn runs in the page: whether the Console has drawn it whole. Its main part holds something, the line of a move
// to it is gone (lib/progress.js), no part is hidden until its read answers (lib/reads.js), no MDX renders
// (lib/mdx.js), and each document it shows in a frame is whole, its diagrams drawn (lib/diagrams.js).
function pageDrawn() {
  const unfinished = '.app-page-progress, [aria-busy="true"], iframe[hidden], pre:not([data-diagram]) > code.language-mermaid';
  const whole = (doc) => doc.readyState === "complete" && doc.fonts.status === "loaded" && !doc.querySelector(unfinished)
    && [...doc.querySelectorAll("iframe.markdown")].every((frame) => whole(frame.contentDocument));
  return Boolean(document.querySelector("#app main")?.childElementCount) && whole(document);
}

// open opens the Console's page at path and answers once it is drawn and still two frames later, with no read in
// flight that would draw more of it. A read that waits for a change (waitSeconds, or a stream) says nothing of that.
async function open(page, path) {
  const reads = new Set();
  page.on("request", (r) => {
    if (!new URL(r.url()).searchParams.has("waitSeconds") && r.headers().accept !== "text/event-stream") reads.add(r);
  });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (r) => reads.delete(r));
  await page.goto(consoleURL + path);
  const deadline = Date.now() + drawTimeoutMs;
  for (let drawnCount = 0; drawnCount < 2;) {
    if (Date.now() > deadline) throw new Error("not drawn within " + drawTimeoutMs / 1000 + " s, reading " + ([...reads].map((r) => r.url()).join(" ") || "nothing"));
    await page.evaluate(() => new Promise((frame) => requestAnimationFrame(frame)));
    drawnCount = reads.size === 0 && await page.evaluate(pageDrawn) ? drawnCount + 1 : 0;
  }
}

// signIn answers the browser state of the demo user signed in, or of a visitor for null.
async function signIn(browser, user) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  if (user) {
    const answer = await context.request.get(consoleURL + "/auth/sign-in?user=" + user);
    if (!answer.ok()) throw new Error("signing in as " + user + " answered " + answer.status());
  }
  const state = await context.storageState();
  await context.close();
  return state;
}

// shoot takes the picture of path into file, in a browser context of its own, so that no picture depends on another. A
// page that fails leaves no file, so that no sheet shows an earlier run's picture as this one's.
async function shoot(browser, storageState, viewport, colorScheme, path, file) {
  rmSync(file, { force: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: "reduce", storageState, viewport, colorScheme });
  try {
    // The scheme alone picks the colours: a theme the demo user saved would draw both rows the same.
    await context.route("**/v1/me/preferences", (route) => route.request().method() === "GET" ? route.fulfill({ json: { theme: "system", version: 1 } }) : route.continue());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await open(page, path);
    if (errors.length) throw new Error(errors.join("; "));
    await page.screenshot({ path: file, animations: "disabled" });
  } finally {
    await context.close();
  }
}

// layOut writes sheet: a column for each kind of picture and a row for each scheme, every picture at full size.
async function layOut(browser, width, pictureOf, sheet) {
  const page = await browser.newPage({ viewport: { width: (width + 24) * kinds.length + 24, height: 600 } });
  const cell = (file) => existsSync(file) ? `<img src="data:image/png;base64,${readFileSync(file, "base64")}">` : "<p>No picture yet</p>";
  await page.setContent(`<style>
      body { margin: 24px; display: grid; grid-template-columns: repeat(${kinds.length}, ${width}px); gap: 24px; background: #888; font: 24px sans-serif; color: #fff }
      h1, p { margin: 0; font: inherit } img { width: 100%; display: block }
    </style>` + kinds.map((kind) => `<h1>${kind}</h1>`).join("") + schemes.flatMap((scheme) => kinds.map((kind) => `<div>${cell(pictureOf(scheme, kind))}</div>`)).join(""));
  await page.screenshot({ path: sheet, fullPage: true });
  await page.close();
}

const { values, positionals: [step, setName] } = parseArgs({ allowPositionals: true, options: {
  width: { type: "string", default: "1440" }, height: { type: "string", default: "900" },
} });
const sets = JSON.parse(readFileSync(join(import.meta.dirname, "pages.json"), "utf8"));
const viewport = { width: Number(values.width), height: Number(values.height) };
const validViewport = Object.values(viewport).every((side) => Number.isInteger(side) && side > 0);
if (!["before", "after", "sheet"].includes(step) || !Object.hasOwn(sets, setName) || !validViewport) {
  console.error("usage: shots.js before|after|sheet " + Object.keys(sets).join("|") + " [--width 1440] [--height 900]");
  process.exit(2);
}
const { user, paths } = sets[setName];
const directory = join(import.meta.dirname, "pictures", setName);
mkdirSync(directory, { recursive: true });

const browser = await chromium.launch();
try {
  const storageState = step === "sheet" ? null : await signIn(browser, user);
  for (const path of paths) {
    const name = (path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root") + `-${viewport.width}x${viewport.height}`;
    const pictureOf = (scheme, kind) => join(directory, `${name}-${scheme}-${kind}.png`);
    for (const scheme of step === "sheet" ? [] : schemes) {
      try {
        await shoot(browser, storageState, viewport, scheme, path, pictureOf(scheme, step));
      } catch (err) {
        console.error(`${path}, ${scheme}: ${err.message}`);
        process.exitCode = 1;
      }
    }
    const sheet = join(directory, name + ".png");
    await layOut(browser, viewport.width, pictureOf, sheet);
    console.log(sheet);
  }
} finally {
  await browser.close();
}
