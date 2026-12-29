import { agentCell, micros, providerName, spendReport, taskPage, tokens, usd } from "../../../lib/agent.js";
import { h } from "../../../lib/dom.js";
import { agentSpend } from "../../../lib/sentences/month.js";
import { card, cardFootnote, hero } from "../../../lib/ui/containers.js";
import { amountCell, amountMeter, cell, cellNothing, codeCell, limitTone, meter, numberCell, table, tableBody, tableRow } from "../../../lib/ui/data.js";

// hasHero says that the tab opens with a sentence of its own, in place of the Agents page's title and tabs.
export const tab = { label: "Spend this month", order: 20, hasHero: true };
export const view = "organization.agents-quotas";

// Spend this month, at agents/quotas, is what the organization's agents spent this month, in the viewer's time zone: the
// sentence that says so, then each agent's tasks and spend, with its dearest task against its cap, and each model's tasks,
// tokens and cost, dearest first. The counts and the sums are the organization's, tasks the viewer can't see included;
// the dearest task is named only where the viewer sees it.
export default async function show({ org, main }) {
  const report = await spendReport(org), { agents, models } = report;
  const [now, rest] = agentSpend(new Date(report.since).toLocaleDateString("en", { month: "long", timeZone: report.zone }), report);
  main.replaceChildren(h("div", { class: "quotas" }, hero(now, rest),
    agents.length ? card({ large: true, title: "By agent" }, agentTable(org, dearestFirst(agents)), cardFootnote("A task ends at its agent\u2019s cap. Nothing limits a month yet.")) : null,
    models.length ? card({ large: true, title: "By model" }, modelTable(dearestFirst(models))) : null));
}

// dearestFirst is list, of agents or of models, by what each spent.
const dearestFirst = (list) => [...list].sort((a, b) => micros(b.spentUSD) - micros(a.spentUSD));
// spentCell is what one of list spent, beside the most that any of them did.
const spentCell = (name, one, list) => {
  const spent = micros(one.spentUSD), most = micros(list[0].spentUSD);
  return amountCell(amountMeter("Spent by " + name, usd(spent), most ? spent / most : 0, { tone: "ai", whole: "the most" }));
};

// dearestMeter is an agent's dearest task this month, a link, against its cap (Meter): warning from 80% of it, danger
// once reached, which fails the task; an uncapped agent's against the month's dearest task, dearest.
function dearestMeter(org, a, dearest) {
  if (!a.costliestTask) return cellNothing(a.tasks ? "None you see" : undefined);
  const cost = micros(a.costliestTask.spentUSD), cap = a.cap ? micros(a.cap) : 0, share = cap ? cost / cap : dearest ? cost / dearest : 0;
  const { number, title } = a.costliestTask;
  return meter("#" + number + " " + title, usd(cost), !cap ? "" : share >= 1 ? " · cap reached, task failed" : " · " + Math.round(share * 100) + "%", share,
    { tone: cap ? limitTone(share, "ai") : "ai", whole: cap ? "its cap" : "the month\u2019s dearest task", href: taskPage(org, a.costliestTask, a.agent.id), "data-nav": "", title, class: "quota" });
}

// numberColumn is a column of figures, called name, and spentColumn that of what each row spent, which sorts them.
const numberColumn = (name) => ({ name, number: true });
const spentColumn = { name: "Spent", amount: true, sorted: "descending" };

// agentTable is each agent's month: its tasks, what they spent in all and each on average, its cap, and its dearest.
function agentTable(org, agents) {
  const dearest = Math.max(...agents.map((a) => (a.costliestTask ? micros(a.costliestTask.spentUSD) : 0)));
  const row = (a) => tableRow([
    agentCell(org, a.agent, h("code", {}, a.model || "No model")), numberCell(a.tasks.toLocaleString("en")), spentCell(a.agent.displayName, a, agents),
    numberCell(a.tasks ? usd(micros(a.spentUSD) / a.tasks) : cellNothing()), numberCell(a.cap ? usd(micros(a.cap)) : cellNothing("None")), cell(dearestMeter(org, a, dearest))]);
  return table("By agent", ["Agent", numberColumn("Tasks"), spentColumn, numberColumn("Per task"), numberColumn("Cap per task"), "Dearest task, against its cap"], tableBody(agents.map(row)), { class: "quotas-agents" });
}

// modelTable is each model's month: the tasks that called it, the tokens it read, those of them it read from and wrote to
// its provider's cache, the tokens it wrote, and what its calls cost.
function modelTable(models) {
  const counts = (m) => [m.inputTokens, m.cacheReadTokens, m.cacheWriteTokens, m.outputTokens].map((n) => numberCell(n ? tokens(n) : cellNothing()));
  const row = (m) => tableRow([codeCell(m.model, { cut: true }), cell(providerName(m.provider) || cellNothing()), numberCell(m.tasks.toLocaleString("en")), ...counts(m), spentCell(m.model, m, models)]);
  return table("By model", ["Model", "Provider", ...["Tasks", "Input tokens", "From the cache", "To the cache", "Output tokens"].map(numberColumn), spentColumn], tableBody(models.map(row)));
}
