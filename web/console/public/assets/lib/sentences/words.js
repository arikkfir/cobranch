// The words that every page's sentences share: how a sentence says a count, and what the server says.

import { plainText } from "../ansi.js";
import { capitalized } from "../format.js";

// unstopped is a sentence without its stop, for one that another follows or that stands alone.
export const unstopped = (text) => text.replace(/[.\s]+$/, "");

// sentence is what the server, or an estimate, says of something as a sentence of its own, and none for nothing. One that
// starts with the name of a file keeps it as it is. sentences are those of parts that say something, one after another.
export function sentence(text) {
  const words = unstopped(plainText(text || ""));
  return words && (words.startsWith("cobranch.yaml") ? words : capitalized(words)) + ".";
}
export const sentences = (...parts) => parts.filter(Boolean).join(" ");

// readyWords says how much of object o is there, for a kind that counts: "3 of 3 ready", or "1 of 1 done" for one that ends.
export function readyWords(o) {
  const [count, of] = (o.readiness || "").split("/");
  return of ? count + " of " + of + (["Job", "CronJob"].includes(o.kind) ? " done" : " ready") : o.readiness || "";
}

const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// inWords is a count as a sentence says it: none as no, up to ten in words, and more in figures.
export const inWords = (count) => words[count] ?? count.toLocaleString();

// countOf is a count of what one names, or many for any other number of them: "three artifacts", "no repositories".
export const countOf = (count, one, many = one + "s") => inWords(count) + " " + (count === 1 ? one : many);

// opening is a count as a sentence starts with it: "Three artifacts".
export const opening = (count, one, many) => capitalized(countOf(count, one, many));

// firstOf is names, or the first four of six or more and how many more there are, for a line with no room for them all.
export const firstOf = (names) => (names.length > 5 ? [...names.slice(0, 4), names.length - 4 + " more"] : names);

// listed are names in code, as a sentence lists them.
export const listed = (names) => names.flatMap((name, i) => [i === 0 ? "" : i === names.length - 1 ? " and " : ", ", { code: name }]).filter(Boolean);

// inFiles names the files of paths, or the first four of six or more and how many more there are.
export const inFiles = (paths) => (paths.length > 5 ? [...paths.slice(0, 4).flatMap((path) => [{ code: path }, ", "]).slice(0, -1), " and " + (paths.length - 4) + " more"] : listed(paths));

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
