import { api } from "./api.js";
import { repoPages } from "./assets.js";
import { linkedMessage, linkedThread, privateSubject } from "./chat.js";
import { putChildren } from "./dom.js";
import { frame, nameCrumb, recrumb } from "./layout.js";
import { drawAgain, followLists } from "./live.js";
import { crumbsOf, subjectOf, visiting } from "./organization.js";
import { showNothing } from "./pagefailure.js";
import { goTo } from "./place.js";
import { busyUntil } from "./reads.js";
import { repositoryHeading, standingReader } from "./repositoryheading.js";
import { redirect, render, unlessLeft } from "./router.js";
import { forgetRepository, rememberRepository } from "./settings.js";
import { base, carried, config, setCarried } from "./state.js";
import { branchIcon } from "./statusicons.js";
import { failure } from "./ui/containers.js";

// repoSubject is a repository's conversation, which every page of the repository that names no other has: each
// viewer's own, private to them, where the agents they ask work in the repository.
const repoSubject = (org, repo, orgCan) => privateSubject("repo:" + org.slug + "/" + repo.slug, repo.slug, true, "/orgs/" + org.slug + "/repos/" + repo.slug + "/conversation", orgCan);

// A repository's pages, each a module of pages/repo/ (its home index.js), in the app shell, under the
// repository's heading and its tabs. A page's module answers the sections it shows from its default export, given the
// organization, the repository, its API path, its links, the route's parts after the page's own (rest), can, orgCan,
// the repository's root and fail; its nav ({ label, order }) makes it a tab, its under names the tab it shows under
// instead, its allowed(can, orgCan), when it has one, says whether the viewer may open it, and its accepts(rest), when it has one,
// which parts it shows. Its heading, true or a function of rest, says whether the repository's heading and tabs show
// above it (a page about one branch, commit or run shows its own instead); its crumbs name it in the breadcrumbs after
// the repository, its list(ctx), when it has one, answers the list that what it shows is one of, to which Escape returns
// (lib/layout.js frame), and its subject and placement the conversation that shows with it (lib/conversationhost.js). Its told
// answers what its tab says of it, { note, count }, from how the repository stands (ctx.standing), or, for one with a
// count(ctx), from the number that answers; a tab whose nav has a glyph is no Tile but that icon beside Clone.
// A page whose address doesn't hold the name of
// what it shows names itself in the breadcrumbs with ctx.nameCrumb(crumb), once it has read it, or, where more than the
// last of them is its to say, draws all after the organization's with ctx.recrumb(crumbs). A page follows the lists
// it read with ctx.follow(path, tag), and draws itself again, with the tabs' counts, once one changes or is gone (lib/live.js); one
// that shows only some of a list follows it with ctx.follow(path, tag, same), and is drawn again only once same(data)
// answers false for the list as it is then. again says that the page is drawn again, in place of itself as it shows.
// A page that follows two queries of one list names a key for one of them,
// ctx.follow(path, tag, same, key), so that the other doesn't take its place. main is where its sections show, for one with an
// activity beside it (lib/pageactivity.js), redraw draws the page again, as a list that it follows does, and kept holds what it
// keeps from one draw to the next: a section that it answers again stays where it is, with its scroll and its focus. Any
// other route opens the repository's home, but a number alone opens the page of the branch that has it.
export async function showRepository(org, orgCan, orgCrumb, orgSubject, slug, sub, rest) {
  let repo;
  try {
    repo = await unlessLeft(api("GET", "/orgs/" + org.slug + "/repos/" + encodeURIComponent(slug)));
  } catch (err) {
    if (err.status !== 404) throw err;
    forgetRepository(org, slug);
    const main = frame({ org, can: orgCan, crumbs: [orgCrumb, { label: slug, code: true }], subject: visiting(org) ? null : orgSubject });
    return showNothing({ main, org, can: orgCan });
  }
  if (repo.slug !== slug) return redirect("/" + [org.slug, repo.slug, sub, ...rest].filter(Boolean).map(encodeURIComponent).join("/"));
  if (/^[1-9]\d*$/.test(sub || "") && !rest.length) {
    const page = await unlessLeft(numberedPage(org, repo, sub));
    if (page) return redirect(page);
  }
  if (!visiting(org)) rememberRepository(org, repo.slug);
  const can = (p) => repo.viewerPermissions.includes(p);
  const pageModule = repoPages.get(sub);
  const allowed = (m) => !m.allowed || m.allowed(can, orgCan);
  const tabs = [...repoPages].filter(([, m]) => m.nav && allowed(m)).sort(([, a], [, b]) => a.nav.order - b.nav.order);
  // A page shown under another's tab lights that tab, as a branch, a history and a commit light Branches and a file
  // Files.
  const tabOf = pageModule && pageModule.under !== undefined ? pageModule.under : sub;
  if (!tabs.some(([t]) => t === tabOf) || !allowed(pageModule) || (pageModule.accepts && !pageModule.accepts(rest))) return redirect("/" + org.slug + "/" + repo.slug);
  // The API's links to what was said in the viewer's conversation about the repository name the repository alone.
  if (!sub && !visiting(org) && (linkedThread() || linkedMessage())) return redirect("/" + org.slug + "/" + repo.slug + "/conversation");
  const root = base + org.slug + "/" + repo.slug;
  const path = "/orgs/" + org.slug + "/repos/" + repo.slug;
  const at = repoLinks(org, repo);
  const standing = standingReader(path);
  const ctx = { org, repo, path, at, rest, can, orgCan, root, tab: tabOf || "", standing };
  const headed = pageModule.heading === undefined || (typeof pageModule.heading === "function" ? pageModule.heading(rest) : pageModule.heading);
  const heading = headed ? repositoryHeading(ctx, tabs, tabOf || "") : null, head = heading && heading.el;
  const main = frame({ org, can: orgCan, crumbs: [orgCrumb, { label: repo.slug, href: root, code: true }, ...crumbsOf(pageModule, ctx)],
    subject: subjectOf(pageModule, ctx, repoSubject(org, repo, orgCan)), head, list: pageModule.list?.(ctx) });
  const { el: error, fail } = failure();
  const carriedErr = carried;
  if (carriedErr) {
    fail(carriedErr);
    setCarried(null);
  }
  const still = () => main.isConnected;
  // readHeadingAgain counts the tabs again in place, and reads how the repository stands for them.
  const readHeadingAgain = () => {
    standing.forget();
    heading?.readAgain();
  };
  // draw draws the page's sections, then follows the lists they read; a page drawn again counts its tabs again too, and
  // one whose repository is gone meanwhile shows the route anew, which says so, as one that follows the repository itself
  // always does, since its heading shows it too. A list the page follows once drawn (its
  // filter typed, which reads its first page anew) takes the place of the one it followed at that path, whatever its
  // query, or under that key, and the page follows them anew; one a page drawn since follows is no longer its own, and
  // is dropped.
  let drawing = 0;
  const kept = {};
  const draw = async (again) => {
    const generation = ++drawing;
    const lists = new Map();
    let drawn = false;
    const redraw = () => drawAgain(() => lists.has(path) ? render() : draw(true).catch((err) => { if (err.status !== 404) throw err; render(); }), still);
    const followAll = () => followLists([...lists.values()], still, redraw, { gone: true });
    const followList = (path, tag, same, key) => {
      const at = key || path.split("?")[0];
      if (!tag || generation !== drawing || (lists.get(at)?.[0] === path && lists.get(at)[1] === tag)) return;
      lists.set(at, [path, tag, same]);
      if (drawn) followAll();
    };
    // A change the page asks past still shows on the tabs, in place: a branch pushed while its files show. One of the
    // mirrors that the heading counts changes no tab.
    const follow = (path, tag, same, key) => {
      const showOnTabs = path === standing.path ? (data) => heading?.say(data) : readHeadingAgain;
      followList(path, tag, same && ((data) => same(data) && (showOnTabs(data), true)), key);
    };
    const mirrorsRead = heading?.mirrors.count(followList);
    // A repository's first page keeps its heading hidden until all it says was read, so it draws once, with it.
    if (!again && heading) busyUntil(head, heading.settled && heading.mirrors.settled, [...heading.reads, mirrorsRead].filter(Boolean));
    if (again) standing.forget();
    const sections = await pageModule.default({ ...ctx, main, kept, redraw, fail, follow, again, nameCrumb: (crumb) => nameCrumb(main, crumb), recrumb: (crumbs) => recrumb(main, [orgCrumb, ...crumbs]) });
    if (!still() || generation !== drawing) return;
    putChildren(main, [error, ...sections.filter(Boolean)]);
    if (again) heading?.readAgain();
    drawn = true;
    if (lists.size) followAll();
  };
  await draw(false);
  if (carriedErr) goTo(error);
}

