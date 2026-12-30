// A preview as a visitor: someone who may make an organization or a repository public reads it, in a tab of its own, as
// a visitor will once it is, before anyone else can (the publication check design,
// https://cobranch.app/kfirs/cobranch/blob/main/docs/cobranch/designs/publication-check.mdx, "Preview as a
// visitor"). Preview as a visitor opens the scope's page with ?preview naming it; the tab keeps it while its pages stay
// in the scope, shows the signed-out shell a visitor sees, and asks every read for the preview (header
// Cobranch-Preview), which the API answers as a visitor's with the scope read as public. A page outside the scope, or
// Exit preview, leaves it, and the tab reads as the person again.

import { icon } from "./icons.js";
import { base } from "./state.js";
import { ghostButton, secondaryButton } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";

// The key of the tab's preview in sessionStorage, which each tab keeps for itself.
const storageKey = "cobranch.preview";

// scope is the tab's preview, "{org}" or "{org}/{repo}", or null while it previews nothing.
let scope = null;

// startPreview takes the preview the page's address asks for (?preview), keeps it for the tab and takes it out of the
// address, or the one the tab kept, and answers whether the tab previews.
export function startPreview() {
  const params = new URLSearchParams(location.search);
  const asked = params.get("preview");
  try {
    if (asked) sessionStorage.setItem(storageKey, asked);
    scope = sessionStorage.getItem(storageKey) || asked;
  } catch {
    scope = asked; // a tab that keeps nothing previews this page alone
  }
  if (asked !== null) {
    params.delete("preview");
    history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : "") + location.hash);
  }
  return scope !== null;
}

// previewHeaders are the headers that ask a read for the tab's preview: none while it previews nothing.
export const previewHeaders = () => scope ? { "Cobranch-Preview": scope } : {};

// previewing is whether the tab previews.
export const previewing = () => scope !== null;

// previewsRepository is whether the tab previews one repository, not its whole organization.
export const previewsRepository = () => previewing() && scope.includes("/");

// inPreview is whether the route's parts, [org, repository, ...], are in the tab's preview: its organization's pages,
// or its repository's.
export function inPreview(parts) {
  const [org, repo] = scope.split("/");
  return parts[0] === org && (!repo || parts[1] === repo);
}

// leavePreview forgets the tab's preview and draws the page shown again, as the person reads it.
export function leavePreview() {
  try { sessionStorage.removeItem(storageKey); } catch { /* it kept nothing */ }
  location.reload();
}

// previewHref is the address of the page that previews scope, { org } or { org, repo }, as a visitor.
export const previewHref = ({ org, repo }) => base + org.slug + (repo ? "/" + repo.slug : "") + "?" +
  new URLSearchParams({ preview: org.slug + (repo ? "/" + repo.slug : "") });

// previewButton is Preview as a visitor, a ghost button with an eye, which opens scope's preview in a tab of its own.
export const previewButton = (scope) => ghostButton("Preview as a visitor", { glyph: "eye", href: previewHref(scope), target: "_blank", rel: "noopener" });

// previewNotice is the Info notice over a previewed page of org: what it previews, the repository by its slug or the
// organization by its name, that nothing there is public yet, and Exit preview.
export function previewNotice(org) {
  const name = scope.split("/")[1] || org.name;
  return noticeWith({ tone: "info", lead: icon("eye"), title: "Previewing " + name + " as a visitor",
    text: "Nothing here is public yet. This is what anyone will read once " + name + " is public, and nothing more." },
    secondaryButton("Exit preview", { onclick: leavePreview }));
}
