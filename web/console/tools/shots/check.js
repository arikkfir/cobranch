// Opens every page of the Console on the local stack (dev/stack.sh), light and dark, and fails when one logs an error,
// lacks a landmark, draws without styles it should have, or holds more requests open than its budget (../README.md, "The
// check of every page").
//
//   node web/console/tools/shots/check.js
//
// STACK_PORT is the stack's port, as for dev/stack.sh.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { exceptions, limitOf, shellLimit } from "./budget.js";
import { chromium, consoleURL, open, pageSets, schemes, signIn, viewerContext } from "./stack.js";

const openPagesCount = 4;
// After this many pages that don't draw, each of which takes as long as open waits, the others would tell nothing new.
const undrawnPagesLimit = 8;

// A page in the shell that follows nothing, so that every request it holds open is the shell's: that of the one
// organization its viewer is in, as each demo user is.
const shellPath = "/help";

// The pages drawn outside the Console's shell, whose main part is their one landmark.
const pathsOutsideShell = ["/authorize", "/new", "/sign-in"];

// For a document the Console draws in a frame: its elements, each with a property that only the Console's styles set. A
// frame gets the rules of the classes the Console names (lib/ui/document.js documentRules), so a class renamed in one place
// leaves its element with the browser's own look, and logs nothing.
const styledElements = {
  "/acme/website/blob/main/README.md": { h1: "font-size", pre: "background-color", td: "padding-right", blockquote: "padding-left" },
  "/acme/website/blob/main/docs/brand.mdx": { "[role=note]": "background-color", section: "background-color", "ol > li": "counter-increment", "[role=tab]": "cursor" },
};

// modulePaths are the paths of the Console's page modules, which it finds by their files' names (lib/assets.js), so that
// a new page is checked with no line in pages.json. Those of pages/ itself are in pages.json: the router names most of
// them (lib/router.js).
const modulePaths = Object.entries({ org: "/acme", repo: "/acme/website" }).flatMap(([directory, parentPath]) =>
  readdirSync(join(import.meta.dirname, "../../public/assets/pages", directory), { recursive: true })
    .filter((file) => file.endsWith(".js")).map((file) => `${parentPath}/${file.slice(0, -".js".length)}`.replace(/\/index$/, "")));

// movedPaths are the modules' paths that lead to another page, each with that page's: one that moved, or one of something,
// such as a commit, which its path alone doesn't name. pages.json opens the pages of something that the demo data has: an
// agent's by its username, a task's and an archived branch's by their numbers. * is an ID, which each stack makes anew.
const movedPaths = {
  "/@builder": "/orchard/agents/*",
  "/acme/api-keys": "/acme/settings/api-keys",
  "/acme/members": "/acme/settings/members",
  "/acme/roles": "/acme/settings/roles",
  "/acme/secrets": "/acme/settings/secrets",
  "/acme/tasks": "/acme/agents",
  "/acme/website/access": "/acme/website/settings/access",
  "/acme/website/archived": "/acme/website",
  "/acme/website/blob": "/acme/website",
  "/acme/website/changes": "/acme/website",
  "/acme/website/commit": "/acme/website",
  "/acme/website/secrets": "/acme/website/settings/secrets",
  "/orchard/storefront/6": "/orchard/storefront/archived/*",
  "/orchard/tasks/9": "/orchard/agents/*/tasks/9",
};

// withoutShell is paths, those of the requests a page and its shell hold open, without the shell's: each of these once,
// since a page may follow a list that the shell follows too.
function withoutShell(paths, shellPaths) {
  const left = [...paths];
  for (const path of shellPaths) if (left.includes(path)) left.splice(left.indexOf(path), 1);
  return left;
}

// unstyledElements runs in the page: those of its first document's elements that are missing, or whose property is as the
// browser itself would have it.
function unstyledElements(properties) {
  const doc = document.querySelector("iframe.document-frame")?.contentDocument;
  return Object.entries(properties).filter(([selector, property]) => {
    const element = doc?.querySelector(selector);
    if (!element) return true;
    const value = doc.defaultView.getComputedStyle(element)[property];
    element.style.setProperty(property, "revert");
    return doc.defaultView.getComputedStyle(element)[property] === value;
  }).map(([selector]) => selector);
}

// withoutIDs is path with a * for each ID in it, which a stack may make anew.
const withoutIDs = (path) => path.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "*");

// styleVariables runs in the page: the custom properties that it and the documents in its frames define, and those they
// use without a fallback, each with where. One with no value isn't defined: a frame gets every token its style names
// (lib/ui/document.js tokens), empty when the Console has none of that name. It reads the styles as they are written, since
// a rule's cssText leaves out the var() of a shorthand that a later property of the rule overrides in part.
async function styleVariables() {
  const definedNames = [], uses = [];
  const read = async (doc) => {
    const styles = await Promise.all([...doc.styleSheets].map(async ({ href, ownerNode }) => href
      ? [href, await (await fetch(href, { cache: "force-cache" })).text()] : ["a document's style", ownerNode.textContent]));
    for (const element of doc.querySelectorAll("[style]")) styles.push(["a style attribute", element.getAttribute("style")]);
    for (const [source, css] of styles) {
      const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
      for (const [, name] of rules.matchAll(/(?<![\w-])(--[\w-]+)\s*:\s*[^\s;}]/g)) definedNames.push(name);
      for (const [, name] of rules.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) uses.push([name, source]);
    }
    for (const frame of doc.querySelectorAll("iframe.document-frame")) await read(frame.contentDocument);
  };
  await read(document);
  return { definedNames, uses };
}

