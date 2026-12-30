// The repository's archived branches, on its Branches (lib/branchlist.js), and bringing one back.

import { api, apiPage } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { monthDay, shortSHA, whenExactly } from "./format.js";
import { keepInAddress, listPath } from "./listpath.js";
import { go } from "./router.js";
import { archiveKeeps, archivedWords, archivesWhen, daysChosen, noArchivedMatch, olderOnes } from "./sentences/branches.js";
import { base, follows, me } from "./state.js";
import { sectionFacets } from "./tabs.js";
import { ghostButton, secondaryButton, segmentedControl, showBusy, showReady } from "./ui/actions.js";
import { emptyCard, listOf, listRow, rowAside } from "./ui/containers.js";
import { dateField, formField, searchField, showError, textField } from "./ui/forms.js";
import { menuButton, menuDivider, menuItem, popoverButton } from "./ui/overlay.js";
import { statusDisc } from "./ui/status.js";

// archivedCount reads how many archived branches the repository at path has, undefined when it can't.
export const archivedCount = (path) => api("GET", path + "/archived-branches?limit=1").then((page) => page.archivedCount, () => undefined);

// branchTabs are the tabs of an archived branch's page, by the name its address's tab= names: what it was, then its changes,
// the runs it had and what its environments took; each counts as the page view it names.
export const branchTabs = {
  "": { label: "Overview", view: "repository.branch" },
  changes: { label: "Files changed", view: "repository.changes" },
  jobs: { label: "Jobs", view: "repository.runs" },
  environment: { label: "Environment", view: "repository.environments" },
};

// tabShown is the tab that the page's address names, the overview when it names none it has.
export const tabShown = () => {
  const tab = new URLSearchParams(location.search).get("tab") || "";
  return Object.hasOwn(branchTabs, tab) ? tab : "";
};

// branchFacets are the Facets of an archived branch's tabs, which name says whose they are, each a link to its page at hrefOf(tab),
// the shown one current: Files changed, which a branch with changes to show has (hasChanges), with the files that the diff
// at branchPath changes, and Jobs with the runs that runFilter finds.
export const branchFacets = ({ path }, { name, shown, hasChanges, hrefOf, branchPath, runFilter }) => {
  const counts = {
    changes: () => api("GET", branchPath + "/diff-counts").then((c) => c.fileCount || null),
    jobs: () => api("GET", path + "/runs?" + new URLSearchParams({ ...runFilter, limit: "1" })).then((page) => page.total || null),
  };
  return sectionFacets(name, Object.entries(branchTabs).filter(([t]) => hasChanges || t !== "changes")
    .map(([t, { label }]) => ({ words: label, href: hrefOf(t), current: t === shown, count: counts[t] }))).el;
};

// archivedNamed finds the repository's branch of name archived last, among those whose names hold it, or null.
export async function archivedNamed(path, name) {
  for (let from = path + "/archived-branches?" + new URLSearchParams({ name, limit: "100" }); from;) {
    const page = await apiPage(from);
    const found = page.data.branches.find((b) => b.name === name);
    if (found) return found;
    from = page.next;
  }
  return null;
}

// filterNames are the archived list's filters, which the address names beside state=archived: a part of a name, merged
// or not, a person, an issue's number, and the days it starts and ends on.
const filterNames = ["q", "merged", "person", "issue", "from", "to"];
// day is the start of the day a date input names, in the viewer's time zone, moved on by days, as the API takes a time;
// null for no date, or one that is none.
function day(value, days = 0) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? new Date(value + "T00:00:00") : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  d.setDate(d.getDate() + days);
  return d.toISOString();
}
// issueNumber is the number that an issue is named by, however it is named, such as 42 or ACME-42, and 0 for none.
const issueNumber = (named) => Number(/(\d+)\s*$/.exec(named || "")?.[1] ?? 0);
// apiQuery is the API's query for the archived branches the filters params name keep: an issue by its number, however
// it is named, and the days from the first's start to the last's end.
function apiQuery(params) {
  const query = new URLSearchParams();
  if (params.get("q")) query.set("name", params.get("q"));
  if (["true", "false"].includes(params.get("merged"))) query.set("merged", params.get("merged"));
  if (params.get("person")) query.set("person", params.get("person"));
  const number = issueNumber(params.get("issue"));
  if (number) query.set("issue", String(number));
  const since = day(params.get("from")), until = day(params.get("to"), 1);
  if (since) query.set("since", since);
  if (until && (!since || until > since)) query.set("until", until);
  return query;
}

