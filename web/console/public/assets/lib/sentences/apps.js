// What a connected app's row says of all who let it act for them.

import { inWords } from "./words.js";

const deeds = { administer: "reads, writes and runs the installation", write: "reads and writes", read: "reads" };

// appDeeds says what an app does, and as whom, given its connections, one for each person who let it: "reads and writes as
// Rosa Ruiz", "reads as each of them", or, when they let it do different things, "reads and writes as two of them, reads
// as one".
export function appDeeds(connections) {
  if (connections.length === 1) return deeds[connections[0].access] + " as " + (connections[0].person?.displayName ?? "someone since gone");
  const counted = Object.keys(deeds).map((access) => [access, connections.filter((c) => c.access === access).length]).filter(([, count]) => count);
  if (counted.length === 1) return deeds[counted[0][0]] + " as each of them";
  return counted.map(([access, count], i) => deeds[access] + " as " + inWords(count) + (i ? "" : " of them")).join(", ");
}
