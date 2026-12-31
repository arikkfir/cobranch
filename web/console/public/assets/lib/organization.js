import { readAgents } from "./agents.js";
import { api } from "./api.js";
import { consolePages, orgPages } from "./assets.js";
import { linkedMessage, linkedThread, privateSubject } from "./chat.js";
import { frame, frameAddress, showPanel } from "./layout.js";
import { showNothing } from "./pagefailure.js";
import { leavePreview, previewing, previewsRepository } from "./preview.js";
import { showRepository } from "./repository.js";
import { redirect, unlessLeft } from "./router.js";
import { agentsOrg, base, me, orgs, roles, setAgents, setRoles } from "./state.js";
import { showSignIn } from "../pages/sign-in.js";
import { secondaryButton } from "./ui/actions.js";
import { panelButtons } from "./ui/containers.js";
import { select } from "./ui/forms.js";
import { choicesValue } from "./ui/overlay.js";
import { pill } from "./ui/status.js";

// roleSelect is a select of the organization's roles, with the one whose ID is selected picked; attrs are the select's own.
export const roleSelect = (selected, attrs) => select(roles.map((r) => [r.id, r.name]), { name: "roleID", value: selected, ...attrs });

// rolesMenu is the roles a principal holds at the organization (a member, an API key), or in a repository of it, a value of
// several choices (choicesValue) over among, the organization's roles unless it says others, each checked when held, whose
// menu stays open for several picks and, once it closes, hands save(granted, revoked) the roles to grant and those to revoke,
// showing them saving until the promise it answers settles; title names whose roles they are, and empty is what it says of
// none. With keepOne, the principal's last role can't be unchecked, as an API key's can't, and whyLocked(role, isHeld) says
// why one can't be granted, or taken back where they hold it, if it can't.
export function rolesMenu(heldRoles, title, save, { among = roles, empty = "No role", keepOne = false, whyLocked = () => null } = {}) {
  const isHeld = (r) => heldRoles.some((x) => x.id === r.id);
  return choicesValue({ name: "Roles", choices: among.map((r) => ({ id: r.id, name: r.name, title: r.description, checked: isHeld(r), why: whyLocked(r, isHeld(r)) })),
    save, empty, align: "end", keepOne, why: "A key holds at least one role; grant another first.", title });
}

// isOwnerRole is whether r is the role that every organization keeps somebody in.
export const isOwnerRole = (r) => r.builtIn && r.name === "Owner";

// changeRoles grants the roles granted, then revokes those revoked, one call each through grant(role) and
// revoke(role), and answers once every call has; granting first keeps a principal that must hold a role holding one.
export async function changeRoles(grantedRoles, revokedRoles, grant, revoke) {
  for (const r of grantedRoles) await grant(r);
  for (const r of revokedRoles) await revoke(r);
}

// What a repository's visibility means, as the API names it.
export const visibilities = {
  private: { name: "Private", title: "Only those granted a role on it, and the organization's Owners, read it." },
  internal: { name: "Internal", title: "Others of the organization read it too, through a grant on it or an organization role." },
  public: { name: "Public", title: "Anyone reads it, signed in or not." },
};

// The icon of each visibility.
const visibilityIcons = { private: "lock", internal: "building-2", public: "globe" };

// visibilityIcon is the icon that stands for a visibility, as its Pill shows it and the island's menu beside a repository's name.
export const visibilityIcon = (visibility) => visibilityIcons[visibility] || null;

// visibilityPill is the Pill that says who reads a repository, by its visibility, or an organization, public as a
// visitor's home shows it. Only public, which anyone reads, has a colour.
export const visibilityPill = (visibility) => pill(visibilities[visibility].name,
  { tone: visibility === "public" ? "info" : "neutral", glyph: visibilityIcons[visibility], title: visibilities[visibility].title });

// visiting is whether the viewer visits org: they hold nothing of their own there (no org.read), so they read what it
// makes public, as anyone does: a signed-out browser, or someone signed in who isn't a member. A Console page drawn
// without an organization visits none.
export const visiting = (org) => !!org && !org.viewerPermissions.includes("org.read");

