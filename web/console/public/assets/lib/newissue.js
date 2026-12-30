// New issue and New epic (Figma "What New issue shows"): a dialog over a page of issues, in which one is written and its
// status, priority, size, assignee, labels, epic and repository are set, before it exists. A list, a board, an epic and a
// repository's Issues tab each open it over themselves; its own address, /<org>/issues/new, opens it over the list
// (pages/org/issues.js).

import { worksIn } from "./agent.js";
import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { assigneeItems, choiceItems, descriptionPreview, propertyChoices, writeOrPreview } from "./issue.js";
import { epicItems, issuePath, labelPill, propertyIcon } from "./issues.js";
import { epicName } from "./issueviews.js";
import { handOver, opens } from "./menu.js";
import { mentionMenu } from "./mentionmenu.js";
import { go } from "./router.js";
import { base } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { noValue } from "./ui/containers.js";
import { clearSearch, searchField } from "./ui/forms.js";
import { draftAgentButton, draftFact, draftFacts, draftSubject, draftSubjectShown, draftText, draftWords, menuButton, menuDivider, menuItem, menuNote, searchMenu, showChecked, showDraftFact } from "./ui/overlay.js";
import { agentAvatar, personAvatar } from "./ui/people.js";

// newIssueLink are the attributes of a link to New issue on page, which holds org, can as issueCan answers it, and choices
// as issueChoices does: pressed, it opens over the page, and its address is for another tab. asked is what it fills in
// (askedOf).
export const newIssueLink = (page, asked = {}) => ({ href: base + page.org.slug + "/issues/new" + addressed(asked), onclick: (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  openNewIssue(page, asked);
} });

// askedOf is what the query params of New issue's address fills in: its kind, issue or epic, the number of the epic it is
// in, and the ID of its repository. addressed is the query that says so.
export const askedOf = (params) => ({ kind: params.get("kind") === "epic" ? "epic" : "issue", epicNumber: Number(params.get("epic")) || null, repositoryID: params.get("repository") });
function addressed({ kind, epicNumber, repositoryID }) {
  const params = new URLSearchParams({ ...(kind === "epic" ? { kind } : {}), ...(epicNumber ? { epic: epicNumber } : {}), ...(repositoryID ? { repository: repositoryID } : {}) });
  return params.size ? "?" + params : "";
}

// textHints say, in the place of a description nobody has written, what one holds.
const textHints = { issue: "Why it matters and to whom, and what shows that it is done.", epic: "What the work is for, and when it is done. Its issues say how, one by one." };

// openNewIssue opens the dialog over page (newIssueLink), with what asked says filled in. What it creates then shows on its
// own page. Whoever may write issues in a single repository creates one there.
export function openNewIssue(page, { kind = "issue", epicNumber = null, repositoryID = null } = {}) {
  const { org, can, choices } = page;
  const repositories = choices.repositories.filter((r) => can("issues.write", { repository: r }));
  const draft = { page, kind, repositories, status: "backlog", priority: "none", estimate: "none", assigneeID: null, labels: [],
    epic: choices.epics.find((e) => kind === "issue" && e.number === epicNumber) ?? null, repository: repositories.length === 1 ? repositories[0] : repositories.find((r) => r.id === repositoryID) ?? null };
  const words = draftOf(org, kind);
  const facts = factsOf(draft, () => { giving.hidden = !mayGive(draft); });
  const giving = givingButton(draft, (agent) => {
    facts.set({ assigneeID: agent.id });
    form().requestSubmit();
  });
  giving.hidden = !mayGive(draft);
  let made = null;
  const el = openDialog({ draft: true, title: "A new " + kind + " in " + org.name, tools: words.views, body: [words.el, facts.el], other: kind === "epic" ? null : giving, action: "Create " + kind,
    question: () => (words.isEmpty() ? null : ["Discard this " + kind + "?", "What you wrote goes with it.", "Discard"]),
    submit: async () => {
      const missing = !words.subject.value.trim() ? ["Write the subject line of the " + kind + ".", words.focus] : !draft.repository ? ["Choose the repository that the " + kind + " belongs to.", facts.focusRepository] : null;
      if (missing) {
        missing[1]();
        throw new Error(missing[0]);
      }
      made = await whileStill(el, () => create(draft, words));
    } });
  const form = () => el.querySelector("form");
  form().noValidate = true; // what is missing is said over the words, as a repository that no field asks for is
  el.addEventListener("close", () => { if (made) go(issuePath(org, made)); });
  return el;
}

// whileStill has nothing in el, the dialog, take a press or a key while act runs, and gives the focus back to what had it
// if act fails.
async function whileStill(el, act) {
  const parts = [el.querySelector(".dialog-header"), el.querySelector("form"), el.querySelector(".draft-agent")].filter(Boolean), focused = document.activeElement;
  parts.forEach((part) => { part.inert = true; });
  try {
    return await act();
  } catch (err) {
    parts.forEach((part) => { part.inert = false; });
    focused.focus();
    throw err;
  }
}

