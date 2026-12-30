// What happened to an issue, newest first, in the words of lib/sentences/issueevents.js: on its page one row for each event, on
// a line of dots in the tones of the statuses it went through (Figma "What moved it"), and in the side panel an Event each.

import { h } from "./dom.js";
import { ago, capitalized, monthDay, whenExactly } from "./format.js";
import { issueSection } from "./issuesections.js";
import { principalParts } from "./principal.js";
import { eventParts, eventTone, whoDid } from "./sentences/issueevents.js";
import { subjectLine } from "./subjectline.js";
import { eventRow, eventsOf, sideSection } from "./ui/containers.js";
import { unclaimedAvatar } from "./ui/people.js";

// drawn is a sentence's part as it shows, a subject line at size.
const drawn = (size) => (part) => (part.code ? h("code", { class: "issue-event-code" }, part.code) : part.subject ? subjectLine(part.subject, size) : part);

// nameOf is whom e names first, null where the event says itself what moved the issue; appWords say through which app they did it.
function nameOf(e) {
  const who = whoDid(e);
  return who && (who.principal ? principalParts(who.principal).name : who.name);
}
const appWords = (e) => (e.cause ? null : (e.app ? " via " + e.app.name : "") + " ");

// happenedOnPage is What happened on issue's page.
export const happenedOnPage = (issue, events) => issueSection({ title: "What happened" }, h("ol", { class: "issue-events" }, events.toReversed().map((e) => h("li", { class: "issue-event" + (eventTone(e) ? " tone-" + eventTone(e) : "") },
    h("p", { class: "issue-event-words" }, nameOf(e), appWords(e), eventParts(issue, e).map(drawn())), h("time", { class: "issue-event-time", datetime: e.at, title: whenExactly(e.at) }, ago(e.at, monthDay))))));

// happenedInPanel is the same in the side panel, whose events have the face of who did them, or who moved the issue's branch.
export const happenedInPanel = (issue, events) => sideSection({ title: "What happened" }, eventsOf(events.toReversed().map((e) => eventRow({ face: e.actor ? principalParts(e.actor).avatar : unclaimedAvatar(),
  name: nameOf(e), when: { at: e.at, words: capitalized(ago(e.at, monthDay)), exactly: whenExactly(e.at) } }, appWords(e), eventParts(issue, e).map(drawn("small"))))));
