// What the settings of an organization, those of a repository and the viewer's own open with (lib/settings.js): a sentence on
// how their parts stand, and a line for each part, from the API's one read of them all, or, for the viewer's own, from what each
// part lists. The read leaves out a part that the viewer may not open, and answers nothing where it fails: neither is ever said
// as none.

import { capitalized, plural } from "../format.js";
import { limitTone } from "../ui/data.js";
import { endsSoon, endWords, hasEnded } from "./account.js";
import { mainAsks } from "./merging.js";
import { countOf, inWords } from "./words.js";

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

// peopleSaid counts people, and nothing for none.
const peopleSaid = (count) => (count === 1 ? "1 person" : counted(count, "people"));

// membersLine counts the people, those invited and those who ask to join.
const membersLine = ({ memberCount, invitationCount, joinRequestCount }) => line(joined(" · ", peopleSaid(memberCount),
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

// said is what settings open with: now, the sentence on what they are of, then rest, the two most pressing
// of clauses, what waits for the viewer, if anything does, and lines, each part's own. unread says that nothing of how they
// stand is known, because reading it failed or is still on its way.
const unread = (now, lines, failed) => ({ now, rest: failed ? "How they stand couldn’t be read." : "How they stand is still being read.", waits: false, lines });
const said = (now, [first, second], lines) => ({ now, rest: first ? capitalized(joined(", and ", first, second)) + "." : "Nothing here needs you.", waits: !!first, lines });

// organizationSettings is what the settings of org open with, for a viewer who may do what can says, given the API's
// summary of how their parts stand, or null where there is none: who the organization is, what waits (waiting) and each
// part's line (organizationLines).
export function organizationSettings(org, summary, can, failed) {
  const lines = organizationLines(org, summary);
  if (!summary) return unread(org.name + ", its settings.", lines, failed);
  const { members: { memberCount }, agents: { agentCount } } = summary;
  return said(org.name + " is " + joined(" and ", peopleSaid(memberCount), agentCount && plural(agentCount, "agent")) + ".", waiting(summary, can), lines);
}

// ofItsOwn is what a part says that lists what is a repository's own, beside what its organization has: how many there are,
// and what more there is to say of them.
const ofItsOwn = (count, ...more) => joined(", ", (count ? count.toLocaleString() : "None") + " of its own", ...more);

// repositoryLines are each part's line of a repository's settings, as organizationLines are an organization's. A mirror waits
// only for a viewer who manages them, managesMirrors.
function repositoryLines(repo, summary, managesMirrors) {
  const general = { "": line(capitalized(repo.visibility) + " · merges through the queue") };
  if (!summary) return general;
  const { access, secrets, mirrors, webhooks, reviewers, labels, publication } = summary, check = checkLine(publication?.newestCheck);
  return { ...general, access: line(joined(" · ", peopleSaid(access.memberCount), access.agentCount && plural(access.agentCount, "agent"), access.apiKeyCount && plural(access.apiKeyCount, "API key"))),
    secrets: secrets && line(ofItsOwn(secrets.secretCount)), mirrors: line(listed(mirrors.mirrorCount, "mirror", counted(mirrors.failingMirrorCount, "failing"), counted(mirrors.waitingMirrorCount, "to review")), managesMirrors && mirrors.failingMirrorCount + mirrors.waitingMirrorCount > 0),
    webhooks: webhooks && line(ofItsOwn(webhooks.webhookCount, counted(webhooks.failingWebhookCount, "failing")), webhooks.failingWebhookCount > 0), reviewers: reviewersLine(reviewers),
    labels: labels && line(listed(labels.labelCount, "label")),
    publication: publication && line(capitalized(repo.visibility) + " · " + check.note, check.waits) };
}

// repositorySettings is what the settings of repo open with, as organizationSettings is an organization's, given what was read
// of them (pages/repo/settings.js), or null: who reads the repository and what a merge into its main needs, where main is
// there to say it.
export function repositorySettings(repo, read, can, failed) {
  const managesMirrors = can("repo.mirrors.manage"), lines = repositoryLines(repo, read?.summary, managesMirrors);
  if (!read) return unread(repo.slug + ", its settings.", lines, failed);
  const { summary: { mirrors, webhooks, publication }, requirements } = read;
  return said(repo.slug + " is " + joined(", and ", repo.visibility, requirements && mainAsks(requirements)) + ".",
    [managesMirrors && doing(mirrors.failingMirrorCount, ["mirror"], ["fails", "fail"]), managesMirrors && doing(mirrors.waitingMirrorCount, ["mirror"], ["waits for its review", "wait for their review"]),
      doing(webhooks?.failingWebhookCount, ["webhook"], ["fails", "fail"]), checkClause(publication?.newestCheck)].filter(Boolean), lines);
}

// themeWords are how Cobranch looks, by the viewer's theme.
const themeWords = { system: "As your device looks", light: "Light", dark: "Dark" };

// tokensLine counts the viewer's tokens, and says when the one that ends first of those that end within a week does.
function tokensLine(tokens, ending) {
  const endedCount = tokens.filter(hasEnded).length;
  const soon = ending.length === 1 ? "one " + endWords(ending[0]) : ending.length ? inWords(ending.length) + " end within a week" : null;
  return line(joined(", ", tokens.length ? tokens.length.toLocaleString() : "None yet", soon, endedCount && inWords(endedCount) + " ended"), ending.length > 0);
}

// ownSettings is what the viewer's settings open with, as organizationSettings is an organization's, given who they are, their
// theme and what was read of what acts as them (pages/settings.js), or null: on how many devices they are signed in, and which
// of their tokens is about to end.
export function ownSettings({ username }, theme, read, failed) {
  const lines = { "": line("Known as " + username), preferences: line(themeWords[theme]) };
  if (!read) return unread("Your settings.", lines, failed);
  const { sshKeys, tokens, connectedApps, grants, sessions } = read, ending = tokens.filter(endsSoon);
  return said(sessions.length > 1 ? "You are signed in on " + sessions.length.toLocaleString() + " devices." : "You are signed in here alone.",
    [ending.length === 1 ? "your token " + ending[0].name + " " + endWords(ending[0]) : ending.length ? inWords(ending.length) + " of your tokens end within a week" : null].filter(Boolean),
    { ...lines, "ssh-keys": line(listed(sshKeys.length, "key")), tokens: tokensLine(tokens, ending), "connected-apps": line(listed(connectedApps.length, "app")),
      artifacts: line(grants.length ? grants.length.toLocaleString() + (grants.length === 1 ? " sees" : " see") + " all of them" : "Only you"), sessions: line(plural(sessions.length, "device")) });
}