// archivedPart is the repository's archived branches: count, how many it has, and parts, what Branches shows of them: when a
// branch is archived, by policy; their filters, which the address keeps, a part of a name, merged or not, the person who
// archived, merged or wrote the head of them, the issue they worked on and the days they were archived between; and those that
// the filters keep, newest archived first, a page at a time. It follows the first page it shows with follow(path, tag), until
// the viewer reads older ones, which a page drawn again would drop.
export async function archivedPart({ org, path, at, can, fail, follow }, policy) {
  const rows = listOf([], { onPage: true }), none = h("div", { hidden: true }), foot = h("div", {}), about = h("p", { class: "branches-archive-about" }, archivesWhen(policy) + " " + archiveKeeps);
  let count, loadCount = 0;
  // show draws the branches that the address's filters keep, and counts them all. A later show overtakes it: what it reads
  // after one started draws nothing.
  async function show() {
    const generation = ++loadCount, params = new URLSearchParams(location.search), first = path + "/archived-branches?" + apiQuery(params);
    let page;
    try {
      page = await apiPage(first);
    } catch (err) {
      if (generation === loadCount) fail(err);
      return;
    }
    if (generation !== loadCount) return;
    follow(first, page.tag);
    const { branches, archivedCount } = page.data, isFiltered = filterNames.some((name) => params.get(name));
    count = archivedCount;
    rows.replaceChildren(...branches.map((b) => archivedRow({ path, at, can }, b)));
    rows.hidden = !branches.length;
    none.hidden = !rows.hidden;
    none.replaceChildren(...(none.hidden ? [] : [noneShown(isFiltered, policy, archivedCount)]));
    about.hidden = filters.hidden = !branches.length && !isFiltered;
    showOlder(page.next, isFiltered ? 0 : archivedCount - branches.length, generation);
  }
  // showOlder draws the button that adds the page at next under the rows, over how many more there are, where that is known.
  function showOlder(next, olderCount, generation) {
    const older = next && ghostButton(olderOnes(olderCount), { size: "m", onclick: async () => {
      follows(null);
      showBusy(older);
      try {
        const page = await apiPage(next);
        // A show that started meanwhile drew another list: this page isn't its next.
        if (generation !== loadCount) return;
        rows.append(...page.data.branches.map((b) => archivedRow({ path, at, can }, b)));
        showOlder(page.next, olderCount - page.data.branches.length, generation);
      } catch (err) {
        if (generation !== loadCount) return;
        showReady(older);
        fail(err);
      }
    } });
    foot.hidden = !older;
    foot.replaceChildren(...(older ? [older] : []));
  }
  const filters = archiveFilters(org, show);
  await show();
  return { count, parts: [filters, about, rows, foot, none] };
}

// archiveFilters are the fields that keep some of org's archived branches, which show then lists.
function archiveFilters(org, show) {
  const filterOf = (name) => new URLSearchParams(location.search).get(name) || "", keep = (changes) => go(listPath(changes), true);
  let typing = 0;
  const text = searchField("Find an archived branch", (q) => {
    clearTimeout(typing);
    typing = setTimeout(() => { keepInAddress({ q }); show(); }, 250);
  }, { size: "m", value: filterOf("q"), class: "filters-search" });
  const merged = segmentedControl("Merged or not", [{ value: "", words: "All" }, { value: "true", words: "Merged" }, { value: "false", words: "Not merged" }], filterOf("merged"), (value) => keep({ merged: value }));
  const number = issueNumber(filterOf("issue")), from = filterOf("from"), to = filterOf("to");
  // A visitor's organization comes without its issue key, so their hint names the number alone.
  const issue = () => textField({ size: "l", inputmode: "numeric", value: filterOf("issue"), onchange: ({ target }) => keep({ issue: target.value.trim() }) });
  const day = (name) => dateField({ size: "l", value: filterOf(name), onchange: ({ target }) => keep({ [name]: target.value }) });
  return h("div", { class: "filters branches-archive-filters" }, text, merged, personFilter(org, filterOf("person"), keep),
    popoverButton(secondaryButton(number ? "Issue " + (org.issueKey ? org.issueKey + "-" : "") + number : "Any issue", { size: "m", menu: true }), () => formField("Issue", issue(), "Its number, such as 42" + (org.issueKey ? " or " + org.issueKey + "-42" : "") + ". Empty is any issue."), { name: "Issue" }),
    popoverButton(secondaryButton(daysChosen(from, to), { size: "m", menu: true }), () => h("div", { class: "branches-archive-days" }, formField("Archived from", day("from")), formField("Archived until", day("to"))), { name: "Time" }));
}

// personFilter is the button that keeps the archived branches a person archived, merged or wrote the head of: Anyone,
// until its menu, of the viewer, then the organization's members and agents, names one. They are read when the menu
// first opens.
function personFilter(org, current, keep) {
  const label = h("span", {}, me && current === me.id ? "Me" : current ? "One person" : "Anyone");
  const people = () => Promise.all([api("GET", "/orgs/" + org.slug + "/members").then((d) => d.members.map((m) => [m.userID, m.displayName])),
    api("GET", "/orgs/" + org.slug + "/agents").then((d) => d.agents.map((a) => [a.id, a.name]), () => [])])
    .then(([members, agents]) => [...members, ...agents].filter(([id]) => !me || id !== me.id).sort(([, x], [, y]) => x.localeCompare(y)));
  let peopleRead = null;
  const read = () => (peopleRead ||= people().catch((err) => { peopleRead = null; throw err; }));
  // The button names the person the address does, once the people arrive; until then, and when they don't, One person.
  if (current && !(me && current === me.id)) read().then((list) => { const found = list.find(([id]) => id === current); if (found) label.textContent = found[1]; }, () => {});
  const item = ([value, name]) => menuItem(name, { checked: value === current, onclick: () => keep({ person: value }) });
  return menuButton(secondaryButton(label, { size: "m", menu: true, title: "Who archived, merged or wrote the head of them" }), async () => {
    // People who fail to arrive leave Anyone and the viewer in the menu, and the next click asks again.
    const list = await read().catch(() => []);
    return [item(["", "Anyone"]), me ? item([me.id, "Me"]) : null, list.length ? menuDivider() : null, list.map(item)];
  }, { name: "Who" });
}

