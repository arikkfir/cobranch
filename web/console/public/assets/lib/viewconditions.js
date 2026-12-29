// The conditions of a view's filter, in its bar (lib/viewbar.js): each a Filter chip that opens its editor, and Filter,
// which adds one.

import { h } from "./dom.js";
import { agentStateWord, labelPill, propertyIcon } from "./issues.js";
import { agentStates, conditionOf, conditionWords, editedCondition, epicName, filterProperties, issueEstimates, issueKinds, issuePriorities, operatorOf, operatorsOf, operatorWords, propertyWords,
  takesValues } from "./issueviews.js";
import { handOver } from "./menu.js";
import { choiceAt } from "./sentences/issues.js";
import { me } from "./state.js";
import { issueStatuses } from "./statusicons.js";
import { change, offeredProperties, pickedChoice, withConditions } from "./viewchange.js";
import { filterChip, ghostButton } from "./ui/actions.js";
import { dateField, select, selectBox, textField } from "./ui/forms.js";
import { menuButton, menuItem, openPopover, showChecked } from "./ui/overlay.js";
import { agentAvatar, personAvatar } from "./ui/people.js";

// viewConditions are the conditions of v: chips, the element that holds a chip for each, add, the button Filter, refresh(),
// which draws the chips again, and openerOf(n), the button that opens the editor of the condition at n: its chip's, or
// Filter without one.
export function viewConditions(v) {
  const chips = h("div", { class: "view-conditions" });
  const add = ghostButton("Filter", { glyph: "plus" });
  menuButton(add, () => offeredProperties(v, filterProperties).map((p) => menuItem(propertyWords[p], { onclick: () => conditionPanel(v, add, -1, p) })));
  const openerOf = (n) => chips.children[n]?.querySelector(":not([hidden]) > [aria-haspopup]") ?? add;
  const refresh = () => {
    const picked = pickedChoice(v), pickedAt = picked ? choiceAt(v.shown.filter, picked) : -1;
    chips.replaceChildren(...v.shown.filter.conditions.map((c, n) => {
      const el = chip(v, c, n);
      el.hidden = n === pickedAt; // a phone's quick choice says it already
      return el;
    }));
  };
  return { chips, add, refresh, openerOf };
}

// chip is a condition as a Filter chip, which opens its editor where it has one. Agents that need you wait for a person.
// Removed, it leaves the focus to the one that takes its place.
const chip = (v, c, n) => filterChip(conditionWords(c, v.choices, me?.id), { tone: c.property === "agent" && c.values?.includes("needs_you") ? "warning" : "neutral",
  open: editedCondition(c) ? (words) => conditionPanel(v, words, n, c.property) : null,
  remove: () => {
    change(v, withConditions(v, v.shown.filter.conditions.filter((x, m) => m !== n)));
    v.bar.openerOf(n).focus();
  } });

// conditionPanel is a condition's editor under anchor, for the condition at n of the filter, or a new one on property
// (n -1): its property and operator, then its values, each change shown at once. A condition whose operator takes
// values counts once it has one, and keeps its place among the others while it has none. A change draws the chips anew,
// so a chip's editor goes on from the one in its chip's place, or from Filter while there is none.
function conditionPanel(v, anchor, n, property) {
  const old = v.shown.filter.conditions[n];
  const state = { n: old ? n : v.shown.filter.conditions.length, placed: Boolean(old), property, operator: old ? operatorOf(old) : operatorsOf(property)[0],
    values: old?.values || [] };
  const body = h("div", { class: "view-condition" });
  const apply = () => {
    const c = conditionOf(state.property, state.operator, state.values);
    const conditions = [...v.shown.filter.conditions];
    conditions.splice(state.n, state.placed ? 1 : 0, ...(c ? [c] : []));
    state.placed = Boolean(c);
    change(v, withConditions(v, conditions));
    handOver(old ? v.bar.openerOf(state.placed ? state.n : -1) : anchor);
  };
  // Drawn again, the editor gives the focus to the select that changed it, named: the one that had it is gone, and
  // what is open closes once the focus leaves it.
  const draw = (changed) => {
    body.replaceChildren(conditionHead(v, state, apply, draw), ...conditionValues(v, state, apply));
    if (changed) body.querySelector(`select[aria-label="${changed}"]`).focus();
  };
  draw();
  openPopover(anchor, "Filter", body);
}

