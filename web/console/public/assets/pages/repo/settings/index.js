// Settings · General of a repository (Figma "Settings", Repository general): what it is called, who reads it, and what a
// merge into main needs, each a Sentence whose words change in place, but for what its /cobranch.yaml decides, and what
// deletes it. A viewer without repo.manage reads the same sentences, with nothing to change.

import { api } from "../../../lib/api.js";
import { confirmByName } from "../../../lib/danger.js";
import { h } from "../../../lib/dom.js";
import { groupsPath } from "../../../lib/issueviews.js";
import { readTagged } from "../../../lib/live.js";
import { arrival } from "../../../lib/place.js";
import { publicAccessAllowed } from "../../../lib/publication.js";
import { go, render } from "../../../lib/router.js";
import { archiveWords, mergeWords } from "../../../lib/sentences/merging.js";
import { base } from "../../../lib/state.js";
import { destructiveButton, link, showBusy, showReady } from "../../../lib/ui/actions.js";
import { settingsCard } from "../../../lib/ui/containers.js";
import { editableWord, formField, sentence, sentences, textArea, textField } from "../../../lib/ui/forms.js";
import { changeVisibility, copiedText, makePrivate, makePublic, pausedPill } from "../../../lib/visibility.js";

export const tab = { label: "General", order: 0, glyph: "settings" };

// The repository as it reads now, rather than as the route read it, which it follows: once it changes, here or elsewhere,
// the whole route draws again, unless the viewer is changing it. A change here is in repo at once, so what is said or done
// before that is of the repository as it is. read holds the ETag it was read with last, which a change that takes one names.
export default async ({ org, path, at, root, can, follow, rules }) => {
  const [read, allowed, { summary, requirements }] = await Promise.all([readTagged(path), publicAccessAllowed(), rules.catch(() => ({}))]);
  follow(path, read.tag);
  const { data: repo } = read, here = arrival, manages = can("repo.manage");
  // pathNow is the API's path of the repository by the address it has now: another repository may take one it had before.
  const pathNow = () => path.replace(/[^/]*$/, repo.slug);
  // The API takes a change of one of these from whoever sends it last. The page takes a new address by itself, since the old
  // one leads there too, but by a move, which puts the focus on its heading; and it draws again at once, for its links to
  // lead there.
  const save = (field) => (manages ? async (value) => {
    await api("PATCH", pathNow(), { [field]: value });
    Object.assign(repo, { [field]: value });
    const { data, tag } = await readTagged(pathNow());
    Object.assign(repo, data);
    read.tag = tag;
    if (field !== "slug" || arrival !== here) return;
    const under = location.pathname.slice(base.length).replace(/^[^/]*\/[^/]*/, "") + location.search + location.hash;
    history.replaceState(history.state, "", base + org.slug + "/" + repo.slug + under);
    render(); // not waited for: the panel closes first, and gives the word the focus that the page drawn again keeps
  } : null);
  const file = link(h("code", {}, "cobranch.yaml"), at.blob("main", "cobranch.yaml"), { inSentence: true, "data-nav": "" });
  return [settingsCard({ title: "General", about: "What the repository is called, who reads it, and what a merge into main needs.",
    ...(manages ? { foot: "Deleting the repository removes its code, branches, jobs, environments and issues for everyone. It asks for its name first.",
      footAction: destructiveButton("Delete repository", { onclick: (e) => askToDelete(org, repo, pathNow, read, can("issues.read"), e.currentTarget) }) } : {}) },
  sentences(nameSentence(org, repo, save), descriptionSentence(repo, save("description")), visibilitySentence({ org, repo, pathNow, root, read, allowed, manages }),
    ...(requirements ? [mergeWords(requirements, summary.archivePolicy), archiveWords(requirements, summary.archivePolicy, file)].filter(Boolean).map((words) => sentence(words)) : [])))];
};

// nameSentence says what the repository is called, and where it is.
function nameSentence(org, repo, save) {
  const above = location.host + base + org.slug + "/";
  const name = editableWord("Name", repo.name, { save: save("name"),
    field: (value) => formField("Name", textField({ size: "l", value, required: true, maxlength: 100 }), "How the repository is named in lists and titles.") });
  const address = editableWord("Address", above + repo.slug, { code: true, value: repo.slug, wordsOf: (slug) => above + slug, save: save("slug"),
    field: (value) => formField("Address", textField({ size: "l", code: true, value, required: true, maxlength: 100, pattern: "[a-z0-9][a-z0-9._\\-]*", title: "Lower case letters, digits, dots, underscores and hyphens, starting with a letter or a digit." }),
      "What follows " + above + ". The old address leads here until another repository takes it.") });
  return sentence("It is called ", name, ", and its address is ", address, ".");
}