// archivedRow is an archived branch as a row: whether it merged, its name, linking to its page, and its number over what became
// of it, when it was archived, and Restore, for a viewer who may push to the repository.
const archivedRow = ({ path, at, can }, b) => listRow({ lead: b.merged ? statusDisc("merged", "git-merge") : statusDisc("neutral", "archive"), title: b.name, number: "#" + b.number, href: at.archived(b.id), code: true, meta: archivedWords(b), "data-key": b.id },
  rowAside(monthDay(b.archivedAt), { width: "time", title: "Archived " + whenExactly(b.archivedAt) }), can("repo.push") ? restoreButton(path, at, b, { inRow: true }) : null);

// restoreButton is Restore, which opens the dialog that restores b: a quiet one in a row, and a Secondary in b's notice.
export const restoreButton = (path, at, b, { inRow = false } = {}) => (inRow ? ghostButton : secondaryButton)("Restore", { size: inRow ? "xs" : "s", glyph: "archive-restore", title: "Restore " + b.name, onclick: () => restoreDialog(path, at, b) });

// restoreDialog asks for the name the archived branch b of the repository at path comes back under, the name it was
// archived with until another is typed, and restores it: the same branch, live again at the head it was archived at,
// whose page it then opens. A name a live branch has, as the dialog opens or once it asks, marks the field, which
// takes another; b restored meanwhile opens as the live branch it became (openRestored); any other refusal, such as a
// name the viewer may not push to, shows above it.
export function restoreDialog(path, at, b) {
  const name = textField({ value: b.name, required: true, autocomplete: "off", spellcheck: "false" });
  const nameField = formField("Name", name, "The name it was archived with, or another.");
  // refuse marks the field for a name that a live branch has, until another is typed.
  const refuse = (taken) => {
    showError(nameField, "A live branch is named " + taken + ": give this one another name.");
    name.select();
  };
  openDialog({ title: "Restore " + b.name, action: "Restore branch",
    body: [h("p", {}, "It comes back as the same branch at " + shortSHA(b.head) + ", with its conversation, reviews and linked issue. Its status is worked out again " +
      "against main, its environments are delivered and its jobs run."), nameField],
    submit: async () => {
      const wanted = name.value.trim();
      try {
        const restored = await api("POST", path + "/archived-branches/" + encodeURIComponent(b.id) + "/restore", { name: wanted });
        go(at.branchPage(restored.name).slice(base.length - 1));
      } catch (err) {
        if (err.code === "branch.not_found") return openRestored(path, at, b, err);
        if (err.code !== "branch.name_taken") throw err;
        refuse(wanted);
        throw Object.assign(err, { shown: true });
      }
    } });
  // A live branch that has the name already asks for another before the viewer does. A read that fails leaves it to
  // the restoring to say.
  // b itself, restored meanwhile, is no other branch: Restore opens it.
  api("GET", path + "/branches/" + encodeURIComponent(b.name)).then((live) => {
    if (live.id === b.id || name.value.trim() !== b.name) return;
    refuse(b.name);
  }, () => {});
}

// openRestored opens the live branch b became when another restoring brought it back meanwhile under the name it was
// archived with. Brought back under another name, or deleted, it is no archived branch any more, which err, the
// restoring's refusal, then says; a read of the live branch that fails says the same.
async function openRestored(path, at, b, err) {
  const live = await api("GET", path + "/branches/" + encodeURIComponent(b.name)).catch(() => null);
  if (live && live.id === b.id) return go(at.branchPage(live.name).slice(base.length - 1));
  throw Object.assign(err, { message: "It is no longer archived: it was restored under another name, or deleted, meanwhile." });
}

// noneShown is what stands in place of the list when it has no branch to show: none that the filters keep of the archivedCount
// there are, with the way to clear them, or none archived yet, and when one is, by policy.
const noneShown = (isFiltered, policy, archivedCount) => (isFiltered
  ? emptyCard("search", "No archived branch matches", noArchivedMatch(archivedCount), secondaryButton("Clear filters", { size: "m", onclick: () => go(listPath(Object.fromEntries(filterNames.map((name) => [name, ""]))), true) }))
  : emptyCard("archive", "Nothing is archived", archivesWhen(policy), null, { tone: "success" }));
