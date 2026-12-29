// The form of a new issue or a new epic (pages/org/issues.js showIssues).

import { worksIn } from "./agent.js";
import { api } from "./api.js";
import { descriptionField, descriptionHelp, subjectHelp } from "./issue.js";
import { issueCan, issueChoices, issuePath } from "./issues.js";
import { epicName } from "./issueviews.js";
import { go } from "./router.js";
import { base, me } from "./state.js";
import { primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, cardFooter, failure } from "./ui/containers.js";
import { formField, select, showChoices, textArea, textField } from "./ui/forms.js";

// newKind is the kind of what the New issue form creates, as its address says.
export const newKind = () => (new URLSearchParams(location.search).get("kind") === "epic" ? "epic" : "issue");

// showNewIssue is the form that creates an issue, or an epic (newKind): the repository it belongs to, one where the
// viewer holds issues.write, the epic it is in, for an issue, its title and description, whom it is assigned to and its labels, by name, those the organization lacks made
// first for a viewer with issues.manage.
export async function showNewIssue(org, main, can) {
  const { members, agents, repositories, labels, epics } = await issueChoices(org);
  const kind = newKind();
  const error = failure();
  const writable = repositories.filter((r) => issueCan(can, repositories)("issues.write", { repository: r }));
  // A repository's Issues tab asks for one in it.
  const asked = writable.length === 1 ? writable[0].id : new URLSearchParams(location.search).get("repository");
  const repository = select([["", "Choose a repository"], ...writable.map((r) => [r.id, r.slug])], { name: "repositoryID", required: true, value: asked });
  // An epic's Add issue asks for one in it.
  const inEpic = new URLSearchParams(location.search).get("epic");
  const epic = kind === "epic" ? null : select([["", "No epic"], ...epics.filter((e) => e.open || String(e.number) === inEpic).map((e) => [String(e.number), epicName(e)])],
    { name: "epicNumber", value: inEpic });
  const title = textField({ name: "title", required: true, autofocus: true, maxlength: 200, placeholder: kind === "epic" ? "Sign in with a passkey" : "Show pushes before the worker finishes" });
  const description = textArea({ name: "description", rows: 4, maxlength: 65536 });
  const assign = can("agents.assign");
  // offer lists who may take the issue: its members, and the agents that work in the repository it is about, drawn
  // again when that changes, keeping the choice while it is still offered.
  const assignee = select([], { name: "assigneeID" });
  const offer = () => showChoices(assignee, [["", "Nobody yet"], ...members.map((m) => [m.userID, m.displayName + (m.userID === me.id ? " (you)" : "")]),
    ...(assign ? agents.filter((a) => worksIn(a, repository.value || undefined)).map((a) => [a.id, a.name + (a.repositorySlug ? " · " + a.repositorySlug + "'s agent" : " · agent")]) : [])], assignee.value);
  offer();
  repository.addEventListener("change", offer);
  const labelsInput = textField({ name: "labels", placeholder: labels.slice(0, 2).map((l) => l.name).join(", ") || "bug, docs", autocomplete: "off" });
  const create = primaryButton("Create " + kind, { type: "submit" });
  main.replaceChildren(error.el, card({ class: "new-issue", onsubmit: async (e) => {
    e.preventDefault();
    showBusy(create);
    try {
      const labelIDs = await labelsNamed(org, labels, labelsInput.value, can("issues.manage"));
      const i = await api("POST", "/orgs/" + org.slug + "/issues", { kind, epicNumber: Number(epic?.value) || undefined, title: title.value, description: description.value,
        assigneeID: assignee.value || undefined, repositoryID: repository.value, labelIDs });
      go(issuePath(org, i));
    } catch (err) {
      error.fail(err);
      showReady(create);
    }
  } },
  cardBody([formField("Repository", repository, kind === "epic" ? "Whoever may read this repository’s issues reads this epic. Its issues can be in any repository."
      : "Whoever may read this repository’s issues reads this one. Its branches can be in any repository."),
    epic ? formField("Epic", epic, "Optional. The larger piece of work this issue is part of.") : null,
    formField("Subject line", title, subjectHelp),
    descriptionField(org, description, "new", descriptionHelp + (kind === "epic" ? "" : " Evidence and \"Done when\" help an agent act on it.")),
    formField("Assignee", assignee, (kind === "epic" ? "Who leads it: nobody yet, or a member" + (assign ? " or an agent" : "") + " who may read it."
      : "Nobody yet, or a member" + (assign ? " or an agent" : "") + " who may read the issue." + (assign ? " An agent plans it first." : ""))),
    formField("Labels", labelsInput, can("issues.manage") ? "Comma-separated; new ones are created." : "Comma-separated, of the organization's labels.")]),
  cardFooter(secondaryButton("Cancel", { href: base + org.slug + "/issues" + (kind === "epic" ? "/views/epics" : ""), "data-nav": "" }), create)));
}

// labelsNamed answers the IDs of the labels a comma-separated text names, by name in any case, making those the
// organization lacks for a viewer who may (manage), and refusing them otherwise.
async function labelsNamed(org, labels, text, manage) {
  const names = [...new Set(text.split(",").map((n) => n.trim()).filter(Boolean))];
  const ids = [];
  for (const name of names) {
    const knownLabel = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (knownLabel) { ids.push(knownLabel.id); continue; }
    if (!manage) throw new Error("There is no label " + name + ", and making one takes issues.manage.");
    const newLabel = await api("POST", "/orgs/" + org.slug + "/labels", { name, color: "gray", description: "" });
    labels.push(newLabel);
    ids.push(newLabel.id);
  }
  return ids;
}
