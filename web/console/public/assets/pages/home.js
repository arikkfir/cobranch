import { api } from "../lib/api.js";
import { h } from "../lib/dom.js";
import { frame } from "../lib/layout.js";
import { lastOrganization } from "../lib/organization.js";
import { publicAccessAllowed } from "../lib/publication.js";
import { homeRow } from "../lib/repositoryrows.js";
import { go, unlessLeft } from "../lib/router.js";
import { visitorNote, welcome } from "../lib/sentences/repositories.js";
import { base, me, orgs, shownAddress } from "../lib/state.js";
import { linkCards, primaryButton, secondaryButton, showBusy, showReady } from "../lib/ui/actions.js";
import { emptyCard, failure, hero, hint, sectionHeader } from "../lib/ui/containers.js";
import { railRows } from "../lib/ui/data.js";

// The Console's home, at its root, for everyone (the homepage design, docs/cobranch/designs/homepage.mdx; Figma "In the
// open" and "Home, across organizations"): the repositories the viewer reads through a grant of their own, then the public
// ones, each group with the latest push on top, as the API orders and pages them, and each repository with its branches on
// their way to main. It opens with what Cobranch is, for whoever is signed out, with the ways into an organization, for
// whoever is in none, and with what waits for a member. Where the installation doesn't allow public access, a signed-out
// browser moves to the sign-in page and whoever is signed in sees their own alone.
export async function showHome() {
  let home, publicAccess;
  try {
    [home, publicAccess] = await unlessLeft(Promise.all([api("GET", "/home"), me ? publicAccessAllowed() : true]));
  } catch (err) {
    // The sign-in page is another page, not this one at a new address: it takes the address to return to by name.
    if (!me && err.status === 401) return go(signInPath(), true);
    throw err;
  }
  const org = await lastOrganization();
  const can = (p) => !!org && org.viewerPermissions.includes(p);
  const main = frame({ org, can, crumbs: [{ label: "Home", trailHidden: true }], subject: null });
  const { el: failed, fail } = failure();
  const { yours, public: open } = home, isMember = orgs.length > 0;
  const { now, rest, waits } = welcome(me, { isMember, isOpen: me ? publicAccess : open.repositories.length > 0, isWhole: !yours.next, needCount: yours.repositories.reduce((sum, r) => sum + (r.standing.branches.needsViewerCount ?? 0), 0) });
  main.replaceChildren(h("div", { class: "home" }, hero(now, rest, { waits }), failed, me && !isMember ? waysIntoOne() : null,
    isMember || yours.repositories.length ? group("Yours", "yoursAfter", yours, "yours", () => noneOfYours(org), fail, true) : null,
    publicAccess ? group("Built in the open", "publicAfter", open, "public", nothingPublic, fail, false) : null,
    publicAccess && !isMember && open.repositories.length ? hint("globe", visitorNote(me)) : null));
}

// signInPath is the way to the sign-in page, which leads back here.
const signInPath = () => "/sign-in?" + new URLSearchParams({ return: shownAddress() });

// waysIntoOne are the ways into an organization, for a viewer who belongs to none.
const waysIntoOne = () => linkCards("Join an organization", [{ glyph: "plus", title: "Start an organization", text: "For your own repositories, issues and agents", href: base + "new" },
  { glyph: "users", title: "Ask to join one", text: "Its owners get your request, and say yes or no", href: base + "new" }]);

// noneOfYours is the card of a member who reads no repository of their organizations yet: the way to the first one of an
// organization where they may make it, lastOrg, which they opened last, before the others.
function noneOfYours(lastOrg) {
  const org = [lastOrg, ...orgs].find((o) => o?.viewerPermissions.includes("repos.create"));
  return org ? emptyCard("folder-git-2", "No repository yet", "Make the first one of " + org.name + " and push to it. Your branches then show here on their way to main.", primaryButton("New repository", { size: "m", glyph: "plus", href: base + org.slug + "/new", "data-nav": "" }))
    : emptyCard("folder-git-2", "No repository yet", "None of your organizations shares one with you. An owner of yours gives you a role on theirs.");
}

// nothingPublic is the card of an installation where no organization makes a repository public, or none besides the
// viewer's own; signed out, it leads to what signing in shows.
const nothingPublic = () => (me ? emptyCard("globe", "Nothing public yet", (orgs.length ? "No other organization" : "No organization") + " here has made a repository public.")
  : emptyCard("globe", "Nothing public yet", "No organization here has made a repository public. Sign in to see those you belong to.", primaryButton("Sign in", { size: "m", href: base + signInPath().slice(1) })));

// group is one of the home's two groups: its title over a row for each of its repositories, or the card that empty draws
// while it has none, and Show more while the API names a page after the last one read (first is the group's first page,
// { repositories, next }): it reads the next with its cursor as the query's parameter, and adds its rows. A group of more
// than the public ones goes withVisibility.
function group(title, parameter, first, key, empty, fail, withVisibility) {
  const headed = (note, ...content) => h("section", { class: "home-group" }, h("div", { class: "home-group-head" }, sectionHeader(title), note), content);
  if (!first.repositories.length) return headed(null, empty());
  const rowsOf = ({ repositories }) => repositories.map((r) => homeRow(r, { withVisibility }));
  const list = railRows(title, null, rowsOf(first), { size: "small" });
  let next = first.next;
  const more = secondaryButton("Show more", { size: "m", hidden: !next, onclick: async () => {
    showBusy(more);
    try {
      const page = (await api("GET", "/home?" + new URLSearchParams({ [parameter]: next })))[key];
      list.querySelector("ul").append(...rowsOf(page));
      next = page.next;
      more.hidden = !next;
    } catch (err) {
      fail(err);
    } finally {
      showReady(more);
    }
  } });
  return headed(h("p", { class: "caption" }, "The one pushed to last is on top"), list, h("div", { class: "home-more" }, more));
}
