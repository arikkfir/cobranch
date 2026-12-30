// What a connected app's row says of all who let it act for them.

import { inWords } from "./words.js";

const deeds = { administer: "reads, writes and runs the installation", write: "reads and writes", read: "reads" };

// peopleOf picks one of an app's connections for each person who let it act, that where they allow the most: a person has as
// many as the times they let it. Those whose person is gone can't be told apart, so each stands for one.
export const peopleOf = (connections) => [...Map.groupBy(connections, (c) => c.person?.id ?? c).values()]
  .map((theirs) => theirs.find((c) => c.access === Object.keys(deeds).find((access) => theirs.some((other) => other.access === access))));

// appDeeds says what an app does, and as whom, given a connection for each person who let it (peopleOf): "reads and writes as
// Rosa Ruiz", "reads as each of them", or, when they let it do different things, "reads and writes as two of them, reads
// as one".
export function appDeeds(people) {
  if (people.length === 1) return deeds[people[0].access] + " as " + (people[0].person?.displayName ?? "someone since gone");
  const counted = Object.keys(deeds).map((access) => [access, people.filter((c) => c.access === access).length]).filter(([, count]) => count);
  if (counted.length === 1) return deeds[counted[0][0]] + " as each of them";
  return counted.map(([access, count], i) => deeds[access] + " as " + inWords(count) + (i ? "" : " of them")).join(", ");
}
