// How many requests the shell and a page of the Console may hold open, for the check of every page (check.js). The design
// says why, and its table "Pages over the budget" is the one list of the pages that may hold more, until the slice that
// owns each brings it down (docs/cobranch/designs/flow.mdx, "Held requests").
import { readFileSync } from "node:fs";
import { join } from "node:path";

// shellLimit is that of the shell: the viewer's organizations, and one list of the menu that is open.
export const shellLimit = 2;
// pageBudget is that of every page that the table doesn't name, and conversationBudget that of the conversation beside a
// page or over it, or of the activity in its place: what is new in it, and on an issue its agent's plan.
const pageBudget = { limit: 3 };
export const conversationBudget = { limit: 2 };

// addressParts are what the parts in angle brackets of an address in the table, such as <repo>, stand for on the demo
// data. An ID is the * that check.js puts in its place.
const addressParts = { org: "(acme|orchard)", repo: "(website|storefront|handbook)", KEY: "[A-Z]+-\\d+", name: "[^?]+", sha: "[0-9a-f]+", id: "\\*" };

// patternOf matches the paths of the pages at an address of the table: its parts in angle brackets by what they stand
// for, and the rest letter for letter. A part that addressParts doesn't have is a mistake in the table.
export const patternOf = (address) => new RegExp("^" + address.split(/(<\w+>)/).map((piece) => {
  const part = piece.match(/^<(\w+)>$/)?.[1];
  if (!part) return piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!Object.hasOwn(addressParts, part)) throw new Error(`flow.mdx, "Pages over the budget": ${address} has an unknown part <${part}>`);
  return addressParts[part];
}).join("") + "$");

// readTable answers the rows of the table in the design's section of that title, each its cells by their column's title.
function readTable(title) {
  const design = readFileSync(join(import.meta.dirname, "../../../../docs/cobranch/designs/flow.mdx"), "utf8");
  const section = design.split(`\n#### ${title}\n`)[1]?.split("\n#")[0];
  if (!section) throw new Error(`flow.mdx has no section "${title}"`);
  const [titles, , ...rows] = section.split("\n").filter((line) => line.startsWith("|"))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  return rows.map((cells) => Object.fromEntries(titles.map((columnTitle, n) => [columnTitle, cells[n]])));
}

// exceptions are the budgets that the table gives, each of the page at one address.
export const exceptions = readTable("Pages over the budget").flatMap((row) =>
  [...row.Address.matchAll(/`([^`]+)`/g)].map(([, address]) => ({ limit: Number(row.Holds), address, pattern: patternOf(address) })));

// budgetOf is the budget of the page at path, whose limit is how many requests the page may hold besides its conversation's.
export const budgetOf = (path) => exceptions.find((budget) => budget.pattern.test(path)) ?? pageBudget;

// splitActivity are paths, those of the requests that a page holds, apart: activityPaths, what is new in its activity, and
// pagePaths, the others.
export function splitActivity(paths) {
  const { true: activityPaths = [], false: pagePaths = [] } = Object.groupBy(paths, (path) => /\/timeline\/updates(\?|$)/.test(path));
  return { activityPaths, pagePaths };
}

// pathsBesides are paths, those of the requests held open, without otherPaths: each of these once, since a page may
// follow a list that its shell or its conversation follows too. One of otherPaths that isn't held takes out one that
// differs in its query alone, since an issue list follows its groups in turns, and may have moved on in between. It goes
// by how many there are, as nothing tells whose a list at the same address is.
export function pathsBesides(paths, otherPaths) {
  const pathsLeft = [...paths], pathnameOf = (path) => path.split("?")[0];
  const withoutOne = (isThatOne) => (path) => {
    const n = pathsLeft.findIndex((left) => isThatOne(left, path));
    if (n >= 0) pathsLeft.splice(n, 1);
    return n < 0;
  };
  otherPaths.filter(withoutOne((left, path) => left === path)).forEach(withoutOne((left, path) => pathnameOf(left) === pathnameOf(path)));
  return pathsLeft;
}
