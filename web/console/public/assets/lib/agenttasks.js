// An agent's tasks (lib/agentpage.js), at /<organization>/agents/<agent ID>/tasks: each with what came of it, who gave it, when
// and what it spent, the newest first, over what became of those of the month. Its words are lib/sentences/agent.js's.

import { activeTask, hiddenTask, lasted, taskPage, taskStatuses } from "./agent.js";
import { apiPage } from "./api.js";
import { h } from "./dom.js";
import { ago, money, shownTask, whenExactly } from "./format.js";
import { principalParts } from "./principal.js";
import { monthOutcomes, taskEnded, taskGiven } from "./sentences/agent.js";
import { firstLine, keyedTitle } from "./sentences/agents.js";
import { subjectLine } from "./subjectline.js";
import { secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { emptyCard, failure, listOf, listRow, rowAside } from "./ui/containers.js";
import { statusIcon, statusWord } from "./ui/status.js";

// shownStep is how many tasks show at first, and how many more each time the viewer asks for more.
const shownStep = 25;

// tasksPart draws the part of page, which lib/agentpage.js read. It keeps how many tasks show, those it read and where the rest
// goes on, in page.kept, so that a task that leaves the newest page as others are given stays in the list.
export function tasksPart({ org, agent, tasks, next, standing, kept }) {
  if (!tasks.length) return emptyCard("list-checks", "No task yet", "What " + agent.name + " is given shows here, with what came of it.");
  const oldest = tasks.at(-1).number, el = h("div", { class: "agent-column" });
  // Tasks that it never read stand between the newest page and what it kept, once the two no longer meet: it starts over.
  kept.read = kept.read?.tasks[0].number >= oldest ? { tasks: [...tasks, ...kept.read.tasks.filter((t) => t.number < oldest)], next: kept.read.next } : { tasks: [...tasks], next };
  kept.shownCount ??= shownStep;
  const draw = () => {
    const { el: refused, fail } = failure();
    const { tasks: all, next: rest } = kept.read, hasMore = all.length > kept.shownCount || rest;
    const more = hasMore ? secondaryButton("Show more", { size: "m", onclick: async () => {
      if (all.length < kept.shownCount + shownStep && rest) {
        showBusy(more);
        try {
          const page = await apiPage(rest);
          // Another draw may have read on from there meanwhile, or started over.
          if (kept.read.next === rest) kept.read = { tasks: [...kept.read.tasks, ...page.data.tasks.map((t) => shownTask(t))], next: page.next };
        } catch (err) {
          showReady(more);
          return fail(err);
        }
      }
      kept.shownCount += shownStep;
      draw();
    } }) : null;
    el.replaceChildren(listOf(all.slice(0, kept.shownCount).map((t) => taskRow(org, t)), { flush: true }), refused, h("div", { class: "agent-foot" }, standing.month ? h("p", {}, monthOutcomes(standing.month)) : null, more));
  };
  draw();
  return el;
}

// taskRow is one of the tasks: its title, over what the agent said of it or why it ended, its state, who gave it, when, how
// long it took, and what it spent. It opens the task, unless somebody asked it in private.
function taskRow(org, t) {
  const [tone, glyph, word] = taskStatuses[t.state], said = t.state === "succeeded" ? firstLine(t.summary) : t.reason ?? "";
  const moment = t.endedAt && t.startedAt ? ago(t.endedAt) + ", in " + lasted(t.startedAt, t.endedAt) : t.startedAt && activeTask(t) ? "for " + lasted(t.startedAt, Date.now()) : ago(t.endedAt ?? t.createdAt);
  return listRow({ lead: statusIcon(tone, glyph), title: subjectLine(keyedTitle(t)), meta: said ? subjectLine(said) : null, ...(hiddenTask(t) ? {} : { href: taskPage(org, t) }) },
    h("span", { class: "agent-row-stands" }, statusWord(tone, null, taskEnded(t, word))), rowAside(taskGiven(t, { who: (principal) => principalParts(principal).name }), { class: "agent-row-given" }),
    rowAside(moment, { class: "agent-row-when", title: whenExactly(t.endedAt ?? t.startedAt ?? t.createdAt) }), rowAside(t.state === "queued" || hiddenTask(t) ? "\u2013" : money(t.spentUSD), { class: "agent-row-spend" }));
}
