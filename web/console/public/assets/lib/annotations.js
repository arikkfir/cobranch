import { plainText } from "./ansi.js";
import { api } from "./api.js";
import { ask } from "./dialog.js";
import { h } from "./dom.js";
import { commitLink, shortSHA, whenExactly } from "./format.js";
import { principalFace } from "./principal.js";
import { render } from "./router.js";
import { me } from "./state.js";
import { iconButton } from "./ui/actions.js";
import { card, cardNote, listOf, listRow, rowAside } from "./ui/containers.js";
import { statusIcon } from "./ui/status.js";

// The annotation statuses as the design system draws them: a word, a Lucide icon (ISC licence) and a tone.
export const annotationStatuses = {
  pending: { word: "Pending", icon: "clock", tone: "neutral" },
  in_progress: { word: "In progress", icon: "loader-circle", tone: "info" },
  failed: { word: "Failed", icon: "circle-x", tone: "danger" },
  successful: { word: "Successful", icon: "circle-check", tone: "success" },
};
// annotationIcons are a commit's annotations as icons alone, each named in its tooltip, as a history row shows them.
export const annotationIcons = (annotations) => annotations.length ? h("span", { class: "icons" }, annotations.map((a) => {
  const s = annotationStatuses[a.status];
  return statusIcon(s.tone, s.icon, a.name + ": " + s.word);
})) : null;
// took says how long an annotation's run took, as 1m 12s, or since when it runs.
function took(a) {
  if (!a.completedAt) return "since " + whenExactly(a.startedAt);
  const seconds = Math.max(0, Math.round((new Date(a.completedAt) - new Date(a.startedAt)) / 1000));
  const parts = [[Math.floor(seconds / 3600), "h"], [Math.floor(seconds / 60) % 60, "m"], [seconds % 60, "s"]].filter(([n], i, all) => n || i === all.length - 1);
  return parts.map(([n, unit], i) => (i && unit !== "h" ? String(n).padStart(2, "0") : n) + unit).join(" ");
}

// annotationLink is the page an annotation's name opens in its row: the Console's, which pageOf answers for a job's or a
// target's annotation, else its link, which is out of the Console, else none.
function annotationLink(a, pageOf) {
  const page = pageOf(a);
  return page ? { href: page } : a.link ? { href: a.link, external: true } : {};
}

// mayDeleteAnnotation is whether the viewer may delete a, an annotation: the principal that set it, or whoever may delete
// any.
export const mayDeleteAnnotation = (a, can) => can("annotations.delete_any") || (can("annotations.write") && !!a.principal && a.principal.id === me.id);

// askToDeleteAnnotation asks before it deletes a, an annotation of commit c of the repository at path, at the version
// shown: one changed meanwhile is refused, and the question says so.
export const askToDeleteAnnotation = (path, c, a) => ask("Delete " + a.name + " of " + shortSHA(c.sha) + "?", "The commit loses it for everyone, and a branch that requires it is Blocked until it is set again.", "Delete annotation",
  () => api("DELETE", path + "/commits/" + c.sha + "/annotations/" + encodeURIComponent(a.name), undefined, { "If-Match": `"${a.version}"` }).then(render));

// commitAnnotations is the card of a commit's annotations: each its status, its name,
// linking to its page (annotationLink), its summary, the principal that set it and how long its run took, and Delete
// for a viewer who may. Its SHA links the commit's page through at.commit, away from that page.
export function commitAnnotations(path, c, can, { pageOf = () => null, at = null } = {}) {
  const row = (a) => {
    const s = annotationStatuses[a.status];
    return listRow({ lead: statusIcon(s.tone, s.icon, s.word), title: a.name, ...annotationLink(a, pageOf), meta: plainText(a.summary), line: true },
      a.principal ? principalFace(a.principal) : null,
      rowAside(took(a), { title: (a.principal ? a.principal.displayName : "A principal since gone") + " · started " + whenExactly(a.startedAt) }),
      mayDeleteAnnotation(a, can) ? iconButton("trash-2", "Delete " + a.name, { onclick: () => askToDeleteAnnotation(path, c, a) }) : null);
  };
  return card({ title: "Annotations", meta: ["on ", h("code", {}, commitLink(at, c.sha))], id: "annotations" }, c.annotations.length ? listOf(c.annotations.map(row))
    : cardNote("None yet. Principals holding annotations.write set them through the API, such as a CI system's verdict on this commit."));
}
