// The words that every page's sentences share: how a sentence says a count.

import { capitalized } from "../format.js";

const words = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

// inWords is a count as a sentence says it: none as no, up to ten in words, and more in figures.
export const inWords = (count) => words[count] ?? count.toLocaleString();

// countOf is a count of what one names, or many for any other number of them: "three artifacts", "no repositories".
export const countOf = (count, one, many = one + "s") => inWords(count) + " " + (count === 1 ? one : many);

// opening is a count as a sentence starts with it: "Three artifacts".
export const opening = (count, one, many) => capitalized(countOf(count, one, many));

// firstOf is names, or the first four of six or more and how many more there are, for a line with no room for them all.
export const firstOf = (names) => (names.length > 5 ? [...names.slice(0, 4), names.length - 4 + " more"] : names);

// inFigures is a count of what one names, or many for any other number of them, as a label says it: "12 branches".
export const inFigures = (count, one, many = one + "s") => count.toLocaleString() + " " + (count === 1 ? one : many);
