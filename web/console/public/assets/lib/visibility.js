// The dialogs that make an organization or a repository public, and private again, which its Settings · General open from the
// word that says who reads it, and New repository for one that starts public (the public access design, docs/cobranch/designs/public-access.mdx, "Making something public").

import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { previewButton } from "./preview.js";
import { publicationGate } from "./publication.js";
import { formField, textField } from "./ui/forms.js";
import { pill } from "./ui/status.js";

// pausedPill is the Pill of something public that nobody outside reads for now, since the installation doesn't allow
// public access.
export const pausedPill = () => pill("Paused", { tone: "warning", glyph: "circle-pause" });

// paragraphs are a dialog's sentences, a paragraph each.
const paragraphs = (texts) => texts.map((t) => h("p", {}, t));

// makePublic asks before it publishes scope ({ org } or { org, repo }), in a dialog of texts that say what becomes
// public: its action waits for the publication check to allow it and for slug typed out, then calls publish, and the
// dialog shows why when the API refuses. Preview as a visitor shows scope as it will read once public, first. It answers the
// dialog.
export function makePublic({ title, texts, scope, slug, publish }) {
  const typed = textField({ name: "confirm", required: true, autocomplete: "off", spellcheck: false, placeholder: slug });
  let allowed = false;
  let confirm = null;
  const check = () => { if (confirm) confirm.disabled = !allowed || typed.value.trim() !== slug; };
  const gate = publicationGate(scope, { onChange: (allows) => { allowed = allows; check(); } });
  const dialog = openDialog({ title, action: "Make public", body: [...paragraphs(texts), gate, formField("Type " + slug + " to confirm", typed)], submit: publish,
    lead: previewButton(scope) });
  confirm = dialog.querySelector('[type="submit"]');
  typed.addEventListener("input", check);
  check();
  return dialog;
}

// makeRepositoryPublic is makePublic for repo of org.
export const makeRepositoryPublic = ({ org, repo, publish }) => makePublic({ title: "Make " + repo.slug + " public?", scope: { org, repo }, slug: repo.slug, publish,
  texts: ["Anyone, signed in or not, will read " + repo.slug + ": its code and its whole history on every branch and tag, jobs and their logs, deliveries and environments, " +
    "issues and their comments, branch chats, reviews, and the artifacts marked public.",
  "Its Settings, secrets, agents’ tasks and spend stay private, and only those with a role here change it."] });

// makePrivate asks before it takes something public private again, in a dialog of texts, then calls unpublish: no
// check and nothing to type, since going private hides and never shows.
export const makePrivate = ({ title, texts, unpublish }) => openDialog({ title, action: "Make private", body: paragraphs(texts), submit: unpublish });

// copiedText says what going private can't take back.
export const copiedText = "What was public may have been copied. Clones, forks elsewhere, archives and search engines keep what they took.";

// changeVisibility puts visibility on the organization or repository at path, at the version tag names.
export const changeVisibility = (path, visibility, tag) => api("PUT", path + "/visibility", { visibility }, { "If-Match": tag });
