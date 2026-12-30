// The plans that wait for a yes on an epic's page (Figma "A plan opened from its row"): under the row of the issue that one is for, a line
// that says so, whose button opens the plan there, to answer it without leaving the epic. The plan's card is that of its issue's page
// (lib/plancard.js), and is read once it opens.

import { directsAgents } from "./agentatwork.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { drawItems, issueAPIPath } from "./issuegroups.js";
import { planCard } from "./plancard.js";
import { waitingPlan } from "./sentences/journey.js";
import { secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";
import { cell, tableRow } from "./ui/data.js";

// planRow is the row under that of issue in the table t of an epic's issues, across its columnCount columns, null while no plan of it
// waits. A plan that is open stays so while its issue's row is drawn again, and one that somebody else answered stays while it holds what
// the viewer wrote.
export function planRow(t, issue, columnCount) {
  t.plans ??= new Map();
  const number = issue.drive?.waitingPlan, shown = t.plans.get(issue.number), isKept = shown && (shown.number === number || holdsWords(shown.el));
  if (!isKept && !number) {
    t.plans.delete(issue.number); // the next agent numbers its plans from 1 again
    return null;
  }
  const el = isKept ? shown.el : planOf(t, issue, number);
  if (!isKept) t.plans.set(issue.number, { number, el });
  return tableRow([cell(el, { colspan: String(columnCount), class: "epic-plan-cell" })], { class: "epic-plan-row" });
}

const holdsWords = (el) => Boolean(el.querySelector("textarea"));

// planOf is the line of plan number of issue, or the plan itself while it is open.
function planOf(t, issue, number) {
  const can = (p) => t.can(p, issue), directs = directsAgents(can), el = h("div"), name = issue.assignee?.displayName ?? "Its agent", path = issueAPIPath(t, issue);
  const close = () => {
    el.replaceChildren(line);
    open.focus();
  };
  // refresh hears that the plan was answered, and says says when somebody else did so first. The row goes once the table
  // reads its issue again, or once the viewer is done with the words that kept it.
  const refresh = (says) => {
    const isKept = holdsWords(el);
    el.replaceChildren(noticeWith({ tone: says ? "warning" : "success", title: says?.title, text: says ? says.text ?? says : "Plan " + number + " is answered." }));
    if (isKept) drawItems(t);
  };
  const read = async () => {
    showBusy(open);
    try {
      const drive = await api("GET", path + "/drive"), plan = waitingPlan(drive);
      if (plan?.number !== number) return refresh("Plan " + number + " was answered meanwhile.");
      const message = plan.body ? await api("GET", path + "/chat/threads/" + plan.threadID + "/messages/" + plan.messageID) : null;
      el.replaceChildren(...planCard({ org: t.org, issue, can, path, refresh }, drive, message, {}, { onClose: close }).els);
      el.querySelector("button").focus({ preventScroll: true });
    } catch (err) {
      t.fail(err);
    } finally {
      showReady(open);
    }
  };
  const open = secondaryButton("Read the plan", { size: "s", onclick: read });
  const line = h("div", { class: "epic-plan-line" + (directs ? " tone-warning" : "") }, icon("hand"), h("p", { class: "epic-plan-words" }, name + "\u2019s plan " + number + " waits for a " + (directs ? "yes" : "person")), open);
  el.append(line);
  return el;
}
