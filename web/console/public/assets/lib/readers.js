// Who reads a message for some people alone (docs/cobranch/designs/activity.mdx, "Who reads a message"), as words and as
// whom a text mentions who won't read it, kept apart from the DOM so tests can run it.

import { andList } from "./format.js";
import { usernamesIn } from "./mentiondata.js";
import { shownPrincipal } from "./principaldata.js";

// namedCount is how many readers a mark names before it counts the rest.
const namedCount = 3;

// readerOf is principal p, in whichever shape the API or a menu named it, as a reader: { id, name, username, kind }. agent is the
// organization's own record of an agent, which a message's readers don't say they are.
export function readerOf(p, agent = null) {
  const { id, name, username, kind } = shownPrincipal(p, agent);
  return { id, name, username, kind };
}

// firstName is what a mark calls reader, one of readers: a person's first name, or all of it where two of them share it.
function firstName(reader, readers) {
  const first = ({ name, kind }) => (kind === "agent" ? name : name.split(" ")[0]);
  return readers.filter((other) => first(other) === first(reader)).length > 1 ? reader.name : first(reader);
}

// onlyWords says who alone reads a message besides the viewer, readers, as its mark does: "Only Noa and you".
export function onlyWords(readers) {
  const names = readers.map((reader) => firstName(reader, readers)), rest = names.length - namedCount;
  return "Only " + andList([...(rest > 0 ? [...names.slice(0, namedCount), rest + (rest === 1 ? " other" : " others")] : names), "you"]);
}
// allWords names each of them in full, for whoever points at the mark.
export const allWords = (readers) => "Only " + andList([...readers.map(({ name }) => name), "you"]) + " read it.";

// wontRead are those of known, readers, whom a message of text asks (askedID) or mentions, and who aren't among readerIDs.
export function wontRead(text, askedID, known, readerIDs) {
  const usernames = usernamesIn(text);
  return known.filter(({ id, username }) => (id === askedID || (username && usernames.includes(username.toLowerCase()))) && !readerIDs.includes(id));
}
// wontReadWords warns of them, and letWords is what the button that lets them read it says.
export const wontReadWords = (readers) => andList(readers.map(({ name }) => name)) + " won’t read this.";
export const letWords = (readers) => "Let " + (readers.length === 1 ? firstName(readers[0], readers) : "them") + " read it";

// narrowest are the readers of two texts that become one, each the named readers of one of them, or null for one that
// names none: those that both have, so that nobody reads what was written for others.
export const narrowest = (named, others) => (named && others ? named.filter(({ id }) => others.some((other) => other.id === id)) : named ?? others);