// check opens a page in a browser context of its own, so that none depends on another, and answers whether it drew, how
// many requests it holds open besides those at shellPaths, its problems and its styles' variables.
async function check(browser, { user, storageState, path, colorScheme, paneOpen, shellPaths }) {
  const context = await viewerContext(browser, { storageState, colorScheme, paneOpen });
  const problems = [];
  let drawn = false, held = "", variables = { definedNames: [], uses: [] };
  try {
    // As after its last try: a page whose modules or stylesheets fail says so at once, rather than load again (index.html).
    await context.addInitScript(() => { if (window === top) sessionStorage.setItem("cobranch.console.tries", "3"); });
    const page = await context.newPage();
    page.on("pageerror", (err) => problems.push(err.message));
    page.on("console", (message) => {
      const { url } = message.location();
      // The Console asks who a visitor is, and the browser logs that it got no answer.
      if (message.type() === "error" && !(user === null && url === consoleURL + "/api/v1/me")) problems.push(`${message.text()} ${url}`);
    });
    const paths = withoutShell(await open(page, path), shellPaths);
    drawn = true;
    const shownPath = withoutIDs(page.url().slice(consoleURL.length));
    if (shownPath !== withoutIDs(movedPaths[path] ?? path)) problems.push("showed " + page.url());
    const conversationShown = await page.getByRole("complementary", { name: "Conversation" }).isVisible();
    held = `holds ${paths.length}` + (conversationShown ? " with its conversation" : "");
    const limit = limitOf(shownPath.split("#")[0], conversationShown, paths.length);
    if (paths.length > limit) problems.push(`${held}, over its budget of ${limit}: ${paths.join(" ")}`);
    const missingRoles = [];
    for (const role of pathsOutsideShell.includes(path) ? ["main"] : ["banner", "navigation", "main"]) {
      if (await page.getByRole(role).count() === 0) missingRoles.push(role);
    }
    if (missingRoles.length) problems.push(`no landmark ${missingRoles.join(" or ")}, on a page that reads ${JSON.stringify((await page.innerText("body")).slice(0, 100))}`);
    const { hash } = new URL(page.url());
    if (hash.startsWith("#message-") && !await page.locator(hash).isVisible()) problems.push("the linked message doesn't show");
    if (styledElements[path]) problems.push(...(await page.evaluate(unstyledElements, styledElements[path])).map((selector) => `its document draws no styled ${selector}`));
    variables = await page.evaluate(styleVariables);
  } catch (err) {
    problems.push(err.message);
  } finally {
    await context.close();
  }
  return { drawn, held, problems, variables };
}

const pages = Object.values(pageSets).flatMap(({ user, paneOpen, paths }) => paths.map((path) => ({ user, paneOpen, path })));
pages.push(...modulePaths.filter((path) => !pages.some((page) => page.user === "owner" && page.path === path)).map((path) => ({ user: "owner", path })));

const started = Date.now();
const definedNames = new Set(), sourceByUsedName = new Map();
let openedCount = 0, undrawnCount = 0, problemCount = 0;
const browser = await chromium.launch();
try {
  const viewers = new Map();
  for (const user of new Set(pages.map((page) => page.user))) {
    const storageState = await signIn(browser, user);
    const context = await viewerContext(browser, { storageState });
    const shellPaths = await open(await context.newPage(), shellPath);
    await context.close();
    viewers.set(user, { storageState, shellPaths });
    console.log(`The shell, ${user ?? "visitor"}: holds ${shellPaths.length}`);
    if (shellPaths.length <= shellLimit) continue;
    problemCount++;
    console.log(`  PROBLEM: over its budget of ${shellLimit}: ${shellPaths.join(" ")}`);
  }
  const views = pages.flatMap((page) => schemes.map((colorScheme) => ({ ...page, ...viewers.get(page.user), colorScheme })));
  const viewsLeft = views.values(); // one iterator, from which each open page takes the next view
  await Promise.all(Array.from({ length: openPagesCount }, async () => {
    for (const view of viewsLeft) {
      if (undrawnCount >= undrawnPagesLimit) break;
      const { drawn, held, problems, variables } = await check(browser, view);
      openedCount++;
      if (!drawn) undrawnCount++;
      variables.definedNames.forEach((name) => definedNames.add(name));
      variables.uses.forEach(([name, source]) => sourceByUsedName.set(name, source));
      problemCount += problems.length;
      console.log([`${view.path}, ${view.user ?? "visitor"}, ${view.colorScheme}: ${held || "not drawn"}`, ...problems].join("\n  PROBLEM: "));
    }
  }));
  if (openedCount < views.length) {
    console.log(`Stopped after ${undrawnCount} pages that didn't draw`);
  } else {
    // Over all the pages, since every page has the rules of parts that only another draws, and with them defines.
    for (const [name, source] of sourceByUsedName) {
      if (definedNames.has(name)) continue;
      problemCount++;
      console.log(`PROBLEM: nothing defines ${name}, which ${source} uses`);
    }
    for (const { addresses, conversationShown, limit, mostHeldCount } of exceptions) {
      if (mostHeldCount < limit) console.log(`${addresses}${conversationShown ? " with its conversation" : ""} may hold ${limit} and held ${mostHeldCount} at most: lower its number in the design`);
    }
  }
  console.log(`Opened ${openedCount} of ${views.length} pages in ${Math.round((Date.now() - started) / 1000)} s: ${problemCount} problems`);
} finally {
  await browser.close();
}
if (problemCount) process.exitCode = 1;
