// New repository (Figma "A new repository"): the form of one, in place over the organization's repositories
// (pages/org/repos.js), at an address of its own.

import { api } from "../../lib/api.js";
import { h } from "../../lib/dom.js";
import { readTagged } from "../../lib/live.js";
import { publicAccessAllowed } from "../../lib/publication.js";
import { go, render } from "../../lib/router.js";
import { base } from "../../lib/state.js";
import { iconButton, primaryButton, segmentedControl, showBusy, showReady } from "../../lib/ui/actions.js";
import { failure, settingsCard } from "../../lib/ui/containers.js";
import { fieldRow, formField, groupField, ledField, showError, showHelp, textField } from "../../lib/ui/forms.js";
import { changeVisibility, makeRepositoryPublic } from "../../lib/visibility.js";
import { showRepositories } from "./repos.js";

export { crumbs, hint } from "./repos.js";
export const allowed = (can) => can("repos.create");
export const view = "organization.new-repository";

// The repositories, under the form of a new one. It may start public only where one may be.
export default async (page) => {
  const mayBePublic = page.org.visibility === "public" && await publicAccessAllowed();
  return showRepositories(page, () => newRepositoryForm(page.org, mayBePublic));
};

// readers say who sees a repository of each visibility that one may start with. Every one is made private, and turns public
// once its publication check passed and its maker confirmed it.
const readers = { private: ["Private", "Only those with a role that opens it."], public: ["Public", "Anyone, signed in or not. It starts private, and you confirm this next."] };

// newRepositoryForm is the card that makes a repository of org, named by its slug, whose maker becomes its Maintainer. It opens
// the repository once made, and the x leaves it for the list.
function newRepositoryForm(org, mayBePublic) {
  let visibility = "private";
  const slug = textField({ size: "l", code: true, name: "slug", required: true, autofocus: true, autocomplete: "off", spellcheck: "false", maxlength: 100,
    pattern: "[a-z0-9][a-z0-9._\\-]*", title: "Lower case letters, digits, dots, underscores and hyphens, starting with a letter or a digit." });
  const name = formField("Name", ledField(org.slug + "/", slug), "Lower case letters, digits, dots, underscores and hyphens.");
  const description = textField({ size: "l", name: "description", maxlength: 500, autocomplete: "off" });
  const seenBy = mayBePublic ? groupField("Who sees it", segmentedControl("Who sees it", Object.entries(readers).map(([value, [words]]) => ({ value, words })), visibility, (picked) => {
    visibility = picked;
    showHelp(seenBy, readers[picked][1]);
  }), readers.private[1]) : null;
  const create = primaryButton("Create repository", { size: "l", type: "submit" }), refusal = failure();
  const submit = async (e) => {
    e.preventDefault();
    refusal.el.hidden = true;
    showBusy(create);
    try {
      openMade(org, await api("POST", "/orgs/" + org.slug + "/repos", { slug: slug.value, description: description.value.trim() }), visibility);
    } catch (err) {
      showReady(create);
      if (err.code !== "slug.taken") return refusal.fail(err);
      showError(name, org.name + " has a repository called " + slug.value + ". Choose another name.");
      slug.focus();
    }
  };
  // The page draws again as its repositories change, and this stays as its reader left it.
  return h("div", { "data-key": "new-repository", "data-keep": "" }, settingsCard({ title: "A new repository", actions: iconButton("x", "Close", { size: 32, href: base + org.slug + "/repos", "data-nav": "" }) },
    h("form", { class: "new-repository", onsubmit: submit }, refusal.el, fieldRow([name, formField("What it is, in a line", description, undefined, { class: "new-repository-line" })]), seenBy,
      h("div", { class: "new-repository-end" }, create, h("p", {}, "You become its Maintainer. Next it shows you how to push, or you ask an agent to start it.")))));
}

// openMade opens repo, which was just made, and for one to start public the dialog that makes it so over it. The repository is
// there already, so its page stays however the dialog closes, and Back and a link in it lead where they say.
function openMade(org, repo, visibility) {
  const path = "/orgs/" + org.slug + "/repos/" + repo.slug;
  go("/" + org.slug + "/" + repo.slug);
  if (visibility === "public") makeRepositoryPublic({ org, repo, publish: async () => changeVisibility(path, "public", (await readTagged(path)).tag).then(render) });
}
