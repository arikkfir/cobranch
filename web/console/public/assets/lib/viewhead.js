// The head of a view of issues (Figma "Issues", The list): the view's name, which opens the others and what can be done
// with this one, New issue, and the sentence that says how its issues stand (lib/sentences/issues.js), whose parts narrow the
// list to what they stand for. On a phone, quick choices do that beside a shorter sentence. An organization's Issues has it
// as the page's title, and a repository's tab and an epic's page as the title of a part.

import { api } from "./api.js";
import { ask, openDialog } from "./dialog.js";
import { h, putChildren } from "./dom.js";
import { optionsOf } from "./issuegroups.js";
import { holdsIssues, issuePath } from "./issues.js";
import { chosenFilter, listSentence, narrowedFilter, offeredChoices, quickChoices, standingGroups, standingOf } from "./sentences/issues.js";
import { groupsPath, leafPath, listedKind } from "./issueviews.js";
import { replaceKeeping } from "./keepstate.js";
import { readTagged } from "./live.js";
import { visiting } from "./organization.js";
import { go } from "./router.js";
import { readSection } from "./sections.js";
import { base, follows, me } from "./state.js";
import { firstIssue, isEmpty, isNarrowed, newIssueButton, noneSentence } from "./viewempty.js";
import { addressOf, change, editsView, phoneWidth, pickedChoice, unpicked, viewHref, viewIcons } from "./viewchange.js";
import { facet, moveAlong, secondaryButton, titleMenu } from "./ui/actions.js";
import { leadSentence, showLead } from "./ui/containers.js";
import { formField, textField } from "./ui/forms.js";
import { menuButton, menuDivider, menuGroup, menuItem } from "./ui/overlay.js";

// burstTimeout is how long a head waits, in milliseconds, for the rest of a burst of changes before it counts again, and
// countInterval how often it does so whatever the page shows, for what changes on an issue out of sight, such as where its
// agent stands.
const burstTimeout = 200, countInterval = 60000;

// titleOf is the line of the title of v, which opens its views: L in the page's own heading, on an organization's Issues,
// and M in one of its parts'.
function titleOf(v, words) {
  const [tag, size] = v.epic ? ["h3", "m"] : v.repository ? ["h2", "m"] : ["h1", "l"];
  return h("div", { class: "view-head-line" }, h(tag, { class: "view-head-title" }, menuButton(titleMenu(words, { size }), () => viewItems(v), { name: "Views" })));
}

// viewHead is the head of v: el; refresh(), which draws it again as v shows its issues now; read(), which counts them, says
// so in v.standing (lib/sentences/issues.js standingOf), and has the head and the bar go by it; changed(), which does so a
// moment later, once a burst of changes is over; and focusChoice(id), which gives a phone's quick choice the focus.
export function viewHead(v) {
  const sentence = leadSentence(""), choices = h("div", { class: "view-choices", role: "group", "aria-label": "Show", onkeydown: moveAlong });
  const line = titleOf(v, v.view.name), [title] = line.children, parts = [line, sentence, choices];
  const el = h("div", { class: "view-head" + (v.repository || v.epic ? " view-head-part" : "") }, parts);
  let readCount = 0, burst = 0, answers = new Map(), kind = null;

  const refresh = () => {
    if (kind !== listedKind(v.shown.filter)) {
      kind = listedKind(v.shown.filter);
      putChildren(line, [title, ...newIssueButton(v, v.repository ? "m" : "l") ?? []]);
    }
    if (isEmpty(v) && !v.repository && !v.epic && kind === "issue") return el.replaceChildren(firstIssue(v));
    if (!el.contains(sentence)) el.replaceChildren(...parts);
    const said = saidOf(v);
    sentence.hidden = !said;
    if (said) showLead(sentence, said.lead, said.rest);
    const facets = choiceFacets(v);
    choices.hidden = !facets.length;
    replaceKeeping(choices, facets);
  };
  const read = async () => {
    if (stop.signal.aborted) return;
    const read = ++readCount;
    let answered;
    try {
      answered = await countsOf(v, answers);
    } catch {
      return; // the list reads the same issues, and says what went wrong
    }
    if (read !== readCount || stop.signal.aborted) return;
    answers = answered.answers;
    Object.assign(v, answered.counted);
    refresh();
    v.bar.showStanding();
  };
  const changed = () => {
    clearTimeout(burst);
    burst = setTimeout(read, burstTimeout);
  };

  const stop = new AbortController();
  follows(stop, "standing");
  phoneWidth.addEventListener("change", () => {
    refresh();
    v.bar.refresh();
    read();
  }, { signal: stop.signal });
  const counting = setInterval(() => { if (!document.hidden) read(); }, countInterval);
  stop.signal.addEventListener("abort", () => {
    clearInterval(counting);
    clearTimeout(burst);
  }, { once: true });
  return { el, refresh, read, changed, focusChoice: (id) => choices.querySelector(`[data-key="${id}"]`)?.focus() };
}

