import { plainText } from "./ansi.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { commitLink, whenExactly } from "./format.js";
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

// annotationName is an annotation's name in its row, linking to its page: the Console's, which pageOf answers for a job's
// or a target's annotation, else its link, else none.
function annotationName(a, pageOf) {
  const page = pageOf(a);
  if (page) return h("a", { href: page, "data-nav": "" }, a.name);
  return a.link ? h("a", { href: a.link, target: "_blank", rel: "noopener noreferrer" }, a.name) : a.name;
}

// commitAnnotations is the card of a commit's annotations: each its status, its name,
// linking to its page (annotationName), its summary, the principal that set it and how long its run took, and Delete
// for a viewer who may. Its SHA links the commit's page through at.commit, away from that page.
export function commitAnnotations(path, c, can, fail, { pageOf = () => null, at = null } = {}) {
  const deletable = (a) => can("annotations.delete_any") || (can("annotations.write") && a.principal && a.principal.id === me.id);
  // It deletes the version it shows: one changed meanwhile is refused, saying so.
  const remove = (a) => api("DELETE", path + "/commits/" + c.sha + "/annotations/" + encodeURIComponent(a.name), undefined, { "If-Match": `"${a.version}"` })
    .then(render).catch(fail);
  const row = (a) => {
    const s = annotationStatuses[a.status], summary = plainText(a.summary) || null;
    return listRow({ lead: statusIcon(s.tone, s.icon, s.word), title: annotationName(a, pageOf), meta: summary, metaTitle: summary, line: true },
      a.principal ? principalFace(a.principal) : null,
      rowAside(took(a), { title: (a.principal ? a.principal.displayName : "A principal since gone") + " · started " + whenExactly(a.startedAt) }),
      deletable(a) ? iconButton("trash-2", "Delete " + a.name, { onclick: () => confirm("Delete annotation " + a.name + " of " + c.sha.slice(0, 7) + "?") && remove(a) }) : null);
  };
  return card({ title: "Annotations", meta: ["on ", h("code", {}, commitLink(at, c.sha))], id: "annotations" }, c.annotations.length ? listOf(c.annotations.map(row))
    : cardNote("None yet. Principals holding annotations.write set them through the API, such as a CI system's verdict on this commit."));
}
