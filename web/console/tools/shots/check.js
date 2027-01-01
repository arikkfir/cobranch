// Opens every page of the Console on the local stack (dev/stack.sh), light and then dark, and fails when one logs an error,
// lacks a landmark, draws without styles it should have, scrolls sideways, shows the shell of another width, holds more
// requests open than its budget, or follows a list that can't wait, or when a live log doesn't follow its end
// (../README.md, "The check of every page").
//
//   node web/console/tools/shots/check.js
//
// STACK_PORT is the stack's port, as for dev/stack.sh.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { budgetOf, conversationBudget, exceptions, pathsBesides, shellLimit, splitActivity } from "./budget.js";
import { liveLogProblems, liveLogUser } from "./livelog.js";
import { certificateKeyHash, chromium, consoleURL, idPattern, open, pageSets, schemes, signIn, viewerContext } from "./stack.js";

const openPagesCount = 4;
// After this many pages that don't draw, each of which takes as long as open waits, the others would tell nothing new.
const undrawnPagesLimit = 8;

// A page in the shell that follows nothing, so that every request it holds open is the shell's. The shell shows there
// what it shows on every other page: its viewer's organization, of which a demo user has one, or none.
const shellPath = "/help";
// The keys that open and close the chat with an agent over a page.
const chatKeys = "ControlOrMeta+j";
// The keys that open the palette, on a page of an organization.
const paletteKeys = "ControlOrMeta+k";
// The widths of the window, in pixels, at which no page may scroll sideways, and the shell is the one for them: 1440 and
// 390, which the design draws, 1200, the narrowest with an activity beside the page, 1101, the narrowest with an issue's panel
// beside the list, 1024, 768 and 767, the narrowest that isn't a phone's and the widest that is, and 360, a small phone's.
const windowWidths = [1440, 1200, 1101, 1024, 768, 767, 390, 360];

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
const modulePaths = Object.entries({ org: "/acme", repo: "/acme/website", settings: "/settings" }).flatMap(([directory, parentPath]) =>
  readdirSync(join(import.meta.dirname, "../../public/assets/pages", directory), { recursive: true })
    .filter((file) => file.endsWith(".js")).map((file) => `${parentPath}/${file.slice(0, -".js".length)}`.replace(/\/index$/, "")));

// movedPaths are the modules' paths that lead to another page, each with that page's: one that moved, or one of something,
// such as a commit, which its path alone doesn't name, or New issue's and Labels', which open over the list. pages.json opens the pages of something that the demo data has: an
// agent's by its username, a task's and an archived branch's by their numbers. * is an ID, which each stack makes anew.
const movedPaths = {
  "/@builder": "/orchard/agents/*",
  "/acme/api-keys": "/acme/settings/api-keys",
  "/acme/issues/labels": "/acme/issues",
  "/acme/issues/new": "/acme/issues",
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
  "/orchard/storefront/6?tab=changes": "/orchard/storefront/archived/*?tab=changes",
  "/orchard/storefront/6?tab=environment": "/orchard/storefront/archived/*?tab=environment",
  "/orchard/storefront/6?tab=jobs": "/orchard/storefront/archived/*?tab=jobs",
  "/orchard/tasks/5": "/orchard/agents/*/tasks/5",
  "/orchard/tasks/6": "/orchard/agents/*/tasks/6",
  "/orchard/tasks/9": "/orchard/agents/*/tasks/9",
};

// unstyledElements runs in the page: those of its first document's elements that are missing, or whose property is as the
// browser itself would have it.
function unstyledElements(properties) {
  const doc = document.querySelector("iframe.document-frame")?.contentDocument;
  return Object.entries(properties).filter(([selector, property]) => {
    const element = doc?.querySelector(selector);
    if (!element) return true;
    const value = doc.defaultView.getComputedStyle(element)[property];
    const inlineValue = element.style.getPropertyValue(property);
    element.style.setProperty(property, "revert");
    const browsersValue = doc.defaultView.getComputedStyle(element)[property];
    element.style.setProperty(property, inlineValue);
    return browsersValue === value;
  }).map(([selector]) => selector);
}