// descriptionSentence says what the repository is described as, or that it isn't, as its words before the description do from
// the moment that one is saved. The full stop is the sentence's: one that ends the description itself doesn't show twice.
function descriptionSentence(repo, save) {
  const before = h("span"), wordsOf = (description) => description.replace(/\.$/, "") || "no description";
  const show = (description) => { before.textContent = description ? "It is described as " : "It has "; };
  const keep = (value) => {
    show(value);
    return save(value).catch((err) => { show(repo.description); throw err; });
  };
  show(repo.description);
  return sentence(before, editableWord("Description", wordsOf(repo.description), { value: repo.description, wordsOf, save: save && keep,
    field: (value) => formField("Description", textArea({ size: "l", value, maxlength: 500, rows: 3 }), "What the repository is for, in a sentence or two.") }), ".");
}

// visibilitySentence says who reads the repository: those with a role on it, others of its organization too, or everyone, or
// nobody else for now, while the installation doesn't allow public access. Its word opens the dialog that turns it public or
// private, for a viewer who manages it: public only in a public organization, where the installation allows it.
function visibilitySentence({ org, repo, pathNow, root, read, allowed, manages }) {
  const change = (visibility) => changeVisibility(pathNow(), visibility, read.tag).then(render);
  const toPrivate = () => makePrivate({ title: "Make " + repo.slug + " private?", unpublish: () => change("private"),
    texts: [repo.slug + " goes private at once: from the next request, visitors find nothing of it. " + org.name + " and its other public repositories stay public.", copiedText] });
  const toPublic = () => makePublic({ title: "Make " + repo.slug + " public?", scope: { org, repo }, slug: repo.slug, publish: () => change("public"),
    texts: ["Anyone, signed in or not, will read " + repo.slug + ": its code and its whole history on every branch and tag, jobs and their logs, deliveries and environments, " +
      "issues and their comments, branch chats, reviews, and the artifacts marked public.",
    "Its Settings, secrets, agents’ tasks and spend stay private, and only those with a role here change it."] });
  const word = (opens) => editableWord("Visibility", repo.visibility, { opens: manages ? opens : null });
  if (repo.visibility === "public") {
    return allowed ? sentence("It is ", word(toPrivate), ": anyone, signed in or not, reads its code and history, jobs and their logs, deliveries, issues, chats, reviews and the artifacts marked public.")
      : sentence("It is ", word(toPrivate), " ", pausedPill(), ": this installation doesn’t allow public access now, so visitors find nothing of it; its administrator decides. It opens again once it does.");
  }
  const whyNot = org.visibility !== "public" ? org.name + " is private, and once an Owner makes it public, this repository can be too."
    : allowed ? null : "This installation doesn’t allow public access now; its administrator decides.";
  const readers = repo.visibility === "internal" ? [": others of " + org.name + " read it too, as ", link("Access", root + "/settings/access", { inSentence: true, "data-nav": "" }), " says."]
    : [": only those with a role here read it, and " + org.name + "’s Owners."];
  return sentence("It is ", word(whyNot ? null : toPublic), ...readers, manages && whyNot ? " " + whyNot : null);
}

// issuesText says that the repository's issues go with it and, to a viewer who reads them, how many they are, its epics
// counted: to anyone else the API counts none.
async function issuesText(org, repo, readsIssues) {
  const every = { filter: { match: "all", conditions: [{ property: "kind", operator: "any_of", values: ["issue", "epic"] }] }, groupBy: [] };
  // A count that can't be read keeps nobody from deleting the repository.
  const count = readsIssues ? await api("GET", groupsPath(org, every, { repository: repo.id })).then((groups) => groups.count, () => null) : null;
  if (count === 0) return "";
  if (count === 1) return "Its one issue goes too: to keep it, move it to another repository first. ";
  return "Its " + (count ? count.toLocaleString() + " " : "") + "issues and epics go too, finished ones included: to keep one, move it to another repository first. ";
}

// askToDelete deletes the repository, once the viewer typed its address, at the version they read, and then opens the
// organization's page in its place. One that changed meanwhile, or whose environments hold Terraform roots, shows why in the
// dialog and keeps it open. button shows that its issues are being counted.
async function askToDelete(org, repo, pathNow, read, readsIssues, button) {
  showBusy(button);
  const issues = await issuesText(org, repo, readsIssues);
  showReady(button);
  confirmByName({ title: "Delete " + repo.slug + "?", action: "Delete repository", name: repo.slug, placeholder: repo.slug,
    text: repo.slug + " goes for everyone at once, with its code and history, branches and their chats, jobs, deliveries, artifacts, agents, secrets and webhooks. " + issues +
      "Its environments are torn down, and its mirrors on GitHub archived there; other mirrors keep what they hold. This can’t be undone.",
    submit: async () => {
      await api("DELETE", pathNow(), undefined, { "If-Match": read.tag });
      go("/" + org.slug, true);
    } });
}
