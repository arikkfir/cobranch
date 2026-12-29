import { h } from "../../lib/dom.js";
import { calendarDay, dayLabel, plural } from "../../lib/format.js";
import { icon } from "../../lib/icons.js";
import { pageHeading } from "../../lib/layout.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { popover } from "../../lib/menu.js";
import { go } from "../../lib/router.js";
import { base } from "../../lib/state.js";
import { primaryButton, secondaryButton } from "../../lib/ui/actions.js";
import { card, cardBody, cardNote, emptyCard, emptyState, waysForward } from "../../lib/ui/containers.js";
import { bars, cellLed, codeCell, figure, numberCell, table, tableBody, tableRow } from "../../lib/ui/data.js";

export const nav = { label: "Overview", order: 0, icon: "house" };
// allowed keeps the Overview, its spend among it, to members: a visitor's home is the repositories (lib/organization.js).
export const allowed = (can) => can("org.read");
export const crumbs = [{ label: "Overview" }];
export const view = "organization";

// The periods the Overview shows, This month the default: its key in the address, the button's label, how the
// description and the cards' captions name it, how a sub-line or a chart's total does, and the days it asks for, from
// first to last as the browser's calendar reads them (none for the server's default, this month so far).
const periods = [
  { key: "", label: "This month", phrase: "this month", short: "this month", caption: "this month", days: () => ({}) },
  { key: "last-month", label: "Last month", phrase: "last month", short: "last month", caption: "last month",
    days: (now) => ({ from: calendarDay(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: calendarDay(new Date(now.getFullYear(), now.getMonth(), 0)) }) },
  { key: "last-30-days", label: "Last 30 days", phrase: "in the last 30 days", short: "in 30 days", caption: "last 30 days",
    days: (now) => ({ from: calendarDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)), to: calendarDay(now) }) },
];
const periodOf = () => periods.find((p) => p.key === new URLSearchParams(location.search).get("period")) || periods[0];

const count = (n) => n.toLocaleString("en");
const dollars = (amount) => Number(amount).toLocaleString("en", { style: "currency", currency: "USD" });
const repositories = (n) => count(n) + (n === 1 ? " repository" : " repositories");

// heading is the Overview's Page header: the organization over the period, which show completes with its counts, and
// the button that picks the period.
export const heading = ({ org }) => {
  const p = periodOf();
  return pageHeading({ title: "Overview", description: org.name + " " + p.phrase, actions: [periodButton(org, p)] });
};

// periodButton opens the Menu of the periods, the one shown checked; picking one shows the Overview over it.
function periodButton(org, period) {
  const button = secondaryButton(period.label, { size: "m", glyph: "calendar", menu: true });
  button.addEventListener("click", () => popover(button, "end", (close) => periods.map((p) => h("button", {
    class: "menu-item", type: "button", role: "menuitemradio", "aria-checked": String(p === period),
    onclick: () => { close(); go("/" + org.slug + (p.key ? "?period=" + p.key : ""), true); } }, h("span", {}, p.label)))));
  return button;
}

