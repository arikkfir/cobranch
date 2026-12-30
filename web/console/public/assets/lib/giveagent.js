// Giving an issue to an agent, on the issue's page (Figma "What the journey shows", docs/cobranch/designs/issues.mdx, "Agents"):
// a card of the agents that may take it while nobody has it, and the same as a dialog from the page's head. An agent plans
// first, and what follows is said before it is given the issue.

import { worksIn } from "./agent.js";
import { heldIssues } from "./agentfeed.js";
import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { capitalized, money } from "./format.js";
import { icon } from "./icons.js";
import { agentStateOf } from "./issueviews.js";
import { atWork } from "./sentences/issue.js";
import { busySays } from "./sentences/journey.js";
import { countOf } from "./sentences/words.js";
import { aiButton, ghostButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, noticeWith } from "./ui/containers.js";
import { radio } from "./ui/forms.js";
import { agentAvatar } from "./ui/people.js";
import { statusIcon } from "./ui/status.js";

const shownCount = 6; // how many agents show before the rest are asked for

// agentsFor are the agents that the viewer may give page's issue to, none for an epic, on which no agent works, and while one
// works on it.
export const agentsFor = ({ issue, can, choices }) => (issue.kind === "epic" || issue.drive || !can("issues.write") || !can("agents.assign") ? [] : choices.agents.filter((a) => worksIn(a, issue.repository?.id)));

// give assigns page's issue to agent, from the version that the page shows.
const give = ({ path, tag, refresh }, agent) => api("PATCH", path, { assigneeID: agent.id }, { "Content-Type": "application/merge-patch+json", "If-Match": tag }).then(() => refresh(),
  (err) => (err.status === 412 ? refresh("Someone changed it meanwhile: here it is as they left it. Give it again.") : Promise.reject(err)));

// refusedSays is why agent didn't get issue.
const refusedSays = (issue, agent, err) => (err.code === "assignee.readonly"
  ? { title: agent.name + " can\u2019t take it", text: "It reads " + issue.identifier + " and can\u2019t comment on it, so it couldn\u2019t post its plan. Give it a role that writes issues" + (issue.repository ? " in " + issue.repository.slug : "") + ", or pick another agent." }
  : { title: agent.name + " didn\u2019t get it", text: err.message });

// picking is a choice of one of agents for page's issue: el, what they are on now with it, and what happens once picked has it.
// onPick hears of each choice, and picked is the first of them from the start where isPicked.
function picking(page, agents, onPick, isPicked = false) {
  const { org, issue } = page, name = "give-agent", notes = new Map(), then = h("div", { class: "give-agent-then" });
  const row = (a) => {
    const note = h("span", { class: "give-agent-choice-note" }, a.description);
    notes.set(a.id, note);
    return h("label", { class: "give-agent-choice" }, radio({ name, value: a.id, onchange: () => pick(a), class: "give-agent-choice-radio" }), agentAvatar(a.name, { size: 32 }), h("span", {}, h("span", { class: "give-agent-choice-name" }, a.name), note));
  };
  const el = h("div", { class: "give-agent-picking" }), list = h("div", { class: "give-agent-choices", role: "radiogroup", "aria-label": "Agents" }, agents.slice(0, shownCount).map(row));
  const more = agents.length > shownCount ? ghostButton(capitalized(countOf(agents.length - shownCount, "more agent")), { size: "m", glyph: "chevron-down", onclick: () => { list.append(...agents.slice(shownCount).map(row)); more.remove(); } }) : null;
  const refusal = h("div", { hidden: true });
  const pick = (a) => {
    refusal.hidden = true;
    then.replaceChildren(...happensThen(issue, a));
    onPick(a);
  };
  el.append(list, ...(more ? [more] : []), then, refusal);
  if (isPicked) {
    list.querySelector("input").checked = true;
    pick(agents[0]);
  }
  // What each of them is on comes after the page: it says what they are for without it.
  heldIssues(org).then((held) => {
    const on = held.filter((i) => ["planning", "working"].includes(agentStateOf(i.drive)));
    for (const a of agents) notes.get(a.id)?.replaceChildren(busySays(on.filter((i) => i.assignee?.id === a.id).length, a.description));
  }, () => {});
  return { el, refuse: (a, err) => {
    then.replaceChildren();
    refusal.hidden = false;
    refusal.replaceChildren(noticeWith({ tone: "danger", ...refusedSays(issue, a, err) }));
  } };
}