// withoutIDs is path with a * for each ID in it, which a stack may make anew.
const withoutIDs = (path) => path.replace(new RegExp(idPattern, "g"), "*");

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

// sidewaysWidth runs in the page: by how many pixels it scrolls sideways, once it is laid out for the window's new width.
const sidewaysWidth = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(() => {
  const { scrollWidth, clientWidth } = document.documentElement;
  resolve(scrollWidth - clientWidth);
})));

// misplacedParts runs in the page: what the shell shows that isn't for the window's width, the island in a phone's, or a
// phone's header and bar in a wider one, which a page's own actions may stand in for, the issue's panel where one of those
// lies over it, and the chat with an agent where the window cuts it.
function misplacedParts(isPhone) {
  const shownBoxes = (selector) => [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter(({ height }) => height);
  const [island, header, bar] = [".app-wide .island", ".app-phone .phone-header", ".app-phone .phone-bar, .app-phone .phone-actions"].map((selector) => shownBoxes(selector)[0]);
  const parts = { island: [island, !isPhone], "phone's header": [header, isPhone], "phone's bar": [bar, isPhone] };
  const problems = !document.querySelector(".app-wide") ? [] : Object.entries(parts).filter(([, [box, isExpected]]) => !box === isExpected).map(([name, [box]]) => `${box ? "shows" : "lacks"} the ${name}`);
  const top = (island ?? header)?.bottom ?? 0, bottom = bar?.top ?? innerHeight;
  return problems.concat(shownBoxes(".issue-side").filter((panel) => panel.top < top || (isPhone && panel.bottom > bottom)).map(() => "has the shell over the issue's panel"),
    shownBoxes(".app-agent-chat > .agent-chat").filter((chat) => chat.top < 0 || chat.left < 0 || chat.right > innerWidth || chat.bottom > innerHeight).map(() => "cuts the chat with an agent"));
}

// shellHoldings answers the API's paths of the requests that the shell on page holds open, as heldPaths does: with its
// menus closed, then with each open, by the name of what opens it, and with the palette open, where the shell has an organization.
async function shellHoldings(page, heldPaths) {
  const holdings = [["its menus closed", await heldPaths()]];
  for (const opener of await page.locator('.app-wide [aria-haspopup="menu"]').all()) {
    await opener.press("ArrowDown");
    holdings.push([`the menu of ${await opener.getAttribute("aria-label") ?? await opener.innerText()} open`, await heldPaths()]);
    await page.keyboard.press("Escape");
  }
  if (!await page.getByRole("banner").getByRole("button", { name: "Search" }).isVisible()) return holdings;
  await page.keyboard.press(paletteKeys);
  await page.getByRole("dialog", { name: "Jump to" }).getByRole("option").first().waitFor();
  holdings.push(["the palette open", await heldPaths()]);
  await page.keyboard.press("Escape");
  return holdings;
}

// noteListsNotWaiting adds to paths the API's paths of the lists that page follows and that don't wait: each a read that
// the API says is unchanged before half the wait it asked for is over, which the page asks again at once, for as long as
// it is open.
function noteListsNotWaiting(page, paths) {
  const startedAt = new Map();
  page.on("request", (request) => startedAt.set(request, Date.now()));
  page.on("response", (response) => {
    const { pathname, searchParams } = new URL(response.url());
    const waitMs = Number(searchParams.get("waitSeconds")) * 1000;
    if (response.status() === 304 && Date.now() - startedAt.get(response.request()) < waitMs / 2) paths.add(pathname);
  });
}

// holdingText says how many requests a page, its activity or the chat over it holds, for a line of the run.
const holdingText = ({ paths, holder }) => (holder ? holder + " holds " : "holds ") + paths.length;

// check opens a page in context, light, and turns it dark once it is drawn. It answers its holdings, none for a page that
// didn't draw, its problems and its styles' variables. The pages opened in context before it leave it the files the
// browser keeps, and nothing they stored. A holding is the API's paths of the requests the
// page holds open besides those at shellPaths, with the budget they come out of: one of the page, one of its
// activity, when it has one, and one of the chat with an agent that opens over it, by their holder's name.
async function check(context, { user, path, shellPaths }) {
  const page = await context.newPage();
  const holdings = [], problems = [], notWaitingPaths = new Set();
  const variables = { definedNames: [], uses: [] };
  try {
    await page.addInitScript(() => {
      if (window !== top) return;
      // Clears what the pages before stored as a document starts with an empty sessionStorage: the page's first, and any
      // it loads after the Console started, which removes the tries set below (index.html).
      if (!sessionStorage.length) localStorage.clear();
      // As after its last try: a page whose modules or stylesheets fail says so at once, rather than load again (index.html).
      sessionStorage.setItem("cobranch.console.tries", "3");
    });
    noteListsNotWaiting(page, notWaitingPaths);
    page.on("pageerror", (err) => problems.push(err.message));
    page.on("console", (message) => {
      const { url } = message.location();
      // The Console asks who a visitor is, and the browser logs that it got no answer.
      if (message.type() === "error" && !(user === null && url === consoleURL + "/api/v1/me")) problems.push(`${message.text()} ${url}`);
    });
    const heldPaths = await open(page, path);
    const shownPath = withoutIDs(page.url().slice(consoleURL.length));
    const holdingNow = async () => {
      const paths = pathsBesides(await heldPaths(), shellPaths);
      return { paths, budget: budgetOf(shownPath.split("#")[0]) };
    };
    holdings.push(await holdingNow());
    if (shownPath !== withoutIDs(movedPaths[path] ?? path)) problems.push("showed " + page.url());
    const missingRoles = [];
    for (const role of pathsOutsideShell.includes(path) ? ["main"] : ["banner", "navigation", "main"]) {
      if (await page.getByRole(role).count() === 0) missingRoles.push(role);
    }
    if (missingRoles.length) problems.push(`no landmark ${missingRoles.join(" or ")}, on a page that reads ${JSON.stringify((await page.innerText("body")).slice(0, 100))}`);
    const { hash } = new URL(page.url());
    if (hash.startsWith("#message-") && !await page.locator(hash).isVisible()) problems.push("the linked message doesn't show");
    for (const colorScheme of schemes) {
      await page.emulateMedia({ colorScheme });
      await heldPaths();
      if (styledElements[path]) problems.push(...(await page.evaluate(unstyledElements, styledElements[path])).map((selector) => `its document draws no styled ${selector}, ${colorScheme}`));
      const { definedNames, uses } = await page.evaluate(styleVariables);
      variables.definedNames.push(...definedNames);
      variables.uses.push(...uses);
    }
    // Last, since everything above is of the page as it opened.
    const [asOpened] = holdings;
    const { activityPaths, pagePaths } = splitActivity(asOpened.paths);
    if (activityPaths.length) holdings.splice(0, 1, { ...asOpened, paths: pagePaths }, { paths: activityPaths, budget: conversationBudget, holder: "its activity" });
    // What follows is of the page under the chat, but on the page of an agent's chats, which it doesn't open over.
    await page.keyboard.press(chatKeys);
    const together = await holdingNow();
    if (await page.locator(".app-agent-chat").getByRole("region", { name: "Chat with an agent" }).isVisible()) holdings.push({ paths: pathsBesides(together.paths, asOpened.paths), budget: conversationBudget, holder: "the chat over it" });
    for (const width of windowWidths) {
      await page.setViewportSize({ width, height: 900 });
      const pixels = await page.evaluate(sidewaysWidth);
      if (pixels > 0) problems.push(`scrolls sideways by ${pixels} px in a window ${width} px wide`);
      problems.push(...(await page.evaluate(misplacedParts, width < 768)).map((problem) => `${problem} in a window ${width} px wide`));
    }
  } catch (err) {
    problems.push(err.message);
  } finally {
    await page.close();
  }
  for (const path of notWaitingPaths) problems.push(`follows ${path}, which answers at once instead of waiting for a change`);
  for (const holding of holdings) {
    if (holding.paths.length > holding.budget.limit) problems.push(`${holdingText(holding)}, over its budget of ${holding.budget.limit}: ${holding.paths.join(" ")}`);
  }
  return { holdings, problems, variables };
}

const pages = Object.values(pageSets).flatMap(({ user, paths }) => paths.map((path) => ({ user, path })));
pages.push(...modulePaths.filter((path) => !pages.some((page) => page.user === "owner" && page.path === path)).map((path) => ({ user: "owner", path })));

const started = Date.now();
const definedNames = new Set(), sourceByUsedName = new Map();
const mostHeldCountByBudget = new Map(); // the most that a page of each budget held
let openedCount = 0, undrawnCount = 0, problemCount = 0;
const browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${await certificateKeyHash()}`] });
try {
  const viewers = new Map();
  for (const user of new Set(pages.map((page) => page.user))) {
    const storageState = await signIn(browser, user);
    const context = await viewerContext(browser, { storageState });
    const shellPage = await context.newPage();
    const heldPaths = await open(shellPage, shellPath);
    // A viewer whom shellPath asks to sign in, as it does a visitor, is shown no shell: nothing of it is taken off a page's count.
    const shellShown = await shellPage.getByRole("banner").count() > 0;
    const holdings = shellShown ? await shellHoldings(shellPage, heldPaths) : [];
    await context.close();
    viewers.set(user, { storageState, shellPaths: holdings[0]?.[1] ?? [] });
    console.log(`The shell, ${user ?? "visitor"}: ` + (shellShown ? holdings.map(([state, paths]) => `holds ${paths.length} with ${state}`).join(", ") : `not measured, since ${shellPath} shows them none`));
    for (const [state, paths] of holdings) {
      if (paths.length <= shellLimit) continue;
      problemCount++;
      console.log(`  PROBLEM: over its budget of ${shellLimit} with ${state}: ${paths.join(" ")}`);
    }
  }
  const liveLogContext = await viewerContext(browser, { storageState: viewers.get(liveLogUser).storageState });
  const logProblems = await liveLogProblems(liveLogContext);
  await liveLogContext.close();
  problemCount += logProblems.length;
  console.log(["A live log", ...logProblems].join("\n  PROBLEM: "));
  const pagesLeft = pages.values(); // one iterator, from which each open page takes the next
  await Promise.all(Array.from({ length: openPagesCount }, async () => {
    const contexts = new Map(); // of this open page alone, by its viewer
    for (const { user, path } of pagesLeft) {
      if (undrawnCount >= undrawnPagesLimit) break;
      const { storageState, shellPaths } = viewers.get(user);
      if (!contexts.has(user)) contexts.set(user, await viewerContext(browser, { storageState, ignoreHTTPSErrors: false }));
      const { holdings, problems, variables } = await check(contexts.get(user), { user, path, shellPaths });
      openedCount++;
      if (!holdings.length) undrawnCount++;
      for (const { budget, paths } of holdings) mostHeldCountByBudget.set(budget, Math.max(mostHeldCountByBudget.get(budget) ?? 0, paths.length));
      variables.definedNames.forEach((name) => definedNames.add(name));
      variables.uses.forEach(([name, source]) => sourceByUsedName.set(name, source));
      problemCount += problems.length;
      console.log([`${path}, ${user ?? "visitor"}: ${holdings.map(holdingText).join(", ") || "not drawn"}`, ...problems].join("\n  PROBLEM: "));
    }
  }));
  if (openedCount < pages.length) {
    console.log(`Stopped after ${undrawnCount} pages that didn't draw`);
  } else {
    // Over all the pages, since every page has the rules of parts that only another draws, and with them defines.
    for (const [name, source] of sourceByUsedName) {
      if (definedNames.has(name)) continue;
      problemCount++;
      console.log(`PROBLEM: nothing defines ${name}, which ${source} uses`);
    }
    for (const budget of exceptions) {
      const mostHeldCount = mostHeldCountByBudget.get(budget);
      if (mostHeldCount === undefined) {
        problemCount++;
        console.log(`PROBLEM: the design gives ${budget.address} a budget of ${budget.limit}, and no page opened is at that address`);
      } else if (mostHeldCount < budget.limit) console.log(`${budget.address} held ${mostHeldCount} at most, where the design gives it ${budget.limit}`);
    }
  }
  console.log(`Opened ${openedCount} of ${pages.length} pages in ${Math.round((Date.now() - started) / 1000)} s: ${problemCount} problems`);
} finally {
  await browser.close();
}
if (problemCount) process.exitCode = 1;
