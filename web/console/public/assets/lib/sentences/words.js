// The words that every page's sentences share: how a sentence says a count.

import { capitalized } from "../format.js";

const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// inWords is a count as a sentence says it: none as no, up to ten in words, and more in figures.
export const inWords = (count) => words[count] ?? count.toLocaleString();

// countOf is a count of what one names, or many for any other number of them: "three artifacts", "no repositories".
export const countOf = (count, one, many = one + "s") => inWords(count) + " " + (count === 1 ? one : many);

// opening is a count as a sentence starts with it: "Three artifacts".
export const opening = (count, one, many) => capitalized(countOf(count, one, many));

// inFigures is a count of what one names, or many for any other number of them, as a label says it: "12 branches".
export const inFigures = (count, one, many = one + "s") => count.toLocaleString() + " " + (count === 1 ? one : many);

// forTime is how long something took, from one moment to another, as a sentence says it: "40 seconds", "a minute",
// "2 hours and 5 minutes", "3 days".
export function forTime(from, to) {
  const seconds = Math.max(1, Math.floor((new Date(to) - new Date(from)) / 1000)), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  const of = (count, one, article = "a ") => (count === 1 ? article + one : count + " " + one + "s");
  if (seconds < 60) return of(seconds, "second");
  if (minutes < 60) return of(minutes, "minute");
  if (hours < 24) return of(hours, "hour", "an ") + (minutes % 60 ? " and " + of(minutes % 60, "minute") : "");
  return of(Math.floor(hours / 24), "day");
}