// draftOf are the words of a new issue, or epic, of org: el, in which they are written, views, which shows them as its page
// will, subject and text, the text boxes, whether they hold nothing (isEmpty), and focus, which shows the boxes and gives
// the focus to the first that is empty, or to the text.
function draftOf(org, kind) {
  const text = draftText({ name: "description", maxlength: 65536, "aria-label": "Description", placeholder: textHints[kind] + " Markdown, or MDX when it uses Cobranch’s components." });
  const subject = draftSubject({ name: "title", required: true, maxlength: 200, autofocus: "", "aria-label": "Subject line", placeholder: "Subject line", next: () => text.focus() });
  const written = draftWords(subject, markCode(mentionMenu(text))), preview = descriptionPreview(org, "new"), shown = draftWords();
  const show = (isPreview) => {
    written.hidden = isPreview;
    shown.hidden = !isPreview;
    if (!isPreview) return (subject.value.trim() ? text : subject).focus();
    shown.replaceChildren(draftSubjectShown(subject.value.trim() ? subjectLine(subject.value, "large") : noValue("No subject line yet")), preview.el);
    preview.show(text.value);
  };
  const views = writeOrPreview(show);
  shown.hidden = true;
  return { el: h("div", {}, written, shown), views, subject, text, isEmpty: () => !subject.value.trim() && !text.value.trim(), focus: () => {
    if (written.hidden) views.querySelector('[value="write"]').click();
    else show(false);
  } };
}

// create creates the issue that draft and its words describe, once it has made the labels that the organization lacks. A
// label made stays the draft's, so that another try doesn't make it again.
async function create({ page: { org, choices }, kind, status, priority, estimate, assigneeID, epic, repository, labels }, { subject, text }) {
  for (const l of labels.filter((one) => !one.id)) {
    Object.assign(l, await api("POST", "/orgs/" + org.slug + "/labels", { name: l.name, color: l.color, description: "" }));
    choices.labels.push(l);
  }
  return api("POST", "/orgs/" + org.slug + "/issues", { kind, title: subject.value.trim(), description: text.value, status, priority, estimate, assigneeID: assigneeID ?? undefined,
    epicNumber: epic?.number, repositoryID: repository.id, labelIDs: labels.map((l) => l.id) });
}

// agentsFor are the agents that the viewer may give draft to: those that work in its repository, or anywhere before it has
// one.
const agentsFor = ({ page: { can, choices }, repository }) => (can("agents.assign", { repository }) ? choices.agents.filter((a) => worksIn(a, repository?.id)) : []);

// mayGive is whether the dialog offers to give draft to an agent as it is created: an issue that no agent has yet, by who
// may give it to one. An agent that has it takes the work as it is created.
const mayGive = (draft) => draft.kind === "issue" && !agentsFor(draft).some((a) => a.id === draft.assigneeID) && agentsFor(draft).length > 0;

// givingButton is Create and give to an agent, which opens a menu of those that draft may be given to, and calls give with
// the one picked.
const givingButton = (draft, give) => menuButton(draftAgentButton("Create and give to an agent"), () => [...agentsFor(draft).map((a) => menuItem(a.name, { lead: agentAvatar(a.name), onclick: () => give(a) })),
  menuDivider(), menuNote("It plans the work first. Nothing starts until its plan gets a yes.")]);

// factsOf are the buttons that set draft's status, priority, size, assignee, labels, epic, which an epic has none of, and
// repository, each of which opens its menu and says what is set: el, set(changes), which changes draft as a menu does, and
// focusRepository. changed hears each change.
function factsOf(draft, changed) {
  const { page: { choices }, kind, repositories } = draft, { members, epics } = choices;
  const choose = (_, changes) => set(changes);
  const fact = (name, valueOf, rows) => {
    const button = menuButton(draftFact(), rows, { name });
    return { button, show: () => showDraftFact(button, name, valueOf()) };
  };
  const listed = (name, property, valueOf) => fact(name, () => valueOf(draft[property], propertyChoices[property][draft[property]].word), () => choiceItems(property, choicesFor(property), draft[property], choose));
  const labels = labelsFact(draft);
  const epicFact = () => fact("Epic", () => ({ lead: propertyIcon("epic"), ...(draft.epic ? { shown: subjectLine(draft.epic.title), says: epicName(draft.epic) } : { shown: "No epic", isSet: false }) }),
    () => epicItems(epics, draft.epic?.number ?? null, (_, { epicNumber }) => set({ epic: epics.find((e) => e.number === epicNumber) ?? null })));
  const repository = fact("Repository", () => ({ lead: propertyIcon("repository", draft.repository), shown: draft.repository?.slug ?? "Choose a repository", isSet: Boolean(draft.repository) }),
    () => [...repositories.map((r) => menuItem(r.slug, { lead: propertyIcon("repository", r), checked: r === draft.repository, onclick: () => set({ repository: r }) })), menuDivider(),
      menuNote("Whoever may read this repository’s issues reads this one. Its " + (kind === "epic" ? "issues" : "branches") + " can be in any repository.")]);
  const facts = [
    listed("Status", "status", (status, word) => ({ lead: propertyIcon("status", status), shown: word })),
    listed("Priority", "priority", (priority, word) => ({ lead: propertyIcon("priority", priority), shown: priority === "none" ? "No priority" : word, isSet: priority !== "none" })),
    listed("Size", "estimate", (estimate, word) => (estimate === "none" ? { shown: "No size", isSet: false } : { shown: "Size " + word, says: word })),
    fact("Assignee", () => assigneeValue(draft), () => assigneeItems({ members, agents: agentsFor(draft) }, draft.assigneeID, choose)),
    labels, kind === "epic" ? null : epicFact(), repository].filter(Boolean);
  const show = () => facts.forEach((one) => one.show());
  // An agent that doesn't work in the repository picked since can't keep the issue.
  const set = (changes) => {
    Object.assign(draft, changes);
    if (choices.agentIDs.has(draft.assigneeID) && !agentsFor(draft).some((a) => a.id === draft.assigneeID)) draft.assigneeID = null;
    show();
    changed();
  };
  show();
  return { el: draftFacts("Properties", facts.map(({ button }) => button)), set, focusRepository: () => repository.button.focus() };
}

