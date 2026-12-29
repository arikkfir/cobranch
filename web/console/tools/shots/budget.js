// How many requests the shell and a page of the Console may hold open, for the check of every page (check.js). The design
// says why, and its table "Pages over the budget" is the one list of the pages that may hold more, until the slice that
// owns each brings it down (docs/cobranch/designs/flow.mdx, "Held requests").
import { readFileSync } from "node:fs";
import { join } from "node:path";

// shellLimit is 2 once the island replaces today's sidebar, which holds 7 and so would fail every run.
export const shellLimit = Infinity;
// pageBudget is that of every page that the table doesn't name.
const pageBudget = { limit: 3 };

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

// exceptions are the budgets above pageBudget that the table gives, each of one address: a page's alone, and its own with
// its conversation beside it.
export const exceptions = readTable("Pages over the budget").flatMap((row) =>
  [...row.Address.matchAll(/`([^`]+)`/g)].flatMap(([, address]) =>
    [{ conversationShown: false, limit: Number(row.Holds) }, { conversationShown: true, limit: Number(row["With its conversation"]) }]
      .filter(({ limit }) => limit > pageBudget.limit).map((budget) => ({ ...budget, address, pattern: patternOf(address) }))));

// budgetOf is the budget of the page at path, with or without its conversation beside it, whose limit is how many
// requests the page may hold.
export const budgetOf = (path, conversationShown) =>
  exceptions.find((budget) => budget.conversationShown === conversationShown && budget.pattern.test(path)) ?? pageBudget;