// numberedPage is the page of the repository's branch of a number, live or archived, under the Console's root; null for a
// number no branch has.
async function numberedPage(org, repo, number) {
  try {
    const b = await api("GET", "/orgs/" + org.slug + "/repos/" + repo.slug + "/branch-numbers/" + number);
    const at = repoLinks(org, repo);
    return (b.archived ? at.archived(b.id) : at.branchPage(b.name)).slice(base.length - 1);
  } catch (err) {
    // A number past what the API takes names no branch either.
    if (err.status !== 404 && err.status !== 400) throw err;
    return null;
  }
}

// repoLinks makes the links of a repository's code: to the history of a ref, through every parent or along first
// parents, or of a path in it, to a branch's page and to one of its stops (lib/branch.js), to an archived branch's page and to one of its tabs, to a commit, to the runs at a commit, to a run, to an
// environment, to one of its deliveries, to a directory or a file at a ref, and to a file's bytes, which the REST API serves.
// branchIcon is the live status icon that starts a link to one of its branches (lib/statusicons.js).
export function repoLinks(org, repo) {
  const root = base + org.slug + "/" + repo.slug;
  const parts = (...names) => names.filter(Boolean).join("/").split("/").map(encodeURIComponent).join("/");
  return {
    history: (ref, first, path) => root + "/commits/" + parts(ref) + (first ? "?parents=first" : path ? "?" + new URLSearchParams({ path }) : ""),
    branchPage: (name, tab) => root + "/branches/" + parts(name) + (tab ? "?tab=" + tab : ""),
    branchIcon: (b, opts) => branchIcon(org.slug, repo.slug, b, opts),
    archived: (id, tab) => root + "/archived/" + id + (tab ? "?tab=" + tab : ""),
    changes: (name) => root + "/branches/" + parts(name) + "?tab=changes",
    commit: (sha) => root + "/commit/" + sha,
    runs: (sha) => root + "/runs" + (sha ? "?" + new URLSearchParams({ q: sha.slice(0, 7) }) : ""),
    run: (number) => root + "/runs/" + number,
    environment: (id) => root + "/environments/" + id,
    delivery: (environmentID, number) => root + "/environments/" + environmentID + "/" + number,
    tree: (ref, path) => root + "/tree/" + parts(ref, path),
    blob: (ref, path) => root + "/blob/" + parts(ref, path),
    raw: (commit, path, download) => config.restURL + "/v1/orgs/" + org.slug + "/repos/" + repo.slug + "/raw?" +
      new URLSearchParams(download ? { ref: commit, path, download: "true" } : { ref: commit, path }),
  };
}
