import { listBranches } from "../../lib/branchlist.js";
import { firstPush } from "../../lib/clone.js";
import { entryRows, readDirectory, readmeCard, unreadable } from "../../lib/directory.js";
import { icon } from "../../lib/icons.js";
import { followingBranch } from "../../lib/listchange.js";
import { redirect } from "../../lib/router.js";
import { secondaryButton } from "../../lib/ui/actions.js";
import { tree } from "../../lib/ui/code.js";
import { card, cardNote, emptyCard, noticeWith } from "../../lib/ui/containers.js";

export const nav = { label: "Overview", order: 0 };
export const view = "repository.home";

// The repository's home, as the section A repository of Figma's Repositories page draws it: main's README, or main's
// files when it has none, or how to make its first push. It follows main, so that a push to it shows. An import can
// leave branches and no main, which the first merge then starts.
export default async ({ org, repo, root, path, at, can, follow }) => {
  // The repository's branches were here before their page: an address that names the archived ones opens them there.
  if (new URLSearchParams(location.search).get("state") === "archived") {
    redirect("/" + org.slug + "/" + repo.slug + "/branches");
    return [];
  }
  const { branches, tag } = await listBranches(path);
  const main = branches.find((b) => !b.status);
  follow(path + "/branches", tag, main && followingBranch(branches, main.name));
  if (!main && branches.length) {
    return [emptyCard("git-branch", "main has no commits yet", "Merge a branch, and main starts at that branch's head.",
      secondaryButton("See the branches", { size: "m", href: root + "/branches", "data-nav": "" }))];
  }
  if (!main) return firstPush(org, repo, can("repo.push"));
  let read;
  try {
    read = await readDirectory(path, main.name, "");
  } catch (err) {
    return [card({}, unreadable(err, repo, at, main.name, "", false))];
  }
  if (read.directory.readme) return [readmeCard(at, main.name, read, { leading: true })];
  return [card({}, noticeWith({ tone: "neutral", lead: icon("info"), title: "There is no README.md", text: "Once main has one, the repository opens on it." }),
    read.directory.entries.length ? tree(entryRows(at, main.name, read)) : cardNote("main holds no files yet."))];
};
