import { consolePages, orgPages, repoPages } from "./assets.js";
import { goToThread } from "./conversationhost.js";
import { showMove, shownList } from "./layout.js";
import { isSameList } from "./listpath.js";
import { showFailure } from "./pagefailure.js";
import { showConsolePage, showOrganization, showShellPage } from "./organization.js";
import { arrive, goToPlace, keepPlace, keepPlaces } from "./place.js";
import { inPreview, leavePreview, previewing } from "./preview.js";
import { drawnProgress, startProgress } from "./progress.js";
import { base, config, me, unfollow } from "./state.js";
import { pagePending } from "./swap.js";
import { showAuthorize } from "../pages/authorize.js";
import { showHome } from "../pages/home.js";
import * as person from "../pages/person.js";
import { showSignIn } from "../pages/sign-in.js";
import { showWelcome } from "../pages/welcome.js";

// The Console's own paths, which no organization's slug is (orgs.ReservedSlugs), besides those of its pages in the
// app shell (consolePages).
const reserved = ["sign-in", "new", "join", "invitations", "me", "authorize"];
// addressAt is the address of path under the Console's root.
const addressAt = (path) => base + path.replace(/^\//, "");
// go navigates within the Console, to the top of the page at path, which with replace takes the place of the address shown,
// as a list with another filter does, or the list that something deleted was in; render draws the page for the path.
export function go(path, replace) {
  if (replace) history.replaceState(null, "", addressAt(path));
  else {
    keepPlace();
    const left = location.pathname + location.search;
    history.pushState({ trail: shownList() ? [...trail(), left].slice(-trailLimit) : [left] }, "", addressAt(path));
  }
  show("route");
}
// trail is the way to the page shown, in the browser's entry for its address: the addresses right before it in the history,
// from the last that was no page of a list, such as the list itself. trailLimit is how many it keeps at most.
const trail = () => history.state?.trail ?? [], trailLimit = 50;
// returnToList goes to the list that the page shown is one of, and answers whether it is of any: back to it, with its filters
// and where the viewer left it, when the way here led through it, or else to the whole list.
export function returnToList() {
  const list = shownList();
  if (!list) return false;
  const addresses = trail(), i = addresses.findLastIndex((address) => isSameList(address, list));
  if (i < 0) go(list.slice(base.length - 1));
  else history.go(i - addresses.length);
  return true;
}
// redirect goes to path in place of the address shown, whose page is at path now, and keeps that address's query and
// fragment, so a link someone kept still opens the tab, the filters and the message it names, and the place its page was
// left at (lib/place.js). A parameter that path's own query sets wins over the address's, and those of spentNames, which
// path says already, are left out.
export function redirect(path, ...spentNames) {
  const [pagePath, query = ""] = path.split("?");
  const leftOut = [...new URLSearchParams(query).keys(), ...spentNames];
  const kept = location.search.slice(1).split("&").filter((pair) => pair && !leftOut.includes([...new URLSearchParams(pair).keys()][0]));
  const whole = [query, ...kept].filter(Boolean).join("&");
  history.replaceState(history.state, "", addressAt(pagePath + (whole ? "?" + whole : "") + location.hash));
  show("route");
}

// The page views the Console times for the installation's metrics: how long each page took to show and how many
// Git reads its API calls took, as their answers' Server-Timing names them. Nothing names who viewed what. view is
// the one in flight; drawing numbers the renders, so only the last one of a view, after any redirect, ends it.
let view = null;
let drawing = 0;
const views = [];
// show draws the page for the path as a page view: timed from the browser's navigation start for the Console's
// first load, from now for a move inside it. A move that starts while another is in flight, as a redirect does,
// continues that one's wait. A page that fails to draw reports nothing, and what stands in its place says so
// (lib/pagefailure.js). A move inside the Console shows a line until
// its page shows (lib/progress.js): the last render ends it, or the shell as it shows the page it still holds back.
// Every move is an arrival at its address, whose page opens at the part it names, or where it was left (lib/place.js),
// and so is another try at the address shown. The shell says at once where a move leads (lib/layout.js showMove).
export function show(navigation) {
  if (navigation === "load") keepPlaces();
  else showMove();
  arrive();
  const v = view || (view = { navigation, started: navigation === "load" ? 0 : performance.now(), reads: 0 });
  const n = ++drawing;
  const move = navigation === "load" ? 0 : startProgress();
  let drawn;
  try {
    drawn = Promise.resolve(render());
  } catch (err) {
    drawn = Promise.reject(err);
  }
  drawn.then(() => {
    if (n !== drawing) return;
    drawnProgress(move, pagePending());
    view = null;
    const durationMs = Math.round(performance.now() - v.started);
    if (durationMs > 600000) return; // a tab left in the background
    views.push({ page: pageOf(route()), navigation: v.navigation, durationMs, gitReads: v.reads });
    if (views.length >= 20) reportViews();
  }, (err) => {
    console.error(err);
    if (n !== drawing) return;
    view = null;
    showFailure(err);
    drawnProgress(move, pagePending());
  });
}
// unlessLeft is read, a promise or a value, for a page that waits for it before it draws or redirects. Once the viewer moves
// on it never answers, so a page left before it drew draws over no other, moves no address and says no failure.
export function unlessLeft(read) {
  const n = drawing;
  return Promise.resolve(read).finally(() => n === drawing ? null : new Promise(() => {}));
}
// countReads adds the Git reads an answer names in Server-Timing to the view in flight.
export function countReads(r) {
  const timing = view && r.headers.get("Server-Timing");
  if (timing) view.reads += timing.split(",").filter((entry) => entry.split(";")[0].trim() === "git").length;
}
// pageOf names the page at the route's parts, as the REST API's page views do: by its module's view, a name or a
// function of the parts after the page's own, or else organization. or repository. and the page's part of the route.
function pageOf(parts) {
  if (parts[0] === "authorize") return me || parts.length === 1 ? "authorize" : "sign-in";
  if (!me && !visitable(parts)) return "sign-in";
  const [org, page = "", sub = "", ...rest] = parts;
  const viewNameOf = (m, name, after = rest) => typeof m.view === "function" ? m.view(after) : m.view || name;
  if (org && org.startsWith("@")) return person.view;
  if (consolePages.has(org)) return viewNameOf(consolePages.get(org), org, parts.slice(1));
  if (!org) return "home";
  if (reserved.includes(org)) return "welcome";
  if (orgPages.has(page)) return viewNameOf(orgPages.get(page), "organization." + page, parts.slice(2));
  return repoPages.has(sub) ? viewNameOf(repoPages.get(sub), "repository." + sub) : "repository.code";
}
// reportViews sends the views kept so far, 20 at a time, with keepalive so a tab that closes still sends them, and
// without the session's cookie, which the route doesn't take. A report that fails is dropped: the numbers are a
// sample.
function reportViews() {
  while (views.length) {
    const body = JSON.stringify({ views: views.splice(0, 20) });
    fetch(config.restURL + "/v1/page-views", { method: "POST", credentials: "omit", keepalive: true, headers: { "Content-Type": "application/json" }, body }).catch(() => {});
  }
}
setInterval(reportViews, 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") reportViews(); });
// route is the page's path under the Console's root: [] for its home, [slug] or [slug, page] for an organization's,
// [slug, repository] or [slug, repository, page, ...what it shows] for a repository's, each part decoded.
function route() {
  const rest = location.pathname.slice(base.length).replace(/\/$/, "");
  const decode = (part) => { try { return decodeURIComponent(part); } catch { return part; } };
  return rest ? rest.split("/").map(decode) : [];
}
// Back and Forward fire popstate, and so does a link to a fragment, which the browser follows by itself.
window.addEventListener("popstate", () => { if (!goToPlace() && !goToThread()) show("route"); });
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-nav]");
  if (a && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    go(a.getAttribute("href").slice(base.length - 1));
  }
});

// visitable is whether the route is the Console's home or an organization's page, which a signed-out browser may
// visit: the Console's other pages, a username's address among them, ask it to sign in, and so do a home
// (pages/home.js) and an organization (lib/organization.js) that answer it nothing.
const visitable = (parts) => parts.length === 0 || (parts[0] !== "new" && !parts[0].startsWith("@") && !consolePages.has(parts[0]) && !reserved.includes(parts[0]));

export function render() {
  unfollow();
  const parts = route();
  if (previewing() && !inPreview(parts)) return leavePreview();
  if (parts[0] === "authorize") return showAuthorize(parts.slice(1));
  if (!me && !visitable(parts)) return showSignIn();
  if (parts.length === 0) return showHome();
  if (parts[0] === "new") return showWelcome();
  // A username's address, /@username, which no organization's slug can be.
  if (parts[0].startsWith("@")) return showShellPage(person, parts[0], [parts[0].slice(1)], person.draw);
  if (consolePages.has(parts[0])) return showConsolePage(parts[0], parts.slice(1));
  if (reserved.includes(parts[0])) return showWelcome();
  return showOrganization(parts[0], parts[1] || "", parts[2] || "", parts.slice(3));
}
