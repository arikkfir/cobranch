// What Settings · Usage says (pages/org/settings/usage.js): how much of each limit an organization takes, what each repository's
// Git data is of the whole, and what the reader can't read of it.

import { size } from "../format.js";
import { countOf, opening } from "./words.js";

// bytes is a size as limits are written: 1 GiB, 2.5 MiB.
export const bytes = (count) => size(count).replace(".0 ", " ");

// ofLimit is an amount of limit, each a count or, with a unit, a size, whose unit is said once where both have it: 12 of 50,
// 6.1 of 10 GiB, 420 MiB of 1 GiB. A limit of 0 caps nothing, so the amount stands alone.
function ofLimit(amount, limit) {
  if (!limit) return amount;
  const [, unit] = limit.split(" ");
  return (unit && amount.endsWith(" " + unit) ? amount.slice(0, -unit.length - 1) : amount) + " of " + limit;
}

// repositoriesLine says how many repositories there are, of how many, and storedLine how much of a kind is stored, which what
// says. usage is the API's: the amount taken and the limit.
export const repositoriesLine = ({ amount, limit }) => ofLimit(amount.toLocaleString(), limit ? limit.toLocaleString() : "") + (limit && amount >= limit ? ". No more can be made" : "");
export const storedLine = ({ amount, limit }, what) => ofLimit(bytes(amount), limit ? bytes(limit) : "") + ", " + what;

// limitShare is how much of a limit is taken, never rounded up to one that isn't reached, as the settings' tile says it.
export const limitShare = ({ amount, limit }) => Math.floor(100 * amount / limit) + "%";

// wholeShare is how much of whole a part of it is, and says of a small one that there is some.
export function wholeShare(part, whole) {
  const percent = whole ? 100 * part / whole : 0;
  return percent && percent < 1 ? "<1%" : Math.round(percent) + "%";
}

// unreadLine says how many repositories count that the reader can't read, or null where they read them all.
export const unreadLine = (count) => (count > 0 ? opening(count, "repository", "repositories") + " that you can’t read " + (count === 1 ? "counts" : "count") + " too." : null);

// noneWords say why no repository is listed, standing and then why: there is none, or none that the reader may read.
export const noneWords = ({ repositories, gitData }) => (repositories.amount
  ? ["None that you can read.", "The organization’s " + countOf(repositories.amount, "repository holds ", "repositories hold ") + bytes(gitData.amount) + "."]
  : ["No repositories yet.", "What each one holds shows here once there is one."]);
