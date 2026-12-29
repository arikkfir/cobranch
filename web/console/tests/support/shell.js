// The stand-in for a browser that shows the Console's shell (lib/layout.js), for the tests of what the shell, an
// organization's or a repository's frame and their pages do together: the page's elements (dom.js), an address, storage
// and a REST API that the test fills in. It puts them in globalThis as it loads, so a test imports it before the
// Console's modules.
import "./dom.js";

// app is the element the Console draws into.
export const app = document.createElement("div");
document.body.append(app);
Object.assign(document, { getElementById: (id) => (id === "app" ? app : null), querySelector: (selector) => document.body.querySelector(selector), querySelectorAll: (selector) => document.body.querySelectorAll(selector) });
const stored = new Map();
Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme"), history: { state: null, replaceState() {}, pushState() {} }, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
  MutationObserver: class { observe() {} disconnect() {} },
  // lib/router.js reports page views every 30 seconds, and the timer would keep a test running.
  setInterval: () => 0 });

// answers are what the API answers at each path, without its version and query; a path that isn't here isn't found.
export const answers = {};
const holds = new Map();

// hold keeps the reads of path from answering until the function it returns is called. Each answers what answers held as
// it was asked.
export function hold(path) {
  const { promise, resolve } = Promise.withResolvers();
  holds.set(path, promise);
  return resolve;
}

globalThis.fetch = async (url) => {
  const path = new URL(url, location.href).pathname.replace(/^\/v1/, "");
  const found = Object.hasOwn(answers, path), body = found ? answers[path] : { title: "Not found" };
  await holds.get(path);
  return { status: found ? 200 : 404, ok: found, statusText: "", headers: { get: () => null }, json: async () => body };
};

// settled answers once what a page does without waiting for the API's next answer is done.
export const settled = () => new Promise((resolve) => setTimeout(resolve));
