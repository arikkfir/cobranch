import { firstPush } from "../../lib/clone.js";
import { readDirectory, readmeCard, unreadable } from "../../lib/directory.js";
import { h } from "../../lib/dom.js";
import { repositoryAside } from "../../lib/repositoryaside.js";
import { redirect } from "../../lib/router.js";
import { secondaryButton } from "../../lib/ui/actions.js";
import { card, emptyCard } from "../../lib/ui/containers.js";
import { writtenOverview } from "../../lib/writtenoverview.js";

export const nav = { label: "Overview", order: 0 };
export const view = "repository.home";
export const told = ({ main }) => ({ note: main.commit ? "How it stands" : "Nothing yet" });

// The repository's home, as the section A repository of Figma's Repositories page draws it: main's README, or, where main
// has none, the overview that Cobranch wrote of its code (lib/writtenoverview.js), beside how the repository stands and
// what it did in the last 30 days; or how to make its first push. It follows how the repository stands: a push to main
// draws it again, and anything else changes in place. An import can leave branches and no main, which the first merge
// then starts.
export default async (ctx) => {
  const { org, repo, root, can, follow, again, standing } = ctx;
  // The repository's branches were here before their page: an address that names the archived ones opens them there.
  if (new URLSearchParams(location.search).get("state") === "archived") {
    redirect("/" + org.slug + "/" + repo.slug + "/branches");
    return [];
  }
  const { data: shown, tag } = await standing.read();
  const { main, branches } = shown;
  if (!main.commit) {
    follow(standing.path, tag, (now) => !now.main.commit && !now.branches.openCount === !branches.openCount);
    if (!branches.openCount) return firstPush(org, repo, can("repo.push"));
    return [emptyCard("git-branch", "main has no commits yet", "Merge a branch, and main starts at that branch's head.",
      secondaryButton("See the branches", { size: "m", href: root + "/branches", "data-nav": "" }))];
  }
  const aside = repositoryAside(ctx, shown, again);
  follow(standing.path, tag, (now) => now.main.commit === main.commit && (aside.say(now), true));
  return [h("div", { class: "repository-home" }, h("div", { class: "repository-home-main" }, await mainFiles(ctx)), aside.el)];
};

// mainFiles is main's README, or, where it has none, what Cobranch wrote of it.
async function mainFiles(ctx) {
  const { repo, path, at } = ctx;
  let read;
  try {
    read = await readDirectory(path, "main", "");
  } catch (err) {
    return card({}, unreadable(err, repo, at, "main", "", false));
  }
  return read.directory.readme ? readmeCard(at, "main", read, { leading: true }) : writtenOverview(ctx, read);
}
