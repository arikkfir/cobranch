// The activity of an issue, on its page (lib/issuepage.js) and beneath its side panel (lib/issuepanel.js): what lib/activity.js
// draws an activity from, and how a page keeps one while it draws itself again.

import { pageFilterIn } from "./activityfilter.js";
import { issueSubject } from "./chat.js";
import { eventLine } from "./issueevents.js";
import { visiting } from "./organization.js";
import { drawnActivity, writersNote } from "./pageactivity.js";

// issueActivity is the activity of the issue of page, as issueContext gives it, in place, "activity" on its page or
// "panelActivity" in the side panel: kept, the one drawn before, while it is of the same issue and its viewer may do the same
// there. branches are those that fix the issue, whose numbers its lines name. show has the page show it, before a link to a
// message of it does.
export function issueActivity({ org, issue, can, choices }, branches, place, { kept = null, show = () => {}, onCount } = {}) {
  const isVisitor = visiting(org), may = (p) => !isVisitor && can(p), marks = JSON.stringify([issue.number, issue.repository?.id, ...["messages.post", "messages.moderate", "agents.assign", "issues.write"].map(may)]);
  if (kept?.marks === marks) {
    if (JSON.stringify(kept.subject.branches) !== JSON.stringify(branches)) {
      kept.subject.branches = branches;
      kept.redraw();
    }
    return kept;
  }
  return drawnActivity(subjectOf({ org, issue, choices }, may, branches), place, { marks, show, filter: place === "activity" ? pageFilterIn(location.search) : undefined, onCount });
}

// subjectOf is the issue's conversation (lib/chat.js issueSubject) as its activity takes it, for a viewer who may do what may
// answers.
function subjectOf({ org, issue, choices }, may, branches) {
  const subject = issueSubject(org, issue.number, issue.identifier, may), isPublic = choices.repositories.find(({ id }) => id === issue.repository?.id)?.visibility === "public";
  Object.assign(subject, { branches, timeline: "/orgs/" + org.slug + "/issues/" + issue.number + "/timeline", ask: may("agents.assign"), directs: may("agents.assign") && may("issues.write"),
    ...writersNote(org, issue.repository?.slug), eventLine: (entry) => eventLine(org, entry, subject.branches) });
  if (isPublic) Object.assign(subject.readers, { words: "everyone, visitors too", firstWords: undefined });
  return subject;
}