// conditionHead is a condition editor's property and operator.
function conditionHead(v, state, apply, draw) {
  const property = select(offeredProperties(v, filterProperties, [state.property]).map((p) => [p, propertyWords[p]]), { "aria-label": "Property", value: state.property });
  const operator = select(operatorsOf(state.property).map((o) => [o, operatorWords[o]]), { "aria-label": "Operator", value: state.operator });
  property.addEventListener("change", () => {
    Object.assign(state, { property: property.value, operator: operatorsOf(property.value)[0], values: [] });
    apply();
    draw("Property");
  });
  // A day stays a day, and a value of the property stays one, from one operator to another.
  const kind = (o) => (!takesValues(o) ? "none" : ["before", "after"].includes(o) ? "day" : "values");
  operator.addEventListener("change", () => {
    if (kind(operator.value) !== kind(state.operator)) state.values = [];
    state.operator = operator.value;
    apply();
    draw("Operator");
  });
  return h("div", { class: "view-condition-head" }, selectBox(property), selectBox(operator));
}

// valueChoices are the values a condition on property offers to check, each with its word and what leads it.
export function valueChoices(v, property) {
  const { members, agents, labels, epics, repositories } = v.choices;
  const people = () => [...(me ? [{ value: "me", word: "Me", lead: personAvatar(me.displayName) }] : []),
    ...members.filter((m) => m.userID !== me?.id).map((m) => ({ value: m.userID, word: m.displayName, lead: personAvatar(m.displayName) })),
    ...agents.map((a) => ({ value: a.id, word: a.name, lead: agentAvatar(a.name) }))];
  switch (property) {
    case "kind": return Object.entries(issueKinds).map(([value, k]) => ({ value, word: k.word, lead: propertyIcon("kind", value) }));
    case "status": return Object.entries(issueStatuses).map(([value, s]) => ({ value, word: s.word, lead: propertyIcon("status", value) }));
    case "priority": return Object.entries(issuePriorities).map(([value, p]) => ({ value, word: p.word, lead: propertyIcon("priority", value) }));
    case "estimate": return Object.entries(issueEstimates).map(([value, e]) => ({ value, word: e.word, lead: propertyIcon("estimate", value) }));
    case "assignee": case "creator": return people();
    case "agent": return Object.keys(agentStates).map((value) => ({ value, word: agentStateWord(value) }));
    case "labels": return labels.map((l) => ({ value: l.id, word: labelPill(l) }));
    case "epic": return [...epics.filter((e) => e.open), ...epics.filter((e) => !e.open)].map((e) => ({ value: String(e.number), word: epicName(e), lead: propertyIcon("epic") }));
    case "repository": return repositories.map((r) => ({ value: r.id, word: r.slug, lead: propertyIcon("repository", r) }));
  }
  return null;
}

// conditionValues are a condition editor's values: a check for each value it offers, the identifiers it names, or a
// day; none for an operator that takes none.
function conditionValues(v, state, apply) {
  if (!takesValues(state.operator)) return [];
  if (state.property === "identifier") {
    const keys = textField({ value: state.values.join(", "), placeholder: "ACME-12, ACME-14", "aria-label": "Identifiers", autocomplete: "off" });
    keys.addEventListener("change", () => { state.values = keys.value.split(/[\s,]+/).filter(Boolean).slice(0, 100); apply(); });
    return [keys];
  }
  if (["before", "after"].includes(state.operator)) {
    const day = dateField({ "aria-label": "Day", value: state.values[0] ? localDay(state.values[0]) : "" });
    day.addEventListener("change", () => { state.values = day.value ? [new Date(day.value + "T00:00").toISOString()] : []; apply(); });
    return [day];
  }
  const choices = valueChoices(v, state.property) || [];
  return [h("div", { class: "view-condition-values", role: "group", "aria-label": "Values" }, choices.map((c) => {
    const row = menuItem(c.word, { lead: c.lead, role: "checkbox", checked: state.values.includes(c.value), onclick: () => {
      state.values = state.values.includes(c.value) ? state.values.filter((x) => x !== c.value) : [...state.values, c.value];
      showChecked(row, state.values.includes(c.value));
      apply();
    } });
    return row;
  }))];
}

// localDay is a time's day in the viewer's time zone, as a date field shows it.
function localDay(at) {
  const d = new Date(at);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
