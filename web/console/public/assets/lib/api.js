import { previewHeaders } from "./preview.js";
import { countReads } from "./router.js";
import { config } from "./state.js";

// api calls the REST API with the session cookie, a body as JSON unless headers name another type, a file's as its
// bytes, and rejects with the problem it answered; signal, when given, abandons the call. A tab that previews asks for its preview.
export async function api(method, path, body, headers = {}, signal = undefined) {
  const options = { method, credentials: "include", headers: { Accept: "application/json", ...previewHeaders(), ...headers }, signal };
  if (body !== undefined) {
    options.headers["Content-Type"] = headers["Content-Type"] || "application/json";
    options.body = body instanceof Blob ? body : JSON.stringify(body);
  }
  return namingPath(path, answer(fetch(config.restURL + "/v1" + path, options)));
}
// namingPath is call, whose failure says the API's path that it asked, or the URL, so that whoever hears of it can ask
// again (lib/pagefailure.js), and tells it from a mistake of the Console's own.
export const namingPath = (path, call) => call.catch((err) => { throw Object.assign(err, { path }); });
// answer reads what the REST API answered to a call (a promise of its response) as api does: its JSON, null for no
// content, or a rejection with the problem it answered.
export async function answer(response) {
  const r = await response;
  countReads(r);
  if (r.status === 204) return null;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || data.title || r.statusText), { status: r.status, code: data.code });
  return data;
}
// apiPage reads a page of a list the REST API pages, at the API's path or at the URL a previous page linked, and
// the URL of the next page, as its Link names it: null after the last; and the page's ETag, which a page that follows
// it waits on (lib/live.js). signal, when given, abandons the read.
export const apiPage = (pathOrURL, signal) => namingPath(pathOrURL, readPage(pathOrURL, signal));
async function readPage(pathOrURL, signal) {
  const url = new URL(pathOrURL.startsWith("/") ? config.restURL + "/v1" + pathOrURL : pathOrURL, location.href).href;
  const r = await fetch(url, { credentials: "include", headers: { Accept: "application/json", ...previewHeaders() }, signal });
  countReads(r);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.detail || data.title || r.statusText), { status: r.status, code: data.code });
  const next = /<([^>]*)>\s*;\s*rel="next"/.exec(r.headers.get("Link") || "");
  return { data, next: next ? new URL(next[1], url).href : null, tag: r.headers.get("ETag") };
}
// apiPathOf is the API's path of a page that apiPage reads, by which a page that follows it waits on it.
export const apiPathOf = (pathOrURL) => (pathOrURL.startsWith("/") ? pathOrURL : pathOrURL.slice(new URL(config.restURL + "/v1", location.href).href.length));
