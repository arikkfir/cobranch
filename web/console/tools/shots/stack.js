// The Console's pages on the local stack (dev/stack.sh), as the pictures tool (shots.js) and the check of every page
// (check.js) open them: signed in as a demo user, in Playwright's Chromium, until the page is drawn. STACK_PORT is the
// stack's port, as for dev/stack.sh.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// Not an import, so that a machine that has Playwright on its NODE_PATH, as agents' machines may, needs no other.
export const { chromium } = createRequire(import.meta.url)("playwright");

export const consoleURL = "https://localhost:" + (process.env.STACK_PORT || 8443);
export const schemes = ["light", "dark"];
// pageSets are the pages by set: their paths, the demo user who sees them, or null for a visitor, and with paneOpen, that
// they show with the conversation pane open.
export const pageSets = JSON.parse(readFileSync(join(import.meta.dirname, "pages.json"), "utf8"));
const drawTimeoutMs = 30000;

// pageDrawn runs in the page: whether the Console has drawn it whole. Its main part holds something, the line of a move
// to it is gone (lib/progress.js), no part is busy, hidden until its read answers (lib/reads.js) or MDX that still
// renders (lib/code.js mdxFile, lib/issue.js mdxDescription), and each document it shows in a frame is whole, its
// diagrams drawn (lib/diagrams.js). A busy button is a component's state, which the catalogue holds.
function pageDrawn() {
  const unfinished = '.app-page-progress, [aria-busy="true"]:not(button), iframe[hidden], pre:not([data-diagram]) > code.language-mermaid';
  const whole = (doc) => doc.readyState === "complete" && doc.fonts.status === "loaded" && !doc.querySelector(unfinished)
    && [...doc.querySelectorAll("iframe.document-frame")].every((frame) => whole(frame.contentDocument));
  return Boolean(document.querySelector("#app main")?.childElementCount) && whole(document);
}

// addressOf answers path with an ID in place of its *, since each stack makes its IDs anew: that of the first of its
// kind which the page above it links to, as /orchard/storefront/environments does for /orchard/storefront/environments/*.
async function addressOf(context, path) {
  const [listPath, rest] = path.split("/*");
  if (rest === undefined) return path;
  const page = await context.newPage();
  await page.goto(consoleURL + listPath);
  const href = await page.locator(`a[href^="${listPath}/"]`).first().getAttribute("href");
  await page.close();
  return listPath + "/" + href.slice(listPath.length + 1).split(/[/?#]/)[0] + rest;
}

// open opens the Console's page at path and answers once it is drawn and still two frames later, with no read in
// flight that would draw more of it. A read that waits for a change (waitSeconds, or a stream) says nothing of that.
export async function open(page, path) {
  const address = await addressOf(page.context(), path);
  const reads = new Set();
  page.on("request", (r) => {
    if (!new URL(r.url()).searchParams.has("waitSeconds") && r.headers().accept !== "text/event-stream") reads.add(r);
  });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (r) => reads.delete(r));
  await page.goto(consoleURL + address);
  const deadline = Date.now() + drawTimeoutMs;
  for (let drawnCount = 0; drawnCount < 2;) {
    if (Date.now() > deadline) throw new Error("not drawn within " + drawTimeoutMs / 1000 + " s, reading " + ([...reads].map((r) => r.url()).join(" ") || "nothing"));
    await page.evaluate(() => new Promise((frame) => requestAnimationFrame(frame)));
    drawnCount = reads.size === 0 && await page.evaluate(pageDrawn) ? drawnCount + 1 : 0;
  }
}

// viewerContext answers a browser context for a page's viewer, in which the scheme alone picks the colours: a theme the
// demo user saved would draw light and dark the same. The page itself answers what they saved, not a route of
// Playwright's, which would tell of every request late, some once open has answered. With paneOpen, the viewer left the
// conversation pane open.
export async function viewerContext(browser, { paneOpen = false, ...options }) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: "reduce", ...options });
  if (paneOpen) await context.addInitScript(() => { if (window === top) localStorage.setItem("cobranch.pane", "open"); });
  await context.addInitScript(() => {
    const { fetch } = window;
    window.fetch = (address, options) => String(address).endsWith("/v1/me/preferences") && (options?.method ?? "GET") === "GET"
      ? Promise.resolve(Response.json({ theme: "system", version: 1 })) : fetch(address, options);
  });
  return context;
}

// signIn answers the browser state of the demo user signed in, or of a visitor for null.
export async function signIn(browser, user) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  if (user) {
    const answer = await context.request.get(consoleURL + "/auth/sign-in?user=" + user);
    if (!answer.ok()) throw new Error("signing in as " + user + " answered " + answer.status());
  }
  const state = await context.storageState();
  await context.close();
  return state;
}
