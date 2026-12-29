// The changes of a live branch, a page of their own under its heading, merge status and Facets (branch.js): Files
// changed, as the Branch · Files changed screens draw it.

import { branchTop } from "./branch.js";
import { branchSubject, headAuthorOf } from "./chat.js";
import { diffView } from "./diff.js";
import { commitReviews, reviewDrafting } from "./reviews.js";
import { me } from "./state.js";

// changePage is the page of the changes of the live branch b, which has a base: its diff with its chat's threads on
// their lines, and the reviews of its head, with the review the viewer is writing.
export async function changePage(ctx, b) {
  const { org, repo, path, at, can, fail } = ctx;
  const top = await branchTop(ctx, b, "changes");
  const drafting = reviewDrafting(path, b, can);
  const branchPath = path + "/branches/" + encodeURIComponent(b.name);
  // Only a signed-in viewer keeps Viewed marks.
  const diff = await diffView(branchPath + "/diff", at, drafting, branchSubject(org, repo, path, at, b.name, can, headAuthorOf(b)), me ? branchPath + "/viewed" : null);
  return [...top, ...diff, b.commit ? commitReviews(path, b.commit, can, fail, { drafting, at }) : null].filter(Boolean);
}
