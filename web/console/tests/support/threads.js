// A conversation's threads on the stand-in page (./dom.js), as lib/chat.js threadBoard draws them, for the tests of what
// they show: api holds what the API answers and the changes it was sent, and boardOf draws threads in a conversation.
import "./dom.js";

Object.assign(globalThis, { window: globalThis, location: { href: "http://console.test/", pathname: "/", search: "", hash: "" }, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0, requestAnimationFrame: () => 0, getComputedStyle: () => ({}), IntersectionObserver: class { observe() {} disconnect() {} },
  HTMLTextAreaElement: class { get value() { return this.text || ""; } set value(text) { this.text = text; } setRangeText() {} } });
Object.assign(document, { hidden: false, createTextNode: (text) => text });

// api is what the API answers: the organization's agents, the task that a message asked for, the artifact that one brought,
// the work of an issue's agent and the thread, each as it is now, and what each change it is sent makes, one after the other.
export const api = { agents: [], task: null, artifact: null, drive: null, thread: null, changed: [] };
const answer = (json, status = 200, tag = null) => Promise.resolve({ status, ok: status < 400, headers: { get: (name) => (name === "ETag" ? tag : null) }, json: async () => json });
globalThis.fetch = (url, { method = "GET" } = {}) => {
  if (method !== "GET") return answer(api.changed.shift());
  if (url.endsWith("/chat")) return answer({ detail: "Not found." }, 404); // the board draws threads; none is read here
  if (url.includes("/drive")) return url.includes("waitSeconds") ? new Promise(() => {}) : answer(api.drive, 200, '"1"'); // it never changes
  if (url.includes("/threads/")) return answer(api.thread);
  if (url.includes("/tasks/")) return answer(api.task);
  if (url.includes("/artifacts/")) return api.artifact ? answer(api.artifact) : answer({ detail: "Not found." }, 404);
  return answer({ agents: api.agents });
};
const { threadBoard } = await import("../../public/assets/lib/chat.js");
const { setMe } = await import("../../public/assets/lib/state.js");
// settled waits for what was asked of the API to show.
export const settled = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

// noa is the viewer.
export const noa = { id: "p1", displayName: "Noa Levi", username: "noa" }, omer = { id: "p2", displayName: "Omer Katz", username: "omer" };
export const builder = { id: "a1", displayName: "Builder", username: "builder" };
setMe(noa);
const createdAt = "2026-12-18T09:00:00Z";
export const said = (id, author, extra = {}) => ({ id, version: 1, body: "Words.", author, createdAt, ...extra });
export const asked = (author) => said("m1", author, { askedTaskNumber: 7, askedAgent: builder });
export const threadOf = (messages, extra = {}) => ({ id: "t1", version: 1, createdAt, messages, ...extra });

// boardOf draws thread in a conversation whose subject is s and whose board has options, and answers its view, once what
// it asks for is read, and the board that draws it.
export async function boardOf(thread, s = {}, options = {}) {
  let view;
  const at = { blob: (sha, path) => "/acme/web/blob/" + sha + "/" + path, commit: (sha) => "/acme/web/commits/" + sha };
  const board = threadBoard({ chat: "/orgs/acme/chat", at, ...s }, { post: true, moderate: false, signal: AbortSignal.abort(), fail(err) { throw err; }, attach: (v) => { view = v; document.body.replaceChildren(v.el); }, ...options });
  board.place(thread);
  await settled();
  return { board, view };
}
