// What an agent does in a task, step by step and in words (lib/ui/code.js deed), as the agent's page (lib/agentnow.js) and its
// issue's (lib/journey.js) show its latest steps from the task's transcript (lib/transcriptsteps.js). The whole of it is on the task's page (lib/transcript.js).

import { activeTask, taskPage } from "./agent.js";
import { h } from "./dom.js";
import { ago, clock, plural } from "./format.js";
import { deedOf } from "./sentences/agent.js";
import { follows } from "./state.js";
import { callText, commandOutput, earlierCount, shell } from "./terminal.js";
import { callNote, keepTranscript, stepsOf } from "./transcriptsteps.js";
import { link } from "./ui/actions.js";
import { deed, deedsOf } from "./ui/code.js";
import { card, well } from "./ui/containers.js";

// deedsOfTask draws the latest steps of task t of org in el, which stays hidden while there is none to show, and turn, the turn
// it is on. It reads its transcript and follows it until the task ends or the viewer leaves the page. redraw takes the task as
// it is now. The steps that the viewer opened stay open. title, note and all, the words of the link to the whole, say what they are,
// stepCount how many show, and with isTimed each says when it was rather than how it went.
export function deedsOfTask(org, t, { title = "What it does, step by step", note, all = "All of its transcript", stepCount = 8, isTimed = false } = {}) {
  const path = "/orgs/" + org.slug + "/tasks/" + t.number, { entries, isReadable, read, follow } = keepTranscript(), opened = new Set();
  let task = t;
  const list = h("div", {}), turn = h("span", { hidden: true });
  const el = h("section", { class: "agent-deeds", "aria-labelledby": "agent-deeds-title", hidden: true }, h("header", {}, h("h2", { id: "agent-deeds-title" }, title), note ? h("span", { class: "agent-deeds-note" }, note) : null, link(all, taskPage(org, t), { "data-nav": "" })), card({}, list));
  const redraw = (now) => {
    task = now ?? task;
    const steps = stepsOf(entries, task).filter(({ kind, subagent }) => /^(think|say|call)$/.test(kind) && !subagent).slice(-stepCount), turnCount = entries.filter(({ kind }) => kind === "turn").length;
    el.hidden = !isReadable() || !steps.length;
    turn.hidden = !isReadable() || !turnCount;
    turn.replaceChildren("Turn ", h("strong", {}, turnCount.toLocaleString("en")));
    list.replaceChildren(deedsOf(steps.map((step) => deedRow(step, task, opened, isTimed))));
  };
  const stop = new AbortController();
  follows(stop, "own");
  read(path).then(() => { redraw(); return activeTask(task) && !stop.signal.aborted ? follow(path, redraw, stop.signal) : null; }).catch(() => {}); // the page says the rest without its steps
  return { number: t.number, el, turn, redraw };
}

// wentOf says how a call went, and how much it answered where that is what it was made for.
const wentOf = (step, task) => (!step.result || step.result.error || [shell, "read", "grep", "glob"].includes(step.call.name) ? callNote(step, task) : "");

// whenOf is when a step was, as its row says it: now while it runs, else how long ago, or at what time once its task ended.
const whenOf = (step, task, running) => (running ? "now" : activeTask(task) ? ago(step.at) : clock(step.at));

// deedRow is a step as a Deed, which opens to what came of it, or to all of what the model thought or said.
function deedRow(step, task, opened, isTimed) {
  const running = step.kind === "call" && !step.result && activeTask(task), said = deedOf(step, running), content = cameOf(step, said);
  return deed({ ...said, running, went: isTimed && !step.result?.error ? whenOf(step, task, running) : step.kind === "call" ? wentOf(step, task) : "", failed: Boolean(step.result?.error) },
    content.length ? { content, open: opened.has(step.key), toggle: (open) => { if (open) opened.add(step.key); else opened.delete(step.key); } } : null);
}

// cameOf is what a step opens to: the last lines of what a call answered, after what it asked where that isn't all said, or
// the words of a thought longer than its line.
function cameOf({ kind, text, call, result }, { what }) {
  if (kind !== "call") return text.trim() === what ? [] : [well(text.trim())];
  if (!result) return [];
  const { text: answered, failure } = call.name === shell ? commandOutput(result) : { text: (result.text ?? "").trimEnd(), failure: "" }, lines = answered ? answered.split("\n") : [];
  const leftCount = earlierCount(lines.length);
  return [call.name === shell || !callText(call.arguments) ? null : well(callText(call.arguments), { code: true }), leftCount ? h("p", { class: "agent-deeds-left" }, plural(leftCount, "earlier line") + " on the task\u2019s page") : null,
    lines.length ? well(lines.slice(leftCount).join("\n"), { code: true }) : null, failure ? h("p", { class: "agent-deeds-left" }, failure) : null].filter(Boolean);
}
