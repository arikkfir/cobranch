// Takes pictures of the Console's pages on the local stack (dev/stack.sh), light and dark, and lays each page's out on
// one sheet: its Figma screen, before a change and after it (../README.md, "Pictures of the pages").
//
//   node web/console/tools/shots/shots.js before|after|sheet <set> [--width 1440] [--height 900]
//
// A set, of pages.json, names pages and the demo user who sees them. sheet takes no pictures, and lays out those there
// are. STACK_PORT is the stack's port, as for dev/stack.sh.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium, open, pageSets, schemes, signIn, viewerContext } from "./stack.js";

const kinds = ["figma", "before", "after"];

// shoot takes the picture of path into file, in a browser context of its own, so that no picture depends on another. A
// page that fails leaves no file, so that no sheet shows an earlier run's picture as this one's. viewer is who sees the
// page and how (viewerContext).
async function shoot(browser, viewer, path, file) {
  rmSync(file, { force: true });
  const context = await viewerContext(browser, viewer);
  try {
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
const viewport = { width: Number(values.width), height: Number(values.height) };
const validViewport = Object.values(viewport).every((side) => Number.isInteger(side) && side > 0);
if (!["before", "after", "sheet"].includes(step) || !Object.hasOwn(pageSets, setName) || !validViewport) {
  console.error("usage: shots.js before|after|sheet " + Object.keys(pageSets).join("|") + " [--width 1440] [--height 900]");
  process.exit(2);
}
const { user, paneOpen, paths } = pageSets[setName];
const directory = join(import.meta.dirname, "pictures", setName);
mkdirSync(directory, { recursive: true });

const browser = await chromium.launch();
try {
  const storageState = step === "sheet" ? null : await signIn(browser, user);
  for (const path of paths) {
    const name = (path.replace("*", "id").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root") + `-${viewport.width}x${viewport.height}`;
    const pictureOf = (scheme, kind) => join(directory, `${name}-${scheme}-${kind}.png`);
    for (const scheme of step === "sheet" ? [] : schemes) {
      try {
        await shoot(browser, { storageState, viewport, colorScheme: scheme, paneOpen }, path, pictureOf(scheme, step));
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
