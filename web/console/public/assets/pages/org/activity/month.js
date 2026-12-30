import { taskPage } from "../../../lib/agent.js";
import { api } from "../../../lib/api.js";
import { h } from "../../../lib/dom.js";
import { dayLabel, money, plural } from "../../../lib/format.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { periodAt, periodChoices } from "../../../lib/periods.js";
import { jobsOf, monthInNumbers, perTask, standing, tasksOf } from "../../../lib/sentences/month.js";
import { base } from "../../../lib/state.js";
import { link, segmentedControl } from "../../../lib/ui/actions.js";
import { card, cardBody, cardFootnote, cardNote, hero } from "../../../lib/ui/containers.js";
import { amountCell, amountMeter, bars, codeCell, numberCell, rowOfCounts, table, tableBody, tableHead, tableRow } from "../../../lib/ui/data.js";

// nav puts the month in the menu of the organization's name, under Activity (lib/island.js).
export const nav = { label: "The month in numbers", order: 6, icon: "activity", inMenu: "always" };
// allowed keeps the month, its spend among it, to members.
export const allowed = (can) => can("org.read");
export const crumbs = [{ label: "The month" }];
export const view = "organization.month";
export const hint = "Ask about the month: \u201cwhich task cost the most?\u201d";

const amountOf = (n) => n.toLocaleString("en");

// The month in numbers, at activity/month: what an organization's agents and jobs did and cost over a period, this month
// unless the address names another, in the browser's time zone. It opens with the sentence that says so, over how the
// organization stands now; then the tasks, the spend and the job minutes by day, each over what is worth knowing of it;
// then the repositories they went to. It follows the figures while it shows, but the spend it is held against and the
// dearest task, which are read once each draw and left out where they can't be. order is how the repositories are sorted.
export default async function show({ org, main }, order = { name: "Spend", descending: true }) {
  const period = periodAt(new URLSearchParams(location.search).get("period"));
  const path = "/orgs/" + org.slug, zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const overviewOf = (days) => path + "/overview?" + new URLSearchParams({ ...days, zone });
  const [{ data: overview, tag }, before, spend] = await Promise.all([readTagged(overviewOf(period.days)), api("GET", overviewOf(period.daysBefore)).catch(() => null),
    period.month ? api("GET", path + "/spend?" + new URLSearchParams({ month: period.month, zone })).catch(() => null) : null]);
  // The viewer may have picked another period meanwhile, which draws itself.
  if (periodAt(new URLSearchParams(location.search).get("period")).key !== period.key) return;
  const again = () => show({ org, main }, order);
  const [now, rest] = monthInNumbers(period, overview, before);
  const { totals, byRepository } = overview;
  main.replaceChildren(h("div", { class: "month" }, hero(now, rest, { end: periodControl(org, period, again) }), standingOf(org, period, overview),
    totals.tasks || totals.jobs ? h("div", { class: "month-figures" }, tasksCard(overview), spendCard(org, period, overview, spend), jobsCard(period, overview)) : null,
    byRepository.length || totals.tasks || totals.jobs ? whereItWent(org, byRepository, order) : null));
  const drawn = main.firstElementChild, still = () => drawn.isConnected;
  followLists([[overviewOf(period.days), tag]], still, () => drawAgain(again, still));
}

// periodControl picks the period, which the address keeps, and draws it again in place.
const periodControl = (org, period, again) => segmentedControl("Period", periodChoices, period.key, (key) => {
  history.replaceState(history.state, "", base + org.slug + "/activity/month" + (key ? "?period=" + key : ""));
  return again();
});

// standingOf are the Counts of how the organization stands, each a link to what it counts.
function standingOf(org, period, overview) {
  const { repositories, branches, issues, people, agents } = standing(period, overview);
  const counted = (glyph, [amount, words], to) => ({ glyph, amount: amountOf(amount), words, href: base + org.slug + to, "data-nav": "" });
  return rowOfCounts("The organization now", [counted("folder-git-2", repositories, "/repos"), counted("git-branch", branches, "/activity"), ...(issues ? [counted("circle-dot", issues, "/issues")] : []),
    counted("users", people, "/settings/members"), counted("bot", agents, "/agents")]);
}

// figureCard is a large Card of a figure by day, as Bars, over what is worth knowing of it.
const figureCard = (byDay, ...words) => card({ large: true }, cardBody(byDay), words.some(Boolean) ? cardFootnote(words) : null);
// byDay are the period's days as Bars takes them, with the amount and the words that of answers of each.
const byDay = (days, amount, says) => days.map((day) => ({ name: dayLabel(day.date), amount: Number(amount(day)), says: says(day) }));

