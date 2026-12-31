// The line of an event in an activity (lib/activity.js), whatever it happened to (lib/issueevents.js, lib/branchevents.js).

import { h } from "./dom.js";
import { ago, monthDay, whenExactly } from "./format.js";
import { principalParts } from "./principal.js";
import { activityLine } from "./ui/activity.js";

// drawnEvent is the line of what happened at a time: who did it, { principal } or { name }, null where says, its words, tell
// it whole, through which app, if any, under mark, its { glyph, tone }.
export const drawnEvent = ({ who, app, at, mark, says }) => activityLine({ ...mark, words: [who && (who.principal ? principalParts(who.principal).name : h("b", {}, who.name)), who ? (app ? " via " + app.name : "") + " " : null, says],
  when: h("time", { datetime: at, title: whenExactly(at) }, ago(at, monthDay)) });