// happensThen says what follows once agent has issue.
function happensThen(issue, agent) {
  const fact = (glyph, lead, words) => h("p", { class: "give-agent-then-fact" }, icon(glyph), h("span", {}, h("strong", {}, lead), " " + words));
  return [h("h3", { class: "give-agent-then-title" }, "What happens then"), h("div", { class: "give-agent-then-facts" },
    fact("list-checks", "A plan first.", (["backlog", "todo"].includes(issue.status) ? issue.identifier + " moves to In progress. " + agent.name + " reads it" : agent.name + " reads " + issue.identifier) + " and the code, pushes nothing, and waits for a yes."),
    fact("git-branch", "Then one branch.", "It does what the plan says, on a branch of its own. The branch is reviewed and merges like any other."),
    agent.cap ? fact("wallet", "Up to " + money(agent.cap) + " a task.", "That is " + agent.name + "\u2019s limit. A task that reaches it stops, and waits for you.") : null),
  fact("lock", "Within your rights.", "It does no more than you may, and main\u2019s requirements decide what merges.")];
}

// giveCard is the card that gives page's issue to an agent while nobody has it and none of branches works on it, null where it
// is in no state to be given or the viewer may not.
export function giveCard(page, branches) {
  const { issue } = page, agents = agentsFor(page);
  if (!agents.length || issue.assignee || atWork(branches).length || ["canceled", "duplicate", "delivered"].includes(issue.status)) return null;
  const foot = h("div", { class: "give-agent-picking-foot", hidden: true });
  const choice = picking(page, agents, (a) => {
    const button = aiButton("Give it to " + a.name, { size: "m", glyph: "sparkles", onclick: () => {
      showBusy(button);
      give(page, a).catch((err) => { showReady(button); choice.refuse(a, err); });
    } });
    foot.hidden = false;
    foot.replaceChildren(button, h("p", { class: "issue-journey-foot" }, "A person you give it to writes no plan. Only agents do."));
  });
  return card({ large: true, lead: statusIcon("ai", "sparkles"), title: "Give " + issue.identifier + " to an agent" }, cardBody([choice.el, foot]));
}

// giveButton is Give it to an agent, in the page's head and at a phone's foot, which opens the same as a dialog, null for a viewer
// who may give it to none.
export function giveButton(page) {
  return agentsFor(page).length ? aiButton("Give it to an agent", { size: "l", glyph: "sparkles", class: "issue-assign", onclick: () => giveDialog(page) }) : null;
}

function giveDialog(page) {
  const { issue } = page, agents = agentsFor(page), has = issue.assignee, isPersons = has && !page.choices.agents.some(({ id }) => id === has.id);
  let picked = null, el = null;
  const wordsOf = (a) => [icon("sparkles"), "Give it to " + a.name];
  const choice = picking(page, agents, (a) => { picked = a; el?.querySelector('button[type="submit"]').replaceChildren(...wordsOf(a)); }, true);
  el = openDialog({ title: "Give " + issue.identifier + " to an agent", wide: true, ai: true, action: wordsOf(picked), body: [isPersons ? h("p", { class: "issue-journey-foot" }, has.displayName + " has it now. The agent takes it over.") : null, choice.el],
    submit: () => give(page, picked).catch((err) => { choice.refuse(picked, err); throw Object.assign(err, { shown: true }); }) });
}

// giveAgainCard offers to have agent, which has page's issue and whose work ended when it closed, start over, null for a viewer who
// may not give it.
export function giveAgainCard(page, agent) {
  if (!agentsFor(page).length) return null;
  const name = agent.displayName, refusal = h("div", { hidden: true });
  const again = aiButton("Give it to " + name + " again", { size: "m", glyph: "sparkles", onclick: () => {
    showBusy(again);
    give(page, { id: agent.id, name }).catch((err) => {
      showReady(again);
      refusal.hidden = false;
      refusal.replaceChildren(noticeWith({ tone: "danger", ...refusedSays(page.issue, { name }, err) }));
    });
  } });
  return card({ large: true, lead: statusIcon("ai", "sparkles"), title: "Have " + name + " start again?" }, cardBody([h("p", { class: "issue-journey-says" }, "It starts over: it reads, writes a new plan, and waits for a yes."), refusal,
    h("div", { class: "issue-journey-actions" }, again, secondaryButton("Another agent", { size: "m", onclick: () => giveDialog(page) }))], { class: "issue-journey" }));
}