// readOnly is a shared conversation as a visitor reads it: its threads, with nothing to write, ask or moderate,
// and a note in the composer's place on who writes there.
export const readOnly = (s, org) => ({ ...s, post: false, moderate: false, ask: false, note: "Only members of " + org.name + " write here." });

// crumbsOf is the breadcrumbs a page's module names after its organization's (and its repository's): its crumbs
// export, a list or a function of what the page shows that returns one.
export const crumbsOf = (m, ctx) => (typeof m.crumbs === "function" ? m.crumbs(ctx) : m.crumbs) || [];

// subjectOf is the conversation a page's module names for its page (lib/conversationhost.js), from its subject export, which
// may answer a promise of it, with where the page shows it, its placement export, "beside", "over" or "page", or a
// function of what the page shows that answers one; or else fallback: its organization's, or its repository's, which show
// over the page unless a module that has no subject of its own places them, as a Conversation page's does, and whose ask
// bar says what the module's hint export does, words or a function as crumbs is, as a list's. A visitor has a conversation
// only where the module says visitors see its subject (visitorsSeeSubject: a branch's chat, an issue's comments), to read;
// nowhere else, since every other conversation is a member's own. A page that has its activity on it (hasActivity) has no
// conversation beside it.
export function subjectOf(m, ctx, fallback) {
  if (m.hasActivity?.(ctx)) return null;
  const hint = typeof m.hint === "function" ? m.hint(ctx) : m.hint;
  if (fallback && hint) fallback.hint = hint;
  const placed = (s) => s && Object.assign(s, { placement: typeof m.placement === "function" ? m.placement(ctx) : m.placement });
  if (visiting(ctx.org)) return m.visitorsSeeSubject && m.subject ? Promise.resolve(m.subject(ctx)).then((s) => s && placed(readOnly(s, ctx.org)), () => null) : null;
  if (!m.subject) return placed(fallback);
  const s = m.subject(ctx);
  return s && typeof s.then === "function" ? s.then((r) => placed(r) || fallback, () => fallback) : placed(s) || fallback;
}

// orgSubject is an organization's conversation, which every page of the organization that names no other has: each
// viewer's own, private to them.
const orgSubject = (org, can) => privateSubject("org:" + org.slug, org.name, false, "/orgs/" + org.slug + "/conversation", can);

