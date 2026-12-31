// The stand-in for a browser that shows the Console's shell (lib/layout.js), for the tests of what the shell, an
// organization's or a repository's frame and their pages do together: the page's elements (dom.js), an address, storage
// and a REST API that the test fills in. It puts them in globalThis as it loads, so a test imports it before the
// Console's modules.
import "./dom.js";

// app is the element the Console draws into.
export const app = document.createElement("div");
document.body.append(app);
document.getElementById = (id) => (id === "app" ? app : null);
const stored = new Map(), windowListeners = [], mediaListeners = [];
let windowWidth = 1440, windowMedia = "screen";
const matches = (query) => query === windowMedia || windowWidth <= Number(/\(max-width: (\d+)px\)/.exec(query)?.[1]);
Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme"), history: { state: null, replaceState() {}, pushState() {} },
  addEventListener: (type, listener, options) => windowListeners.push({ type, listener, signal: options?.signal }),
  removeEventListener: (type, listener) => windowListeners.splice(0, Infinity, ...windowListeners.filter((one) => one.type !== type || one.listener !== listener)),
  matchMedia: (query) => ({ get matches() { return matches(query); }, addEventListener: (type, listener, options) => mediaListeners.push({ query, listener, signal: options?.signal }) }), localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key) },
  // lib/router.js reports page views every 30 seconds, and the timer would keep a test running.
  setInterval: () => 0,
  // MutationObserver hears of the children that the element it observes is given at once, as lib/swap.js needs to show a
  // page as soon as it draws, and of those put in one by one once all are, as in a browser.
  MutationObserver: class {
    constructor(tell) { this.tell = tell; }
    observe(el) {
      this.el = el;
      el.append = (...nodes) => { Object.getPrototypeOf(el).append.call(el, ...nodes); this.tell(); };
      el.insertBefore = (node, next) => { Object.getPrototypeOf(el).insertBefore.call(el, node, next); queueMicrotask(() => Object.hasOwn(el, "insertBefore") && this.tell()); };
    }
    disconnect() { delete this.el.append; delete this.el.insertBefore; }
  },
  ResizeObserver: class { observe() {} disconnect() {} },
  // HTMLTextAreaElement keeps what is written, as lib/codemarks.js reads it.
  HTMLTextAreaElement: class { get value() { return this.text ?? this.defaultValue; } set value(text) { this.text = text; } }, requestAnimationFrame: () => 0, getComputedStyle: () => ({}) });
Object.assign(document.body.constructor.prototype, { setSelectionRange() {}, requestSubmit(submitter = null) { this.dispatchEvent({ type: "submit", submitter, preventDefault() {} }); } });

// tellWindow has the window's listeners hear event.
export const tellWindow = (event) => windowListeners.filter(({ type, signal }) => type === event.type && !signal?.aborted).forEach(({ listener }) => listener(event));

// resizeWindow makes the window width wide, or lays it out for a sheet of paper that is, with media "print", and tells who
// listens to a media query that it now matches, or no longer does.
export function resizeWindow(width, media = "screen") {
  const matched = mediaListeners.filter(({ query }) => matches(query));
  windowWidth = width;
  windowMedia = media;
  mediaListeners.filter((listened) => !listened.signal?.aborted && matches(listened.query) !== matched.includes(listened)).forEach(({ listener }) => listener());
}

// answers are what the API answers at each path, without its version and query; a path that isn't here isn't found.
export const answers = {};
// statuses are the HTTP status of each path that the API refuses or fails to answer, 0 for one that nothing answers, and
// problemCodes the code of the problem it answers there, for a page that tells one refusal from another.
export const statuses = {};
export const problemCodes = {};
// asked are the paths the API was asked for, in order, but for the reads that wait for a change.
export const asked = [];
// sent are the changes the API was asked for, in order, each its method, its path and what it holds.
export const sent = [];
// abandoned are the paths of the reads that their caller gave up before they answered, but for those that wait for a change.
export const abandoned = [];
const holds = new Map(), waits = new Map();

// hold keeps the next readCount reads of path from answering until the function it returns is called. Each answers what
// answers held as it was asked.
export function hold(path, readCount = Infinity) {
  const { promise, resolve } = Promise.withResolvers();
  holds.set(path, { readCount, released: promise });
  return resolve;
}

// change answers the read that waits for path to change, and says whether one did.
export function change(path) {
  const answer = waits.get(path);
  waits.delete(path);
  answer?.();
  return !!answer;
}

globalThis.fetch = async (url, { method = "GET", headers = {}, body: change, signal } = {}) => {
  const path = new URL(url, location.href).pathname.replace(/^\/v1/, "");
  if (method === "GET" && headers["If-None-Match"]) {
    await new Promise((resolve, reject) => {
      waits.set(path, resolve);
      signal.addEventListener("abort", () => { if (waits.get(path) === resolve) waits.delete(path); reject(signal.reason); });
    });
  } else asked.push(path);
  if (method !== "GET") sent.push([method, path, change && JSON.parse(change)]);
  const found = Object.hasOwn(answers, path), body = found ? answers[path] : { title: "Not found" };
  const held = holds.get(path);
  if (held && held.readCount-- > 0) {
    const { promise, reject } = Promise.withResolvers();
    signal?.addEventListener("abort", () => { abandoned.push(path); reject(signal.reason); });
    await Promise.race([held.released, promise]);
  }
  if (Object.hasOwn(statuses, path)) {
    if (!statuses[path]) throw new TypeError("Failed to fetch");
    return { status: statuses[path], ok: false, statusText: "", headers: { get: () => null }, json: async () => ({ title: "Refused", code: problemCodes[path] }) };
  }
  return { status: found ? 200 : 404, ok: found, statusText: "", headers: { get: (name) => (name === "ETag" ? '"1"' : null) }, json: async () => body };
};

// settled answers once what a page does without waiting for the API's next answer is done.
export const settled = () => new Promise((resolve) => setTimeout(resolve));