// countsOf reads how the issues of v stand: counted, what v holds of it, and answers, what the API said, by its path, with
// which the next read asks for what changed alone. blockedKey is the key of the only one that is blocked, where the
// sentence names it, and mineCount how many are the viewer's own, for a phone's quick choice.
async function countsOf(v, before) {
  const isPhone = phoneWidth.matches, isListNarrowed = isNarrowed(v), visits = visiting(v.org), shown = unpicked(v), options = optionsOf(v), answers = new Map();
  const read = async (path) => {
    const last = before.get(path), answer = await readTagged(path, last?.tag) ?? last;
    answers.set(path, answer);
    return answer.data;
  };
  const mine = isPhone && me && !visits ? chosenFilter(shown.filter, quickChoices.find(({ id }) => id === "mine"), Boolean(v.q)) : null;
  const [counts, mineCounts] = await Promise.all([read(groupsPath(v.org, { ...shown, groupBy: standingGroups(visits) }, options)), mine ? read(groupsPath(v.org, { ...shown, filter: mine, groupBy: [] }, options)) : null]);
  const standing = { ...standingOf(counts), isNarrowed: isListNarrowed };
  const blocked = !isPhone && standing.openCount > 1 && standing.counts.status.blocked === 1 ? await read(leafPath(v.org, { ...shown, groupBy: ["status"] }, ["blocked"], options, 1)) : null;
  return { answers, counted: { standing, mineCount: mineCounts?.count ?? null, blockedKey: blocked?.issues[0]?.identifier ?? null } };
}

// saidOf is what the sentence over v says: lead and rest, as leadSentence takes them; null until its issues are counted.
function saidOf(v) {
  if (!v.standing) return null;
  if (!v.standing.issueCount) return noneSentence(v);
  const { lead, rest } = listSentence(v.standing, { kind: listedKind(v.shown.filter), isHere: Boolean(v.repository), isBrief: phoneWidth.matches, key: v.blockedKey });
  return { lead, rest: rest.map((part) => saidPart(v, part)) };
}

// saidPart is a part of listSentence as leadSentence takes it: the key of an issue, which opens its page, or words, which
// narrow the list to what they stand for where they do. Pressed with a key that opens another tab, they open the narrowed
// list there. The focus goes on to what now narrows the list, since the sentence that had it says something else.
function saidPart(v, { words, key, narrowsTo, waits }) {
  if (key) return { words: key, key: "blocked-issue", code: true, href: base + issuePath(v.org, { identifier: key }).slice(1), "data-nav": "" };
  const choice = narrowsTo && phoneWidth.matches ? offeredChoices(v.saved.filter).find(({ property, value }) => property === narrowsTo.property && value === narrowsTo.value) : null;
  const filter = narrowsTo ? (choice ? chosenFilter : narrowedFilter)(unpicked(v).filter, narrowsTo, Boolean(v.q)) : null;
  if (!filter) return waits ? { words, waits } : words;
  const shown = { ...v.shown, filter }, choiceID = choice?.id;
  return { words, waits, key: narrowsTo.value, href: base + addressOf(v, shown, choiceID).slice(1), onclick: (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    change(v, shown, choiceID);
    const picked = pickedChoice(v);
    if (picked) v.head.focusChoice(picked.id);
    else v.bar.focusCondition(narrowsTo.property);
  } };
}

// choiceFacets are a phone's quick choices over v, each a Facet with how many issues it keeps, and All, which takes the
// choice back; none for a visitor, who reads no agent's work and has no issue, nor where a choice could only widen the list.
function choiceFacets(v) {
  if (!phoneWidth.matches || !v.standing?.issueCount || !me || visiting(v.org)) return [];
  const { filter } = unpicked(v), picked = pickedChoice(v), { agent } = v.standing.counts;
  const countOf = { "needs-you": agent.needs_you ?? 0, mine: v.mineCount, working: agent.working ?? 0 };
  const offered = offeredChoices(v.saved.filter).flatMap((choice) => {
    const narrowed = chosenFilter(filter, choice, Boolean(v.q));
    return narrowed ? [facet(choice.words, { "data-key": choice.id, chosen: picked?.id === choice.id, count: countOf[choice.id], onclick: () => change(v, { ...v.shown, filter: narrowed }, choice.id) })] : [];
  });
  return offered.length ? [...offered, facet("All", { "data-key": "all", chosen: !picked, count: v.standing.issueCount, onclick: () => change(v, unpicked(v)) })] : [];
}