// tasksCard, spendCard and jobsCard are the period's three figures: agents' work and money in violet, machines' in ink.
function tasksCard(overview) {
  const { totals, days, outcomes } = overview;
  return figureCard(bars("Tasks agents took", amountOf(totals.tasks), (totals.tasks === 1 ? "task" : "tasks") + ", " + amountOf(outcomes.succeededCount) + " succeeded",
    byDay(days, (day) => day.tasks, (day) => plural(day.tasks, "task")), { tone: "ai", large: true, headingLevel: 2 }), tasksOf(overview));
}
function spendCard(org, period, overview, spend) {
  const { totals, days } = overview;
  const dearest = spend?.agents.filter((a) => a.costliestTask).sort((a, b) => b.costliestTask.spentUSD - a.costliestTask.spentUSD)[0];
  const words = [perTask(period, overview), dearest ? ["The dearest was ", link(dearest.costliestTask.title, taskPage(org, dearest.costliestTask, dearest.agent.id), { "data-nav": "" }), ", at " + money(dearest.costliestTask.spentUSD) + "."] : null,
    period.key ? null : link("By agent and by model", base + org.slug + "/agents/quotas", { "data-nav": "" })].filter(Boolean);
  return figureCard(bars("What agents spent", money(totals.spentUSD), "over " + plural(totals.tasks, "task"),
    byDay(days, (day) => day.spentUSD, (day) => money(day.spentUSD)), { tone: "ai", large: true, headingLevel: 2 }), ...words.flatMap((part, i) => (i ? [" ", part] : [part])));
}
function jobsCard(period, overview) {
  const { totals, days } = overview;
  return figureCard(bars("Minutes jobs ran", amountOf(totals.jobMinutes), "over " + plural(totals.jobs, "job"),
    byDay(days, (day) => day.jobMinutes, (day) => amountOf(day.jobMinutes) + " min"), { large: true, headingLevel: 2 }), jobsOf(period, overview));
}

// The columns of the repositories' figures, each with what it sorts by, and how a cell shows it: as a number, or as an
// amount in tone beside the most of its column.
const columns = [
  { name: "Repository", of: (r) => r.repository },
  { name: "Commits", number: true, of: (r) => r.commits }, { name: "Merged", number: true, of: (r) => r.merged },
  { name: "Tasks", amount: true, of: (r) => r.tasks, tone: "ai" }, { name: "Spend", amount: true, of: (r) => Number(r.spentUSD), says: money, tone: "ai" },
  { name: "Job minutes", amount: true, of: (r) => r.jobMinutes },
];

// whereItWent is the large Card of the repositories that the viewer reads and that saw anything in the period, sorted by
// the column that order names, which a press on another one's name changes: by its largest first, but the names from A.
function whereItWent(org, repositories, order) {
  if (!repositories.length) return card({ large: true, title: "Where it went" }, cardNote("None of it was in a repository that you read."));
  const most = new Map(columns.map(({ name, amount, of }) => [name, amount ? Math.max(...repositories.map(of)) : 0]));
  const cellOf = (r, { name, amount, of, says = amountOf, tone }) => (amount ? amountCell(amountMeter(name + " of " + r.repository, says(of(r)), most.get(name) ? of(r) / most.get(name) : 0, { tone, whole: "the most" })) : numberCell(amountOf(of(r))));
  const rows = new Map(repositories.map((r) => [r, tableRow([codeCell(h("a", { href: base + org.slug + "/" + r.repository, "data-nav": "" }, r.repository), { cut: true }), columns.slice(1).map((column) => cellOf(r, column))])]));
  const sortBy = ({ name }) => {
    Object.assign(order, order.name === name ? { descending: !order.descending } : { name, descending: name !== "Repository" });
    listing.querySelector("thead").replaceWith(tableHead(headed()));
    listing.querySelectorAll(".table-sort")[columns.findIndex((column) => column.name === name)].focus();
    body.replaceChildren(...sorted());
  };
  const headed = () => columns.map(({ name, number, amount }) => ({ name, number, amount, sorted: name !== order.name ? null : order.descending ? "descending" : "ascending", sort: () => sortBy({ name }) }));
  const sorted = () => {
    const { of } = columns.find(({ name }) => name === order.name), direction = order.descending ? -1 : 1;
    const compared = (a, b) => (typeof of(a) === "string" ? of(a).localeCompare(of(b)) : of(a) - of(b));
    return [...repositories].sort((a, b) => direction * compared(a, b) || a.repository.localeCompare(b.repository)).map((r) => rows.get(r));
  };
  const body = tableBody(sorted()), listing = table("Where it went", headed(), body, { class: "month-repositories" });
  return card({ large: true, title: "Where it went", actions: h("span", { class: "month-hint" }, "Click a column to sort by it") }, listing);
}