// An organization's Overview over a period, in the browser's time zone: how its work stands as Figures, its tasks, spend
// and job minutes by day as Bars, and the repositories the viewer reads that saw anything, costliest first; or
// what would give it something to count while it has nothing. It follows the figures while it shows.
export default async function show({ org, main, can, head }) {
  const p = periodOf();
  const query = new URLSearchParams({ ...p.days(new Date()), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const path = "/orgs/" + org.slug + "/overview?" + query;
  const { data: o, tag } = await readTagged(path);
  const description = head?.querySelector(".page-header-description");
  if (!o.repositories && !o.totals.tasks && !o.totals.jobs && !o.issues?.openCount) {
    if (description) description.textContent = [org.name, plural(o.members, "member"), "no repositories yet"].join(" · ");
    head?.querySelector(".page-header-actions")?.replaceChildren();
    main.replaceChildren(nothingYet(org, can));
  } else {
    if (description) description.textContent = [org.name + " " + p.phrase, plural(o.members, "member"), repositories(o.repositories), plural(o.agents, "agent")].join(" · ");
    head?.querySelector(".page-header-actions")?.replaceChildren(periodButton(org, p));
    main.replaceChildren(h("div", { class: "overview" }, stats(o, p), charts(o, p), byRepository(org, o, p)));
  }
  const drawn = main.firstElementChild;
  const still = () => drawn.isConnected;
  followLists([[path, tag]], still, () => drawAgain(() => show({ org, main, can, head }), still));
}

// nothingYet is what an organization shows until a repository, an issue or a task gives it something to count: the Ways
// forward that the viewer's permissions open, or an Empty state for a viewer who has none.
export function nothingYet(org, can) {
  const to = (path) => ({ size: "m", href: base + org.slug + path, "data-nav": "" });
  const ways = [
    can("repos.create") ? emptyState("folder-git-2", "Bring code", "Start with a repository. Counters and charts fill in here once it has commits, issues or agent tasks.",
      primaryButton("New repository", { glyph: "plus", ...to("/new") }), { tone: "info" }) : null,
    can("org.members.manage") ? emptyState("users", "Bring people", "They sign in with the address you invite. Each gets a role, which you can change later.",
      secondaryButton("Invite people", to("/settings/members"))) : null,
    can("agents.create") ? emptyState("bot", "Bring agents", "An agent is a member that works: it reads issues, pushes branches and reviews.",
      secondaryButton("New agent", to("/agents")), { tone: "ai" }) : null].filter(Boolean);
  return ways.length ? waysForward(...ways) : emptyCard("folder-git-2", "Nothing to count yet", "Counters and charts fill in once a repository has commits, issues or agent tasks.");
}

// inCard is a Card of content alone.
const inCard = (content) => card({}, cardBody(content));

// stats are the Overview's figures: open issues, for a viewer who reads them, with those opened in the period; the
// branches Ready and Blocked; the agents at work and the tasks queued; and the period's spend and job minutes.
const stats = (o, p) => h("div", { class: "overview-stats" },
  o.issues ? inCard(figure("Open issues", count(o.issues.openCount), "+" + count(o.issues.openedCount) + " " + p.short)) : null,
  inCard(figure("Branches ready", count(o.readyBranches), count(o.blockedBranches) + " blocked", { tone: o.blockedBranches ? "warning" : null })),
  inCard(figure("Agents working", count(o.workingAgents) + " of " + count(o.agents), plural(o.queuedTasks, "task") + " queued", { tone: o.queuedTasks ? "ai" : null })),
  inCard(figure("Agent spend", dollars(o.totals.spentUSD), "across " + plural(o.totals.tasks, "task"))),
  inCard(figure("Job minutes", count(o.totals.jobMinutes), "across " + plural(o.totals.jobs, "job"))));

// charts are the period's tasks, spend and job minutes by day: agents' work and money in violet, machines' in ink.
const charts = (o, p) => h("div", { class: "overview-charts" },
  inCard(bars("Tasks per day", count(o.totals.tasks), p.short, o.days.map((d) => ({ name: dayLabel(d.date), amount: d.tasks, says: plural(d.tasks, "task") })), { tone: "ai", headingLevel: 2 })),
  inCard(bars("Spend per day", dollars(o.totals.spentUSD), p.short, o.days.map((d) => ({ name: dayLabel(d.date), amount: Number(d.spentUSD), says: dollars(d.spentUSD) })), { tone: "ai", headingLevel: 2 })),
  inCard(bars("Job minutes per day", count(o.totals.jobMinutes), p.short, o.days.map((d) => ({ name: dayLabel(d.date), amount: d.jobMinutes, says: count(d.jobMinutes) + " min" })), { headingLevel: 2 })));

// byRepository is the Card of the repositories the viewer reads that saw anything in the period, costliest first:
// each one's commits, merges, tasks, spend and job minutes.
function byRepository(org, o, p) {
  const columns = ["Repository", { name: "Commits", number: true }, { name: "Merged", number: true }, { name: "Tasks", number: true }, { name: "Spend", number: true, sorted: "descending" }, { name: "Job minutes", number: true }];
  const row = (r) => tableRow([codeCell(cellLed(icon("folder-git-2"), r.repository, { href: base + org.slug + "/" + r.repository, "data-nav": "" })),
    [count(r.commits), count(r.merged), count(r.tasks), dollars(r.spentUSD), count(r.jobMinutes)].map((v) => numberCell(v))]);
  return card({ title: "By repository", meta: p.caption }, o.byRepository.length ? table("By repository", columns, tableBody(o.byRepository.map(row)), { class: "overview-repositories" })
      : cardNote("Nothing happened in the repositories you read " + p.phrase + "."));
}
