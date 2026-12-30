// What the settings of an organization open with (lib/settings.js): a sentence on how its parts stand, and a line for each
// part, from the API's one read of them all. The read leaves out a part that the viewer may not open, and answers nothing
// where it fails: neither is ever said as none.

import { capitalized, plural } from "../format.js";
import { limitTone } from "../ui/data.js";
import { countOf } from "./words.js";

// line is what a part says of itself, note, and whether something in it waits for the viewer.
const line = (note, waits = false) => ({ note, waits });
// joined is the words that are there, with separator between them.
const joined = (separator, ...words) => words.filter(Boolean).join(separator);
// counted is a count with its words, and nothing for a count of zero.
const counted = (count, words) => (count ? count.toLocaleString() + " " + words : null);
// listed is what a part that lists things says: how many there are, and what more there is to say of them.
const listed = (count, one, ...more) => (count ? joined(", ", plural(count, one), ...more) : "None yet");
// doing is countOf with the verb of so many: "one webhook fails", "two webhooks fail".
const doing = (count, [one, many], [does, all]) => (count ? countOf(count, one, many) + " " + (count === 1 ? does : all) : null);

// isNear is whether so much of nearest, the limit an organization is nearest to, is taken that it asks for a look, which is
// when its meter changes its tone. spent is what of it is taken, then how much of that: the repositories by their count.
const isNear = (nearest) => !!nearest && limitTone(nearest.amount / nearest.limit) !== limitTone(0);
const limitNames = { gitData: "Git data", artifacts: "artifact storage", runArtifacts: "storage of run artifacts" };
const spent = ({ resource, amount, limit }) => (resource === "repositories" ? [amount + " of " + (limit === 1 ? "1 repository" : limit + " repositories")]
  : [limitNames[resource], "at " + Math.floor(100 * amount / limit) + "%"]);

// checkLine is how the newest publication check stands, or none, in a few words. Its report says the rest
// (lib/publication.js).
function checkLine(check) {
  if (!check) return line("never checked");
  if (check.state === "failed") return line("its check failed", true);
  if (check.state !== "done") return line("being checked");
  if (check.truncated) return line("too many findings", true);
  if (check.openFindingCount) return line(plural(check.openFindingCount, "finding") + " to decide", true);
  if (check.stale) return line("changed since its check");
  return line(check.cleared ? "clean" : "read only in part");
}

// membersLine counts the people, those invited and those who ask to join.
const membersLine = ({ memberCount, invitationCount, joinRequestCount }) => line(joined(" · ", memberCount === 1 ? "1 person" : counted(memberCount, "people"),
  counted(invitationCount, "invited"), counted(joinRequestCount, joinRequestCount === 1 ? "asks to join" : "ask to join")), joinRequestCount > 0);

// reviewersLine counts the reviewers, and those whose approval a merge needs.
function reviewersLine({ reviewerCount, requiredReviewerCount }) {
  const isEach = requiredReviewerCount === reviewerCount;
  return line(listed(reviewerCount, "reviewer", isEach ? (reviewerCount === 1 ? "required" : "all required") : counted(requiredReviewerCount, "required")));
}

// modelsLine counts the providers, those that lost the secret their key was in, and the models that agents run on.
const modelsLine = ({ providerCount, brokenProviderCount, usedModelCount }) => line(providerCount
  ? joined(" · ", listed(providerCount, "provider", counted(brokenProviderCount, "without a key")), counted(usedModelCount, usedModelCount === 1 ? "model in use" : "models in use")) : "None yet", brokenProviderCount > 0);

// organizationLines are each part's line, by its place under the settings' address: none for one that the summary leaves
// out, nor, without a summary, for any but General.
function organizationLines(org, summary) {
  const general = { "": line(org.name + " · " + org.visibility) };
  if (!summary) return general;
  const { members, roles, apiKeys, connectedApps, secrets, webhooks, usage: { nearestLimit }, agents, reviewers, publication, models } = summary;
  const check = checkLine(publication?.newestCheck);
  return { ...general, members: membersLine(members), roles: line(listed(roles.roleCount, "role", counted(roles.ownRoleCount, "of your own"))),
    "api-keys": apiKeys && line(listed(apiKeys.apiKeyCount, "key", counted(apiKeys.unusedAPIKeyCount, "never used"))),
    "connected-apps": connectedApps && line(listed(connectedApps.appCount, "app")), secrets: secrets && line(listed(secrets.secretCount, "secret")),
    webhooks: webhooks && line(listed(webhooks.webhookCount, "hook", counted(webhooks.failingWebhookCount, "failing")), webhooks.failingWebhookCount > 0),
    usage: line(nearestLimit ? capitalized(spent(nearestLimit).join(" ")) : "Without limits", isNear(nearestLimit)), agents: line(listed(agents.agentCount, "agent")), reviewers: reviewersLine(reviewers),
    publication: publication && line(capitalized(org.visibility) + " · " + check.note, check.waits), models: modelsLine(models) };
}

// nearLimit is spent as a clause.
function nearLimit(nearest) {
  const [what, share] = spent(nearest);
  return share ? "its " + what + " is " + share : what + (nearest.limit === 1 ? " is taken" : " are taken");
}

// checkClause is what the newest publication check, if any, waits for, as a clause, where checkLine says that it waits.
function checkClause(check) {
  if (check?.state === "failed") return "its publication check failed";
  if (check?.state !== "done") return null;
  return check.truncated ? "its publication check found too many findings" : doing(check.openFindingCount, ["finding"], ["waits for a decision", "wait for a decision"]);
}

// waiting is what in the settings waits for the viewer, who may do what can says, the most pressing first, each as a clause.
// The API says how the models stand to whoever reads the organization, and only whoever manages it can mend a provider.
function waiting({ members, apiKeys, webhooks, usage: { nearestLimit }, publication, models }, can) {
  return [doing(webhooks?.failingWebhookCount, ["webhook"], ["fails", "fail"]),
    can("org.manage") && doing(models.brokenProviderCount, ["model provider"], ["lost its key", "lost their keys"]),
    isNear(nearestLimit) && nearLimit(nearestLimit),
    doing(members.joinRequestCount, ["person", "people"], ["asks to join", "ask to join"]),
    checkClause(publication?.newestCheck),
    doing(apiKeys?.unusedAPIKeyCount, ["API key"], ["was never used", "were never used"])].filter(Boolean);
}

// organizationSettings is what the settings of org open with, for a viewer who may do what can says, given the API's
// summary of how their parts stand, or null where there is none, because reading it failed or is still on its way: now, who
// the organization is, then rest, the two most pressing things that wait for the viewer, if any does, and lines, each part's
// own (organizationLines).
export function organizationSettings(org, summary, can, failed) {
  const lines = organizationLines(org, summary);
  if (!summary) return { now: org.name + ", its settings.", rest: failed ? "How they stand couldn’t be read." : "How they stand is still being read.", waits: false, lines };
  const { members: { memberCount }, agents: { agentCount } } = summary;
  const [first, second] = waiting(summary, can);
  return { now: org.name + " is " + joined(" and ", memberCount === 1 ? "1 person" : counted(memberCount, "people"), agentCount && plural(agentCount, "agent")) + ".",
    rest: first ? capitalized(joined(", and ", first, second)) + "." : "Nothing here needs you.", waits: !!first, lines };
}
