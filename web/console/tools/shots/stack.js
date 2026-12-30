// The Console's pages on the local stack (dev/stack.sh), as the pictures tool (shots.js) and the check of every page
// (check.js) open them: signed in as a demo user, in Playwright's Chromium, until the page is drawn. STACK_PORT is the
// stack's port, as for dev/stack.sh.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { connect } from "node:tls";

// Not an import, so that a machine that has Playwright on its NODE_PATH, as agents' machines may, needs no other.
export const { chromium } = createRequire(import.meta.url)("playwright");

export const consoleURL = "https://localhost:" + (process.env.STACK_PORT || 8443);
export const schemes = ["light", "dark"];
// pageSets are the pages by set: their paths, and the demo user who sees them, or null for a visitor.
export const pageSets = JSON.parse(readFileSync(join(import.meta.dirname, "pages.json"), "utf8"));
const drawTimeoutMs = 30000;

// pageDrawn runs in the page: whether the Console has drawn it whole, a turn from now. Its main part holds something, the
// line of a move to it is gone (lib/progress.js), no part is busy, hidden until its read answers (lib/reads.js) or MDX
// that still renders (lib/code.js mdxFile, lib/issue.js mdxDescription), and each document it shows in a frame is whole,
// its diagrams drawn (lib/diagrams.js). A busy button or card is a component's state, which the catalogue holds. A turn is a
// frame, then a timer: a page starts to follow what it drew in a timer of its own (lib/live.js followLists), which was
// set before this one and so runs before it.
async function pageDrawn() {
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  const unfinished = '.app-page-progress, [aria-busy="true"]:not(button, article), iframe[hidden], pre:not([data-diagram]) > code.language-mermaid';
  const whole = (doc) => doc.readyState === "complete" && doc.fonts.status === "loaded" && !doc.querySelector(unfinished)
    && [...doc.querySelectorAll("iframe.document-frame")].every((frame) => whole(frame.contentDocument));
  return Boolean(document.querySelector("#app main")?.childElementCount) && whole(document);
}

// isHeld is whether request r is one a page holds open: a read that waits for a change (waitSeconds), or a stream.
const isHeld = (r) => new URL(r.url()).searchParams.has("waitSeconds") || r.headers().accept === "text/event-stream";

// apiPathOf is the REST API's path that request r asks for, as a person reads it.
function apiPathOf(r) {
  const url = new URL(r.url());
  url.searchParams.delete("waitSeconds");
  return decodeURIComponent(url.pathname.replace(/^\/api\/v1/, "") + url.search);
}

// idPattern is what an ID looks like, as a regular expression has it.
export const idPattern = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

// addressOf answers path with an ID in place of its *, since each stack makes its IDs anew: that of the first of its
// kind which the page above it links to, as /orchard/storefront/environments does for /orchard/storefront/environments/*.
// That page opens in a context of its own, for the viewer of context, which then still has seen no page.
async function addressOf(context, path) {
  const [listPath, rest] = path.split("/*");
  if (rest === undefined) return path;
  const listContext = await viewerContext(context.browser(), { storageState: await context.storageState() });
  try {
    const page = await listContext.newPage();
    await page.goto(consoleURL + listPath);
    const id = await page.waitForFunction((pattern) => [...document.links].map((link) => link.pathname.match(pattern)?.[1]).find(Boolean), `^${listPath}/(${idPattern})`);
    return listPath + "/" + await id.jsonValue() + rest;
  } finally {
    await listContext.close();
  }
}

// open opens the Console's page at path, waits until it is drawn and still, and answers heldPaths, which waits for that
// anew, as after a key that changed the page, and answers the API's paths of the requests that the page holds open.
// Still is that for two turns no read that would draw more of it is in flight, and no request started or ended: the
// requests held at that moment are all that the page holds (docs/cobranch/designs/flow.mdx, "Held requests").
export async function open(page, path) {
  const address = await addressOf(page.context(), path);
  const reads = new Set(), held = new Set();
  let requestEventCount = 0, lastRequest; // how many times a request started or ended, and the last to start
  page.on("request", (r) => {
    (isHeld(r) ? held : reads).add(r);
    requestEventCount++;
    lastRequest = r;
  });
  for (const end of ["requestfinished", "requestfailed"]) {
    page.on(end, (r) => {
      reads.delete(r);
      held.delete(r);
      requestEventCount++;
    });
  }
  const heldPaths = async () => {
    const deadline = Date.now() + drawTimeoutMs;
    for (let stillCount = 0; stillCount < 2;) {
      if (Date.now() > deadline) throw new Error(`not drawn within ${drawTimeoutMs / 1000} s, reading ${[...reads].map(apiPathOf).join(" ") || "nothing"}, last asked for ${apiPathOf(lastRequest)}`);
      const countBefore = requestEventCount;
      const drawn = await page.evaluate(pageDrawn);
      stillCount = drawn && reads.size === 0 && requestEventCount === countBefore ? stillCount + 1 : 0;
    }
    return [...held].map(apiPathOf);
  };
  await page.goto(consoleURL + address);
  await heldPaths();
  return heldPaths;
}

// viewerContext answers a browser context for a page's viewer, in which the scheme alone picks the colours: a theme the
// demo user saved would draw light and dark the same. The page itself answers what they saved, not a route of
// Playwright's, which would tell of every request late, some once open has answered. The page takes the window's whole
// width, as on a system whose scrollbars lie over it: this browser draws none, and still keeps the gutter that a page
// reserves for one.
export async function viewerContext(browser, options) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: "reduce", ...options });
  await context.addInitScript(() => {
    const style = new CSSStyleSheet();
    style.replaceSync("html { scrollbar-gutter: auto !important; }");
    document.adoptedStyleSheets.push(style);
  });
  await context.addInitScript(() => {
    const { fetch } = window;
    window.fetch = (address, options) => String(address).endsWith("/v1/me/preferences") && (options?.method ?? "GET") === "GET"
      ? Promise.resolve(Response.json({ theme: "system", version: 1 })) : fetch(address, options);
  });
  return context;
}

// certificateKeyHash is the hash of the key in the certificate that the stack signs itself, by which Chromium trusts it
// (--ignore-certificate-errors-spki-list). Where a context ignores the certificate's errors instead, Chromium keeps no
// file it loaded.
export async function certificateKeyHash() {
  const { hostname, port } = new URL(consoleURL);
  const socket = connect({ host: hostname, port, servername: hostname, rejectUnauthorized: false });
  await once(socket, "secureConnect");
  const key = socket.getPeerX509Certificate().publicKey.export({ type: "spki", format: "der" });
  socket.destroy();
  return createHash("sha256").update(key).digest("base64");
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
