// What happened to a branch as its activity shows it (lib/activity.js): each event a line, in the words of
// lib/sentences/branchevents.js.

import { h } from "./dom.js";
import { drawnEvent } from "./eventline.js";
import { commitLink } from "./format.js";
import { principalParts } from "./principal.js";
import { eventMark, eventParts, whoDid } from "./sentences/branchevents.js";
import { base } from "./state.js";
import { link } from "./ui/actions.js";

// drawn is a sentence's part as it shows: a commit, a run, a delivery and an issue each a link to its page, on the pages at.
const drawn = (org, at) => (part) => {
  if (part.commit) return h("code", {}, commitLink(at, part.commit, { inSentence: false }));
  if (part.code) return h("code", {}, part.code);
  if (part.run) return h("code", {}, link(part.words, at.run(part.run), { "data-nav": "", title: "Run " + part.run }));
  if (part.delivery) return h("b", {}, link(part.words, at.delivery(part.delivery.environmentID, part.delivery.number), { "data-nav": "" }));
  return part.issue ? link(part.issue, base + org.slug + "/issues/" + part.issue, { "data-nav": "" }) : part.principal ? principalParts(part.principal).name : part;
};

// eventLine is the line of an entry of the activity of a branch of org: who did it first, unless its sentence tells it whole,
// and through which app. at are the repository's pages, and isMain is for its default branch.
export function eventLine({ org, at: pages, isMain }, { event, actor, app, at }) {
  const e = { ...event, actor };
  return drawnEvent({ who: whoDid(e), app, at, mark: eventMark(e, { isMain }), says: eventParts(e, { isMain }).map(drawn(org, pages)) });
}
