// When a secret that Cobranch gives out ends: the field a dialog asks it with.

import { calendarDay } from "./format.js";
import { dateField, formField, select } from "./ui/forms.js";

const day = 864e5;
const choiceWords = { 7: "In 7 days", 30: "In 30 days", 90: "In 90 days", 365: "In a year", never: "Never", date: "On a date…" };

// expiryField is a Form field named label that asks when a secret ends, by choices: a number of days, never, or date, a
// day to pick, within a year where a secret always ends. It opens on standard, which the API takes when nothing is said, so value, what a request says of it,
// says nothing of that one.
export function expiryField(label, choices, standard) {
  const dayIn = (dayCount) => calendarDay(new Date(Date.now() + dayCount * day));
  const date = dateField({ size: "l", hidden: true, min: dayIn(1), max: choices.includes("never") ? null : dayIn(365), "aria-label": "The day it ends" });
  const pick = select(choices.map((choice) => [String(choice), choiceWords[choice]]), { size: "l", value: String(standard),
    onchange: () => { date.hidden = pick.value !== "date"; date.required = !date.hidden; } });
  const endsAt = () => (pick.value === "date" ? new Date(date.value + "T00:00:00") : new Date(Date.now() + Number(pick.value) * day)).toISOString();
  const value = () => (pick.value === String(standard) ? {} : pick.value === "never" ? { neverExpires: true } : { expiresAt: endsAt() });
  return { el: formField(label, [pick, date]), value };
}