// An organization's pages, each a module of pages/org/ (its home index.js), and its repositories' pages, in the app
// shell (lib/layout.js). A page's module draws it into main from its default export, given the organization, main,
// can, the route's part after its own (sub) and the parts after that (rest); its nav makes it a place of the island
// ({ label, order, icon }, with items for a section, which its menu's rows draw, and inMenu for one that the menu of the
// organization's name holds, "always" or on a "phone": lib/island.js); its allowed(can, sub, org), when it has one, says whether the viewer may
// open it (with sub, the part it shows, "" for its own), which sends anyone else to the organization's home; its crumbs name it in the breadcrumbs after the
// organization, its heading(ctx), when it has one, draws the heading above it (a page whose views are tabs of its
// own, lib/tabs.js), which its default export is given too, its list(ctx), when it has one, answers the list that what it
// shows is one of, to which Escape returns (lib/layout.js frame), and its subject and placement the conversation that shows with it
// (lib/conversationhost.js). Every other part of the route is a repository's slug: no repository takes a page's
// (repos.ReservedSlugs).
//
// A visitor (visiting) reads only what the organization makes public: the pages whose allowed admits them, its
// repositories for its home, where Today is a member's. A signed-out browser that may not read the organization
// signs in, since it may be one of its members, and so does a viewer whose session ended.
export async function showOrganization(slug, page, sub, rest) {
  let org;
  try {
    org = await unlessLeft(api("GET", "/orgs/" + encodeURIComponent(slug)));
  } catch (err) {
    if (previewing() && err.code && err.code.startsWith("preview.")) return previewRefused(err.message);
    // No repository of a private organization turns public: the API finds none there, as for any visitor.
    if (previewsRepository() && err.status === 404) return previewRefused("A repository can be previewed once its organization is public.");
    if (!me && (err.status === 401 || err.status === 404)) return showSignIn();
    if (err.status !== 404) throw err;
    // To a session that ended the API answers 404 too, as to anyone who may not read the organization, but 401 of its viewer.
    await unlessLeft(api("GET", "/me"));
    return showNowhere();
  }
  if (org.slug !== slug) return redirect("/" + [org.slug, page, sub, ...rest].filter(Boolean).map(encodeURIComponent).join("/"));
  const visitor = visiting(org);
  // The Console's own pages draw under the island of the organization the viewer opened last: one of theirs, never one they visit.
  if (!visitor) try { localStorage.setItem("cobranch.org", org.slug); } catch { /* a convenience */ }
  // Its roles, and its agents, which every principal on its pages is told apart and described by (lib/principal.js).
  const [roleList, agentList] = visitor ? [[], null] : await unlessLeft(Promise.all([api("GET", "/orgs/" + org.slug + "/roles").then((d) => d.roles),
    readAgents(org, true).then((r) => r.agents, () => null)]));
  setRoles(roleList);
  // While its pages show, readAgents keeps its agents, which may be newer by now than those this move read.
  if (!agentList || agentsOrg?.slug !== org.slug) setAgents(org, agentList || [], true);
  const can = (p) => org.viewerPermissions.includes(p);
  // The API's links to what was said in the viewer's conversation about the organization name the organization alone.
  if (!page && !visitor && (linkedThread() || linkedMessage())) return redirect("/" + org.slug + "/conversation");
  const home = !page && visitor;
  const pageModule = orgPages.get(home ? "repos" : page);
  if (pageModule && pageModule.allowed && !pageModule.allowed(can, sub, org)) return redirect("/" + org.slug);
  const crumb = { label: org.name, href: base + org.slug };
  if (!pageModule) return showRepository(org, can, crumb, orgSubject(org, can), page, sub, rest);
  const ctx = { org, can, sub, rest, root: base + org.slug };
  const head = pageModule.heading ? pageModule.heading(ctx) : null;
  const crumbs = home ? [crumb] : [crumb, ...crumbsOf(pageModule, ctx)];
  const main = frame({ org, can, crumbs, subject: subjectOf(pageModule, ctx, orgSubject(org, can)), head, list: pageModule.list?.(ctx) });
  return pageModule.default({ org, main, can, sub, rest, head });
}

// showNowhere says, under the island of the organization that the viewer opened last, that they may see none here.
async function showNowhere() {
  const org = await lastOrganization(), can = (p) => !!org && org.viewerPermissions.includes(p);
  showNothing({ main: frameAddress(org, can), org, can });
}

// previewRefused says why the tab shows no preview, with Exit preview, which reads the page as the person.
const previewRefused = (text) => showPanel({ title: "No preview", text },
  panelButtons(secondaryButton("Exit preview", { size: "l", onclick: leavePreview })));

// lastOrganization reads the organization this browser opened last, or the viewer's first: null for a viewer in none,
// and for one they may no longer see.
export function lastOrganization() {
  const last = (() => { try { return localStorage.getItem("cobranch.org"); } catch { return null; } })();
  const lastOrg = orgs.find((o) => o.slug === last) || orgs[0];
  return unlessLeft(lastOrg ? api("GET", "/orgs/" + encodeURIComponent(lastOrg.slug)).catch((err) => { if (err.status < 500) return null; throw err; }) : null);
}

// showConsolePage draws one of the Console's own pages (consolePages, pages/<part>.js) in the app shell, with the
// island of the organization this browser opened last, or its first, or of none. Its module draws it into main from its
// default export, given main, the route's parts after its own (rest) and that organization, and names it in the
// breadcrumbs with its crumbs. Its conversation is its subject's, if it has one.
export const showConsolePage = (part, rest) => showShellPage(consolePages.get(part), part, rest);

// showShellPage draws module m's page in the app shell, as showConsolePage does, at the Console's path part, with
// draw, m's default export unless given: one of the Console's own pages, or another the router names, as a username's
// address (pages/person.js), which claims no path of its own.
export async function showShellPage(m, part, rest, draw = m.default) {
  const org = await lastOrganization();
  const can = (p) => !!org && org.viewerPermissions.includes(p);
  const ctx = { org, rest, root: base + part };
  const main = frame({ org, can, crumbs: crumbsOf(m, ctx), subject: subjectOf(m, ctx, null) });
  return draw({ main, rest, org });
}
