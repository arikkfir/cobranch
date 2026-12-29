// How many requests the shell and a page of the Console may hold open, for the check of every page (check.js). The design
// says why, and its table "Pages over the budget" is the one list of the pages that may hold more, until the slice that
// owns each brings it down (docs/cobranch/designs/flow.mdx, "Held requests").
import { readFileSync } from "node:fs";
import { join } from "node:path";

// shellLimit is 2 once the island replaces today's sidebar, which holds 7 and so would fail every run.
export const shellLimit = Infinity;
const pageLimit = 3;

// addressParts are what the parts in angle brackets of an address in the table, such as <repo>, stand for on the demo
// data. An ID is the * that check.js puts in its place.
const addressParts = { org: "(acme|orchard)", repo: "(website|storefront|handbook)", KEY: "[A-Z]+-\\d+", name: "[^?]+", sha: "[0-9a-f]+", id: "\\*" };

// patternOf matches the paths of the pages at an address of the table.
const patternOf = (address) => new RegExp("^" + address.replace(/[.?]/g, "\\$&").replace(/<(\w+)>/g, (_, part) => addressParts[part]) + "$");

// readTable answers the rows of the table in the design's section of that title, each its cells by their column's title.
function readTable(title) {
  const design = readFileSync(join(import.meta.dirname, "../../../../docs/cobranch/designs/flow.mdx"), "utf8");
  const section = design.split(`\n#### ${title}\n`)[1]?.split("\n#")[0];
  if (!section) throw new Error(`flow.mdx has no section "${title}"`);
  const [titles, , ...rows] = section.split("\n").filter((line) => line.startsWith("|"))
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  return rows.map((cells) => Object.fromEntries(titles.map((columnTitle, n) => [columnTitle, cells[n]])));
}

// exceptions are the budgets above pageLimit that the table gives: a page's alone, and its own with its conversation
// beside it. mostHeldCount is the most that the pages of one held in this run.
export const exceptions = readTable("Pages over the budget").flatMap((row) => {
  const patterns = [...row.Address.matchAll(/`([^`]+)`/g)].map(([, address]) => patternOf(address));
  return [{ conversationShown: false, limit: Number(row.Holds) }, { conversationShown: true, limit: Number(row["With its conversation"]) }]
    .filter(({ limit }) => limit > pageLimit).map((budget) => ({ ...budget, addresses: row.Address, patterns, mostHeldCount: 0 }));
});

// limitOf answers how many requests the page at path may hold, with or without its conversation beside it, and notes that
// it holds heldCount.
export function limitOf(path, conversationShown, heldCount) {
  const exception = exceptions.find((e) => e.conversationShown === conversationShown && e.patterns.some((pattern) => pattern.test(path)));
  if (!exception) return pageLimit;
  exception.mostHeldCount = Math.max(exception.mostHeldCount, heldCount);
  return exception.limit;
}
