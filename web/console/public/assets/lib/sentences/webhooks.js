// What the settings say of a webhook (lib/webhooks.js): what it hears, about which branches and issues, how it is told and
// how its last call went, in a line; and what it was sent, what answered, and when a call that failed is tried again.

import { andList, capitalized, fromNow, nextTime, onDay, sinceDay } from "../format.js";

// kinds are the events that a webhook may hear, by the API's name, in the order that its form lists them, down the first
// column, then the second: option is what the form calls each, heard what a line calls all of them, and happened what one of
// them says of what it was about. unstarted are those of what can't start, by what doesn't.
export const kinds = [
  { kind: "push", option: "Pushes", heard: "pushes", happened: "A push" },
  { kind: "branch.merged", option: "Merges", heard: "merges", happened: "A branch merged" },
  { kind: "branch.status_changed", option: "A branch’s status", heard: "branches’ status", happened: "A branch’s status changed" },
  { kind: "branch.conflicted", option: "A conflict with main", heard: "conflicts with main", happened: "A branch came to conflict with main" },
  { kind: "auto_merge.changed", option: "Auto-merge", heard: "auto-merge", happened: "Auto-merge changed" },
  { kind: "review.submitted", option: "Reviews", heard: "reviews", happened: "A review was submitted" },
  { kind: "message.posted", option: "Messages", heard: "messages", happened: "A message was posted" },
  { kind: "issue.changed", option: "Issues", heard: "issues", happened: "An issue changed" },
  { kind: "run.ended", option: "Jobs", heard: "jobs", happened: "A job ended" },
  { kind: "delivery.ended", option: "Deliveries", heard: "deliveries", happened: "A delivery ended" },
  { kind: "run.stalled", option: "A job that can’t start", unstarted: "jobs", happened: "A job couldn’t start" },
  { kind: "delivery.stalled", option: "A delivery that can’t start", unstarted: "deliveries", happened: "A delivery couldn’t start" },
  { kind: "task.stalled", option: "A task that can’t start", unstarted: "tasks", happened: "A task couldn’t start" },
];
export const isKnown = (kind) => kinds.some((known) => known.kind === kind);

// heardWords are what the events of a webhook are, in the order of kinds: those that end or change, and one that the Console
// doesn't know yet by its API name, plus what can't start.
function heardWords(events) {
  const heard = kinds.filter(({ kind }) => events.includes(kind)), unknown = events.filter((kind) => !isKnown(kind));
  const unstarted = heard.flatMap((k) => k.unstarted ?? []);
  const told = heard.length === kinds.length ? ["everything", andList(unknown)]
    : [andList([...heard.flatMap((k) => k.heard ?? []), ...unknown]), unstarted.length ? andList(unstarted) + " that can’t start" : ""];
  return told.filter(Boolean).join(", plus ");
}

// hearsWords says what webhook w hears: its events, and the branches and issues that they are about where it watches any, an
// issue by its key in the organization, issueKey, where it has one.
export function hearsWords({ events, branches, issues }, issueKey) {
  const watched = [...branches, ...issues.map((number) => (issueKey ? issueKey + "-" : "#") + number)];
  return capitalized(heardWords(events)) + (watched.length ? ", about " + andList(watched) + " alone" : "");
}

// answered is what the receiver answered a call: its status line, which the call's reason holds when it failed, or its code
// alone, or what went wrong when nothing answered.
const statusTexts = { 200: "OK", 201: "Created", 202: "Accepted", 204: "No Content" };
export function answered({ statusCode, reason = "" }) {
  const said = reason.replace(/^the receiver answered /, "");
  if (statusCode) return said.startsWith(String(statusCode)) ? said : [statusCode, statusTexts[statusCode]].filter(Boolean).join(" ");
  return said ? "no answer (" + said + ")" : "no answer";
}

// calledWords says how the last call of webhook w went, and since when they fail, or null of one that was never called. Why
// nothing answered is in what it was sent.
function calledWords({ lastDelivery: last, failingSince }) {
  if (!last) return null;
  if (last.state === "delivered") return "last called " + onDay(last.attemptedAt);
  const got = last.statusCode ? answered(last) : "no answer";
  return last.state === "failed" ? "failing since " + sinceDay(failingSince ?? last.attemptedAt) + ", with " + got : got + " " + onDay(last.attemptedAt) + ", tries again " + nextTime(last.dueAt);
}

// webhookLine says all that of webhook w, with how its calls carry an event where they don't as it is, and the headers they add.
export const webhookLine = (w, issueKey) => [hearsWords(w, issueKey), calledWords(w), w.bodyFormat === "text" ? "as text" : null,
  w.headerNames.length ? (w.headerNames.length > 1 ? "with the headers " : "with the header ") + andList(w.headerNames) : null].filter(Boolean).join(" · ");

// callStanding is how the calls of webhook w go, by its last one, as statusWord takes it, or null of one never called. What
// fails may still be tried again.
export const callStanding = ({ lastDelivery: last }) => !last ? null : last.state === "delivered" ? ["success", "circle-check", "Delivering"]
  : last.state === "failed" ? ["danger", "circle-x", "Failing"] : ["warning", "refresh-cw", "Trying again"];

// deliveryStanding is how the delivery d of one event stands, as statusWord takes it.
export const deliveryStanding = (d) => d.state === "delivered" ? ["success", "circle-check", "Delivered"] : d.state === "failed" ? ["danger", "circle-x", "Failed"]
  : d.attemptCount ? ["warning", "refresh-cw", "Trying again"] : ["info", "clock", "Waiting"];

// deliveryTitle says what the delivery d is of, and when that happened.
export const deliveryTitle = (d) => (kinds.find(({ kind }) => kind === d.eventKind)?.happened ?? d.eventKind) + ", " + fromNow(d.queuedAt);

// tryWords is a try by its place among a delivery's.
const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const tryWords = (count) => (ordinals[count - 1] ? "the " + ordinals[count - 1] + " try" : "try " + count);

// deliveryLine says how the tries of the delivery d went: what answered the last, and when the next comes, or that none does.
export function deliveryLine(d) {
  const last = tryWords(d.attemptCount), got = last + " got " + answered(d);
  if (d.state === "delivered") return answered(d) + " on " + last;
  if (d.state === "failed") return d.attemptCount > 1 ? "Gave up after a day: " + got : d.statusCode ? "Gave up: " + got : capitalized(d.reason || "Gave up");
  return d.attemptCount ? capitalized(got) + ". Tries again " + nextTime(d.dueAt) : "Not tried yet";
}