// viewItems are the views menu's items, under their headings: the built-in views, those shared with the organization, and
// the viewer's own, the one shown checked; then what can be done with that one. Each opens its view, on the repository's
// tab when the page is one. An epic's page leaves out view Epics, since an epic holds none.
function viewItems(v) {
  const link = (view) => menuItem(view.name, { glyph: viewIcons[view.id] || (view.pinned ? "pin" : "layers"), checked: view.id === v.view.id, href: base + viewHref(v.org, v, view.id).slice(1), "data-nav": "" });
  const views = (v.views.length || v.isMissing ? v.views : [v.view]).filter((view) => !(v.epic && view.id === "epics"));
  const section = (heading, list) => (list.length ? menuGroup(heading, list.map(link)) : null);
  return [section("Built in", views.filter((view) => view.builtIn)), section("Shared with " + v.org.name, views.filter((view) => !view.builtIn && view.shared)),
    section("Yours", views.filter((view) => !view.builtIn && !view.shared)), v.isMissing ? null : viewActions(v)];
}

// viewActions are the items that act on v's view: rename, pin or unpin, share or make personal, copy its link, and delete,
// each as the viewer may; a built-in view's link alone.
function viewActions(v) {
  const { view } = v;
  const path = "/orgs/" + v.org.slug + "/issue-views/" + encodeURIComponent(view.id);
  const run = (act) => async () => {
    try {
      await act();
    } catch (err) {
      v.error.fail(err);
    }
  };
  const again = () => go(location.pathname.slice(base.length - 1) + location.search, true);
  const patch = (body) => api("PATCH", path, body, { "Content-Type": "application/merge-patch+json", "If-Match": v.viewTag });
  const act = (glyph, word, fn, danger = false) => menuItem(word, { glyph, danger, onclick: run(fn) });
  const edits = editsView(v);
  const owner = !!me && view.owner?.id === me.id;
  return [menuDivider(), menuGroup("This view", [
    edits ? act("pencil", "Rename", () => renameDialog(v, patch, again)) : null,
    !view.builtIn && me && !visiting(v.org) ? act("pin", view.pinned ? "Unpin from the Issues menu" : "Pin to the Issues menu",
      () => api(view.pinned ? "DELETE" : "PUT", path + "/pin").then(() => { readSection(v.org, "issues"); again(); })) : null,
    edits && view.shared && view.owner ? act("lock", "Make personal", () => patch({ shared: false }).then(again)) : null,
    owner && !view.shared && holdsIssues(v.org, "issues.write") ? act("users", "Share with " + v.org.name, () => patch({ shared: true }).then(again)) : null,
    act("link", "Copy link", () => navigator.clipboard.writeText(location.href))]),
  edits ? [menuDivider(), act("trash-2", "Delete view", () => ask("Delete " + view.name, "Everyone who pinned it loses it from their Issues menu.",
    "Delete view", () => api("DELETE", path, undefined, { "If-Match": v.viewTag }).then(() => { readSection(v.org, "issues"); go(viewHref(v.org, v, "all")); })), true)] : null];
}

// renameDialog renames v's view.
function renameDialog(v, patch, again) {
  const name = textField({ size: "l", name: "name", required: true, maxlength: 100, value: v.view.name, autocomplete: "off" });
  openDialog({ title: "Rename view", action: "Rename", body: [formField("Name", name)],
    submit: () => patch({ name: name.value.trim() }).then(() => { readSection(v.org, "issues"); again(); }) });
  name.select();
}

// noSuchView is what a view's address shows, about a repository, an epic or neither, once no view that the viewer reads
// has its ID: its head alone, whose title still opens the others, and the way to every issue.
export const noSuchView = ({ org, repository, epic, views }) => h("div", { class: "view-head" + (repository || epic ? " view-head-part" : "") },
  titleOf({ org, repository, epic, views, view: {}, isMissing: true }, "No such view"), leadSentence("This view isn’t there.", "Someone deleted it, or it is theirs alone."),
  secondaryButton("All issues", { size: "m", glyph: "layers", class: "view-head-action", href: base + viewHref(org, { repository, epic }, "all").slice(1), "data-nav": "" }));