// choicesFor are the values that property takes on a new issue, each with its word: any but Duplicate, which only another
// issue makes of one.
const choicesFor = (property) => Object.fromEntries(Object.entries(propertyChoices[property]).filter(([value]) => value !== "duplicate"));

// assigneeValue is whom draft is assigned to, as showDraftFact takes it.
function assigneeValue({ page: { choices }, assigneeID }) {
  const member = choices.members.find((m) => m.userID === assigneeID), agent = choices.agents.find((a) => a.id === assigneeID);
  if (member) return { lead: personAvatar(member.displayName), shown: member.displayName };
  return agent ? { lead: agentAvatar(agent.name), shown: agent.name } : { lead: icon("user"), shown: "Nobody yet", isSet: false };
}

// labelsFact is the button that sets draft's labels, whose menu finds the organization's by name and checks any of them.
// Whoever may manage issues is offered one of the name typed that no label has, in lower case as labels are (lib/labels.js),
// which is made as the issue is created.
function labelsFact(draft) {
  const { choices } = draft.page;
  const show = () => showDraftFact(button, "Labels", { lead: icon("tag"), ...(draft.labels.length ? { shown: draft.labels.map(labelPill), says: draft.labels.map((l) => l.name).join(", ") } : { shown: "Labels", says: "None", isSet: false }) });
  const toggle = (l) => {
    draft.labels = draft.labels.includes(l) ? draft.labels.filter((one) => one !== l) : [...draft.labels, l];
    show();
    handOver(button); // its new width may have moved it to another line
  };
  const labelRow = (l) => {
    const row = menuItem(labelPill(l), { role: "checkbox", checked: draft.labels.includes(l), onclick: () => {
      toggle(l);
      showChecked(row, draft.labels.includes(l));
    } });
    return row;
  };
  const button = opens(draftFact(), () => {
    const rows = h("div", { role: "group", "aria-label": "Labels" });
    const draw = (typed) => rows.replaceChildren(...labelsFound(draft, typed, { labelRow, make: (name) => {
      toggle({ name, color: "gray" });
      clearSearch(search);
      search.querySelector("input").focus();
    } }));
    const search = searchField("Find a label", draw, { maxlength: 50, onkeydown: (e) => {
      const [first] = rows.querySelectorAll(".menu-item");
      if (!first || e.isComposing || (e.key !== "Enter" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      if (e.key === "Enter") first.click();
      else first.focus();
    } });
    draw("");
    return searchMenu("Labels", search, rows);
  });
  button.setAttribute("aria-haspopup", "dialog");
  return { button, show };
}

// labelsFound are what the labels' menu shows for typed: a labelRow for each label whose name holds it, the
// organization's and those that draft will make, then the way to make one of that name (make), or who may: whoever
// manages issues at the organization, not only the epic that New issue opened from.
function labelsFound({ page: { can, choices }, labels }, typed, { labelRow, make }) {
  const known = [...choices.labels, ...labels.filter((l) => !l.id)], name = typed.toLowerCase(), mayMake = can("issues.manage", null);
  const found = known.filter((l) => l.name.toLowerCase().includes(name)).map(labelRow);
  if (!known.length && !typed) return [menuNote("No labels yet." + (mayMake ? " Type a name to make the first." : " Whoever manages issues makes them."))];
  if (!typed || known.some((l) => l.name.toLowerCase() === name)) return found;
  if (mayMake) return [...found, ...(found.length ? [menuDivider()] : []), menuItem("New label “" + name + "”", { glyph: "plus", keepsOpen: true, onclick: () => make(name) })];
  return found.length ? found : [menuNote("No label is named “" + typed + "”. Whoever manages issues makes new ones.")];
}
