// What happened to a delivery as its activity shows it (lib/activity.js): each event a line, in the words of
// lib/sentences/deliveryevents.js.

import { h } from "./dom.js";
import { ago, monthDay, shortSHA, whenExactly } from "./format.js";
import { principalParts } from "./principal.js";
import { eventMark, eventParts } from "./sentences/deliveryevents.js";
import { link } from "./ui/actions.js";
import { activityLine } from "./ui/activity.js";

// drawn is a sentence's part as it shows: what it names a link to its page, where at, its repository's links, has one.
const drawn = (at, { d }) => (part) => {
  const { strong, root, sha, tag, principal, branch, delivery, environment } = part;
  if (strong) return h("b", {}, strong);
  if (root) return h("b", {}, h("code", {}, root));
  if (sha) return at.commit ? link(shortSHA(sha), at.commit(sha), { "data-nav": "", title: sha }) : h("code", { title: sha }, shortSHA(sha));
  if (tag) return h("code", {}, tag);
  if (principal) return principalParts(principal).name;
  if (branch) return link("#" + branch.number, branch.archived ? at.archived(branch.id) : at.branchPage(branch.name), { "data-nav": "", title: branch.name });
  if (delivery) return link(h("span", {}, "delivery " + delivery), at.delivery(d.environmentID, delivery), { "data-nav": "" });
  return environment ? link(h("b", {}, environment), at.environment(d.environmentID), { "data-nav": "" }) : part;
};

// eventLine is the line of entry, an event of the delivery that facts are of (lib/sentences/deliveryevents.js).
export const eventLine = (at, entry, facts) => activityLine({ ...eventMark(entry, facts), words: eventParts(entry, facts).map(drawn(at, facts)),
  when: h("time", { datetime: entry.at, title: whenExactly(entry.at) }, ago(entry.at, monthDay)) });
