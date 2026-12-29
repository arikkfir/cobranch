// The publication check in the Console: Settings · Publication of a repository, or of an organization's own content,
// which shows the newest check and its findings, and the part of a Make public dialog that says whether that check
// lets the dialog publish (the publication check design,
// https://github.com/arikkfir-org/cobranch/blob/main/docs/cobranch/designs/publication-check.mdx).

import { api, apiPage } from "./api.js";
import { artifactHref } from "./artifacts.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { fromNow, commitLink, plural, shortSHA, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { pause, readTagged, watchLists } from "./live.js";
import { previewButton } from "./preview.js";
import { andList } from "./reviewerdata.js";
import { render } from "./router.js";
import { base, follows, me } from "./state.js";
import { issueIcon } from "./statusicons.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { listOf, listRow, notice, noticeWith, settingsCard, statusSentence } from "./ui/containers.js";
import { formField, textArea } from "./ui/forms.js";
import { menuButton, menuItem, moreButton } from "./ui/overlay.js";
import { statusWord } from "./ui/status.js";

// checksPath is where the API keeps the checks of scope: a repository's ({ org, repo }), or an organization's own
// content ({ org }).
export const checksPath = ({ org, repo }) => "/orgs/" + org.slug + (repo ? "/repos/" + repo.slug : "") + "/publication-checks";

// publicAccessAllowed is whether this installation allows public access, as its API says; an API that doesn't say
// allows it, and refuses a switch it wouldn't take.
export const publicAccessAllowed = () => api("GET", "/installation").then((i) => i.publicAccess !== "forbidden", () => true);

// reportHref is scope's Settings · Publication, which shows its newest check.
const reportHref = ({ org, repo }) => base + org.slug + (repo ? "/" + repo.slug : "") + "/settings/publication";

// scopeName is what a check of scope reads, as a sentence names it: the repository's slug or the organization's name.
const scopeName = ({ org, repo }) => repo ? repo.slug : org.name;

// unfinished reports whether c has yet to end, pending or scanning.
const unfinished = (c) => c.state === "pending" || c.state === "scanning";

// decisions is how a decided finding stands, as its Status word says it.
const decisions = { fixed: ["success", "circle-check", "Fixed"], dismissed: ["neutral", "circle-slash", "Dismissed"] };
// rules names the credential patterns a check matches, as people call what each finds.
const rules = {
  "cobranch-token": "Cobranch token", "private-key": "Private key", "aws-access-key-id": "AWS access key", "github-token": "GitHub token",
  "github-fine-grained-token": "GitHub fine-grained token", "gitlab-token": "GitLab token", "google-api-key": "Google API key", "slack-token": "Slack token",
  "slack-webhook": "Slack webhook", "stripe-secret-key": "Stripe secret key", "anthropic-api-key": "Anthropic API key", "openai-api-key": "OpenAI API key",
  "npm-token": "npm token", "pypi-token": "PyPI token", "sendgrid-api-key": "SendGrid API key", "digitalocean-token": "DigitalOcean token",
  "hashicorp-vault-token": "Vault token", "azure-storage-key": "Azure storage key",
};

const count = (n) => n.toLocaleString();
// many is a count of things in words, "1,204 files", as plural says it with the count grouped, or with words for a
// word whose plural isn't its own with an s.
const many = (n, word, words) => count(n) + (words && n !== 1 ? " " + words : plural(n, word).replace(/^\d+/, ""));
// remoteName is a mirror's remote without its scheme and the user it signs in as, as the Mirrors tab names it.
const remoteName = (m) => m.url.replace(/^[a-z]+:\/\/([^@/]*@)?/, "");

// firstReads is what a check of scope reads, before it is public.
const firstReads = ({ repo }) => repo
  ? "Before the repository opens to everyone, Cobranch reads all that a visitor would for secrets: its whole Git history, its runs and their logs, its issues, reviews and chats, and its deliveries. You decide each finding."
  : "Before the organization opens to everyone, Cobranch reads what it would publish of itself, its name and its address, for secrets. You decide each finding.";

// standing is how scope's newest check c stands, or none, as the report's Status sentence says it: its tone, its icon, where it
// stands and why. A check that found too much, or that what it read outlived, no longer vouches for scope; one from before checks
// read everything never did.
function standing(scope, c, whoIs) {
  const name = scopeName(scope);
  if (!c) return ["neutral", "shield-check", "No check yet.", scope.repo ? "Start one to see what publishing this repository would make public. Adding a public mirror starts one too." : "Start one to see what making " + name + " public would show of it."];
  const by = c.createdByID && whoIs(c.createdByID), asker = by ? ", by " + by : "";
  const at = (time) => h("span", { title: whenExactly(time) }, fromNow(time));
  const again = c.reason ? " Its last attempt failed: " + c.reason + " It tries again." : "";
  if (c.state === "pending") return ["info", "clock", "The check waits to start.", ["Asked for ", at(c.createdAt), asker, ".", again]];
  if (c.state === "scanning") return ["info", "loader-circle", "Cobranch reads it now.", ["Started ", at(c.startedAt || c.createdAt), asker, ". Its findings show once it ends.", again]];
  if (c.state === "failed") return ["danger", "circle-x", "The check failed", [at(c.finishedAt), asker, ". ", c.reason]];
  const checked = ["Checked ", at(c.finishedAt), asker, "."], openCount = c.openFindingCount, decidedCount = c.findingCount - openCount, changed = c.stale ? " What it read changed since." : "";
  if (c.truncated) return ["danger", "circle-x", "Too many findings to be clean.", [checked, " It recorded the first " + count(c.findingCount) + ": take them out of what " + name + " would publish, then check again.", changed]];
  if (openCount) return ["warning", "circle-alert", many(openCount, "finding") + " to decide.", [checked, openCount === 1 ? " Mark it fixed, or dismiss it." : " Mark each fixed, or dismiss it.", decidedCount ? " " + count(decidedCount) + " more " + (decidedCount === 1 ? "is" : "are") + " decided." : "", changed]];
  if (c.stale) return ["warning", "history", "It changed since the check.", [checked, " It was clean then, but no longer vouches for making " + name + " public: check again to read it as it is now.", scope.repo ? " Public mirrors keep syncing meanwhile." : ""]];
  if (!c.cleared) return ["warning", "history", "It was read only in part.", [checked, " That check read less than " + name + " would publish: check again."]];
  return ["success", "circle-check", "Clean.", [checked, c.findingCount ? " Each of its " + many(c.findingCount, "finding") + " is fixed or dismissed." : " It found nothing that looks like a secret."]];
}

// previewable is whether scope ({ org } or { org, repo }) may be previewed as a visitor: where it could turn public,
// an organization, or a repository of a public one, on an installation that allows public access.
const previewable = async (scope) => (!scope.repo || scope.org.visibility === "public") && await publicAccessAllowed();

// publicationReport is scope's Settings · Publication (Figma "Settings", Publication): how the newest check stands, its
// findings, which whoever may publish scope marks fixed, dismisses or reopens, and what it read. For a repository, a
// notice names the public mirrors that wait for a clean check. Check again starts one, unless one is unfinished, which it
// would answer instead: it leads the page while nothing else vouches for scope. A public repository's page then lists
// what its runs' logs held since it turned public (logFindingsCard). It answers the page's elements and
// the lists it read, each a path and its ETag, for the page to follow; at links a repository's commits, files, runs
// and branches.
export async function publicationReport(scope, { at, fail }) {
  const checks = checksPath(scope);
  const { org, repo } = scope;
  const mirrorList = repo ? "/orgs/" + org.slug + "/repos/" + repo.slug + "/mirrors" : null;
  const logList = repo && repo.visibility === "public" ? logFindingsPath(org, repo) : null;
  const [page, mirrorsAnswer, members, previews, logs] = await Promise.all([readTagged(checks + "?limit=1"), mirrorList ? readTagged(mirrorList) : null,
    api("GET", "/orgs/" + org.slug + "/members").then((d) => d.members, () => []), previewable(scope), logList ? apiPage(logList) : null]);
  const lists = [[checks + "?limit=1", page.tag]];
  if (mirrorsAnswer) lists.push([mirrorList, mirrorsAnswer.tag]);
  if (logs) lists.push([logList, logs.tag]);
  const item = page.data.checks.length ? checks + "/" + page.data.checks[0].id : null;
  const answer = item ? await readTagged(item) : null;
  if (answer) lists.push([item, answer.tag]);
  const { check, findings } = answer ? answer.data : { check: null, findings: [] };
  const mirrors = mirrorsAnswer ? mirrorsAnswer.data.mirrors : [];
  const names = new Map([...members.map((m) => [m.userID, m.displayName]), ...mirrors.map((m) => [m.principalID, "the mirror of " + remoteName(m)]), [me.id, "you"]]);
  // whoIs names a principal a check or a finding names: the viewer, a mirror by its remote, or a member, and nobody it
  // can't tell.
  const whoIs = (id) => names.get(id);
  const isRunning = !!check && unfinished(check), hasFailed = !!check && (check.state === "failed" || check.truncated);
  const vouches = isRunning || (check && !hasFailed && (check.openFindingCount > 0 || check.cleared));
  const start = (vouches ? secondaryButton : primaryButton)(check ? "Check again" : "Start check", { size: "m", onclick: () => api("POST", checks, {}).then(render).catch(fail) });
  const decide = (f, decision) => api("PATCH", item + "/findings/" + f.id, { decision },
    { "If-Match": '"' + f.version + '"', "Content-Type": "application/merge-patch+json" }).then(render).catch(fail);
  const rows = isRunning || !check ? [] : [...findings.map((f) => findingRow(f, { place: where(f, at, org), whoIs, decide: (decision) => decide(f, decision) })), ...(check.state === "done" ? readRows(check, findings) : [])];
  return { lists, elements: [settingsCard({ title: "Going public", about: firstReads(scope), actions: [previews ? previewButton(scope) : null, isRunning ? null : start],
    foot: repo ? "Making it public waits for a clean check of it as it is now, and a public mirror syncs only while the newest check is clean." : "Making " + org.name + " public waits for a clean check of it as it is now. Each repository checks its own history, under its Publication." },
  statusSentence(...standing(scope, check, whoIs)), waitingNotice(mirrors.filter((m) => m.state === "active" && m.visibility === "public" && !m.publicationCleared), isRunning, hasFailed),
  rows.length ? listOf(rows, { flush: true }) : null), logs ? logFindingsCard(logList, logs, at, whoIs, fail) : null].filter(Boolean) };
}

// waitingNotice names the active public mirrors that wait for a clean check, and what they wait for: this check to end and its
// findings to be decided, or, once it failed or found too much to be clean, a newer one.
function waitingNotice(waiting, running, failed) {
  if (!waiting.length) return null;
  const remotes = waiting.map(remoteName).join(", ");
  const verb = waiting.length === 1 ? " syncs" : " sync";
  const title = failed ? (waiting.length === 1 ? "A public mirror waits for a clean check" : plural(waiting.length, "public mirror") + " wait for a clean check")
    : waiting.length === 1 ? "A public mirror waits for this check" : plural(waiting.length, "public mirror") + " wait for this check";
  const message = failed ? remotes + verb + " once a newer check is clean."
    : remotes + verb + (running ? " once the scan ends and every finding is fixed or dismissed." : " once every finding is fixed or dismissed.");
  return notice(failed ? "danger" : "warning", title, message);
}

// readRows are the rows of what a done check c read, each clean or with how many of its findings wait for a decision, and
// of what it looked for: of an organization, what it says of itself; of a repository, its history, and everything else
// that a visitor would read, for a check that read it. One that found too much tells nothing of what it has no finding in.
function readRows(c, findings) {
  const open = findings.filter((f) => !f.decision), isHistory = (f) => ["file", "commit", "tag", "ref"].includes(f.object);
  const row = (title, meta, openCount) => listRow({ glyph: openCount ? "circle-alert" : c.truncated ? "circle-dashed" : "circle-check", title, meta, wrapped: true },
    openCount ? statusWord("warning", "circle-alert", count(openCount) + " to decide") : c.truncated ? null : statusWord("success", "circle-check", "Clean"));
  const history = [many(c.fileCount, "file"), many(c.commitCount, "commit message"), many(c.tagCount, "annotated tag")];
  const read = c.sources.includes("organization") ? [row("What it says of itself", "Its name and its address", open.length)]
    : [row("Its history", andList(history) + (c.skippedFileCount ? "; " + many(c.skippedFileCount, "file") + " skipped, binary or over 16 MiB" : ""), open.filter(isHistory).length),
      c.sources.length > 1 ? row("Everything else a visitor reads", rowsRead(c), open.filter((f) => !isHistory(f)).length) : null];
  return [...read, listRow({ glyph: "search", title: "What it looked for", wrapped: true, meta: "What credentials look like, and " + many(c.searchedSecretCount, "stored secret") + " by value, as they are and encoded" +
    (c.unsearchedSecretCount ? "; " + count(c.unsearchedSecretCount) + " too short to search" : "") })];
}

// rowsRead is what a check read beside the history, each kind it read any of.
function rowsRead(c) {
  const read = [[c.annotationCount, "annotation"], [c.runCount, "run"], [c.logCount, "log"], [c.issueCount, "issue"], [c.labelCount, "label"],
    [c.commentCount, "comment"], [c.reviewCount, "review"], [c.deliveryCount, "delivery", "deliveries"], [c.environmentCount, "environment"],
    [c.artifactCount, "artifact"]]
    .filter(([n]) => n).map(([n, word, words]) => many(n, word, words));
  return (andList(read) || "Its name and description") + (c.skippedLogCount ? "; " + many(c.skippedLogCount, "log") + " skipped, over 16 MiB" : "");
}

// findingRow is the row of f, a check's finding or a log's: what it found, over its place, how it was found, and why it was
// decided, where someone said. Decide opens the decisions it takes, which decide is given, and once it is decided its
// decision shows, with who took it and when in its tooltip, and what takes it back.
function findingRow(f, { place, whoIs, decide }) {
  const [tone, glyph, words] = decisions[f.decision] || [], decidedBy = f.decidedByID && whoIs(f.decidedByID);
  const fixedMeans = f.runNumber ? "It's rotated, so it works no more" : "It's gone from what would be published, or rotated, so publishing it harms nobody";
  return listRow({ glyph: "triangle-alert", title: foundName(f), wrapped: true, meta: [place, " · ", foundBy(f), f.reason ? " · Why: " + f.reason : null] },
    f.decision ? [statusWord(tone, glyph, words, { title: words + (decidedBy ? " by " + decidedBy : "") + ", " + fromNow(f.decidedAt) }),
      moreButton("More about " + foundName(f), () => [menuItem("Reopen", { glyph: "history", title: "Take the decision back", onclick: () => decide(null) })])]
      : menuButton(secondaryButton("Decide", { menu: true }), () => [menuItem("Mark fixed", { glyph: "circle-check", title: fixedMeans, onclick: () => decide("fixed") }),
        menuItem("Dismiss", { glyph: "circle-slash", title: "It's no secret", onclick: () => decide("dismissed") })], { name: "Decide on " + foundName(f), align: "end" }));
}

// foundName names what f found: a stored secret by its name, a file no check reads, or what people call what a pattern
// finds.
const foundName = (f) => f.kind === "secret" ? f.secretName : f.kind === "unscanned" ? "A file no check reads" : rules[f.rule] || f.rule;

// foundBy says how f was found.
const foundBy = (f) => f.kind === "secret" ? "A stored secret's value" : f.kind === "unscanned" ? "Look at it yourself" : "Pattern " + f.rule;

// logFindingsPath is where the API keeps what a repository's runs' logs held that looks like a secret.
export const logFindingsPath = (org, repo) => "/orgs/" + org.slug + "/repos/" + repo.slug + "/log-findings";

// logFindingRow is the row of f, a log finding that list's page shows: Mark fixed and Dismiss ask why.
export const logFindingRow = (f, { list, at, whoIs, fail }) => findingRow(f, { whoIs,
  place: [link("Run #" + f.runNumber, at.run(f.runNumber) + "?step=" + encodeURIComponent(f.container), { inSentence: true, "data-nav": "" }), ", the log of " + f.container + ", line " + f.line + " · ",
    h("span", { title: whenExactly(f.createdAt) }, fromNow(f.createdAt))],
  decide: (decision) => decision ? askWhy(list, f, decision) : decideLogFinding(list, f, null, null).then(render).catch(fail) });

// logFindingsCard is Settings · Publication's card of a public repository's log findings, from first, the newest
// page: what its runs' logs held that looks like a secret since it turned public, newest first; Older findings lists the
// next page, and stops the page following what it shows, which a draw would drop.
function logFindingsCard(list, first, at, whoIs, fail) {
  const row = (f) => logFindingRow(f, { list, at, whoIs, fail });
  const { findings } = first.data, rows = listOf(findings.map(row), { flush: true });
  let next = first.next;
  const older = ghostButton("Older findings", { size: "m", onclick: async () => {
    follows(null);
    showBusy(older);
    try {
      const page = await apiPage(next);
      rows.append(...page.data.findings.map(row));
      next = page.next;
      if (!next) older.remove();
    } catch (err) {
      fail(err);
    } finally {
      showReady(older);
    }
  } });
  return settingsCard({ title: "Since it turned public", about: "Cobranch searches each run's logs for what looks like a secret as it keeps them, once the run ends. A visitor may have read a log by then: rotate a secret it holds before you mark it fixed, or dismiss what is no secret, saying why." },
    findings.length ? rows : statusSentence("success", "circle-check", "Nothing found.", "No run's log has looked like it holds a secret since."), next ? h("div", {}, older) : null);
}

// logFindingsNotice is the notice of a run of a public repository whose logs hold findings nobody decided yet, for
// someone who may decide them: the first and how many more, what to do of them, and a link to report, Settings ·
// Publication, where they are decided.
export function logFindingsNotice(findings, report) {
  if (!findings.length) return null;
  const [f] = findings;
  const many = findings.length > 1;
  return notice("warning", "Its logs hold what looks like " + (many ? findings.length + " secrets" : "a secret"),
    foundName(f) + " in the log of " + f.container + ", line " + f.line + (many ? ", and " + (findings.length - 1) + " more" : "") +
      ". The repository is public, so a visitor may have read " + (many ? "them: rotate each" : "it: rotate it") + ", then mark it fixed, or dismiss it if it is no secret.",
    secondaryButton("Open Publication", { href: report, "data-nav": "" }));
}

// decideLogFinding records decision (fixed, dismissed, or null to reopen) of f, one of the log findings at list, and
// why, at the version shown.
const decideLogFinding = (list, f, decision, reason) => api("PATCH", list + "/" + f.id, { decision, reason },
  { "If-Match": '"' + f.version + '"', "Content-Type": "application/merge-patch+json" });

// askWhy asks why f, one of the log findings at list, is fixed or dismissed (decision), and records it with the reason
// given.
function askWhy(list, f, decision) {
  const why = textArea({ name: "reason", required: true, maxlength: 1000, rows: 3 });
  const place = foundName(f) + " in the log of " + f.container + ", line " + f.line + ", of run #" + f.runNumber + ". ";
  openDialog({ title: decision === "fixed" ? "Mark the finding fixed" : "Dismiss the finding", action: decision === "fixed" ? "Mark fixed" : "Dismiss",
    body: [h("p", {}, place + (decision === "fixed" ? "A visitor may have read it: mark it fixed once it is rotated and works no more." : "Dismiss it when it is no secret, such as a test fixture's value.")),
      formField("Why", why, "Kept with the decision, for whoever reads it next.")],
    submit: () => decideLogFinding(list, f, decision, why.value).then(render) });
}

// where is where a finding sits: the file at the commit that brought it in, the commit whose message holds it, the
// annotated tag's ref, what the ref whose name holds it points at, or the row that holds it, then what holds it and its
// line.
function where(f, at, org) {
  const line = f.line ? ", line " + f.line : "", to = (href, words) => link(words, href, { inSentence: true, "data-nav": "" });
  if (f.object === "file") {
    return [f.commitSHA ? to(at.blob(f.commitSHA, f.path), h("code", {}, f.path)) : h("code", {}, f.path), line,
      f.commitSHA ? [", brought in by ", commitLink(at, f.commitSHA)] : null, f.occurrenceCount > 1 ? ", in " + f.occurrenceCount + " versions" : ""];
  }
  if (f.object === "commit") return ["The message of commit ", to(at.commit(f.commitSHA || f.objectSHA), h("code", {}, shortSHA(f.commitSHA || f.objectSHA))), line];
  if (f.object === "tag") return ["The message of the annotated tag ", h("code", {}, f.path || shortSHA(f.objectSHA)), line];
  if (f.object === "ref") {
    // A branch names a commit, which the finding links; a tag alone may name an annotated tag, which has no page.
    return ["The name of " + (f.occurrenceCount > 1 ? count(f.occurrenceCount) + " refs that point" : "a branch or tag that points") + " at ", f.commitSHA ? commitLink(at, f.commitSHA) : h("code", {}, shortSHA(f.objectSHA))];
  }
  const [name, what] = rowPlace(f, at, org, to);
  const among = f.object === "artifact" ? " of its versions" : " of its job's runs";
  return [name, what ? ", " + what : "", line, f.commitSHA && f.object !== "review" ? [", on ", commitLink(at, f.commitSHA)] : null,
    f.occurrenceCount > 1 ? ", in " + count(f.occurrenceCount) + among : ""];
}

// fields names a row's fields as people call them.
const fields = { slug: "URL name", name: "name", description: "description", summary: "summary", link: "link", trigger: "trigger",
  definition: "job definition", reason: "reason it ended", steps: "steps", title: "title", activity: "history", body: "body",
  branch: "branch", namespace: "namespace", revision: "revision", objects: "objects", note: "note" };

// rowPlace is the row a finding sits in, by its name and as a link, which to makes, to its page where it has one, an issue or a
// branch after its live status icon, and what of it holds the finding.
function rowPlace(f, at, org, to) {
  const field = fields[f.field] || f.field;
  const issue = () => h("span", {}, issueIcon(org.slug, { number: f.objectNumber }), "\u00a0", to(base + org.slug + "/issues/" + f.objectNumber, org.issueKey + "-" + f.objectNumber));
  switch (f.object) {
    case "organization": return [org.name, "its " + field];
    case "repository": return ["This repository", "its " + field];
    case "annotation": return [h("code", {}, f.path), "an annotation's " + field];
    case "run": return [to(at.run(f.objectNumber), "Run #" + f.objectNumber), "its " + field];
    case "log": return [to(at.run(f.objectNumber), "Run #" + f.objectNumber), "the log of " + f.path];
    case "issue": return [issue(), "its " + field];
    case "label": return [h("code", {}, f.path), "a label's " + field];
    case "comment": return f.objectNumber ? [issue(), "a comment in its chat"]
      : [h("span", {}, at.branchIcon({ name: f.path }), "\u00a0", to(at.branchPage(f.path), h("code", {}, f.path))), "a comment in the branch's chat"];
    case "review": return [to(at.commit(f.commitSHA), "Review of " + shortSHA(f.commitSHA)), "its " + field];
    case "delivery": return ["Delivery #" + f.objectNumber, "its " + field];
    case "environment": return [to(at.environment(f.objectID), h("code", {}, f.path)), "an environment's " + field];
    case "branch": return [to(at.archived(f.objectID), "An archived branch"), "its " + field];
    case "artifact": return [to(artifactHref(org, { id: f.objectID }, f.objectNumber), f.objectNumber ? "Artifact, version " + f.objectNumber : "Artifact"),
      "its " + field];
    default: return [f.object, field ? "its " + field : ""];
  }
}

// publicationGate is the part of a Make public dialog that says how the newest publication check of scope ({ org },
// or { org, repo }) went, and tells onChange whether it allows publishing, once it knows and whenever that changes:
// only a check that is clean and current does. It follows the check while the dialog is open, and starts one, or
// opens its report, from its notice.
export function publicationGate(scope, { onChange }) {
  const el = h("div");
  let allows = null;
  const tell = (now) => {
    if (now !== allows) onChange(allows = now);
  };
  followGate(scope, el, tell);
  return el;
}

// followGate draws the gate in el, telling tell whether it allows publishing, and draws it again each time the newest
// check, or which check is newest, changes, until the dialog that holds el closes; starting a check draws it at once.
async function followGate(scope, el, tell) {
  const checks = checksPath(scope);
  const closed = new AbortController();
  let woken = null;
  const wake = () => woken && woken.abort();
  const still = () => !closed.signal.aborted && el.isConnected;
  let delay = 1000;
  await new Promise((resolve) => setTimeout(resolve)); // once the dialog holds el
  el.closest("dialog")?.addEventListener("close", () => closed.abort(), { once: true });
  closed.signal.addEventListener("abort", wake, { once: true });
  while (still()) {
    let lists;
    try {
      const page = await readTagged(checks + "?limit=1");
      lists = [[checks + "?limit=1", page.tag]];
      let check = null;
      if (page.data.checks.length) {
        const item = checks + "/" + page.data.checks[0].id;
        const answer = await readTagged(item);
        lists.push([item, answer.tag]);
        check = answer.data.check;
      }
      el.replaceChildren(gateNotice(scope, check, () => api("POST", checks, {}).then(wake, (err) => el.replaceChildren(gateFailure("Couldn't start a check", err)))));
      tell(!!check && check.cleared);
      delay = 1000;
    } catch (err) {
      el.replaceChildren(gateFailure("Couldn't read the publication check", err));
      tell(false);
      if ([401, 403, 404].includes(err.status)) return;
      delay = await pause(delay);
      continue;
    }
    woken = new AbortController();
    const changed = await watchLists(lists, still, woken.signal);
    if (!changed && !woken.signal.aborted) return;
  }
}

// gateNotice is the gate's notice for scope's newest check c, none when there is none: whether it lets scope be made
// public, and if not, why, with what to do next: start a check, or open the report to decide its findings.
function gateNotice(scope, c, start) {
  const name = scopeName(scope);
  const button = (label) => secondaryButton(label, { onclick: start });
  const report = secondaryButton("Open report", { href: reportHref(scope), "data-nav": "", onclick: (e) => e.currentTarget.closest("dialog")?.close() });
  if (!c) return noticeWith({ tone: "info", lead: icon("shield-check"), title: "No publication check yet", text: "Cobranch first reads everything " + name + " would publish for what looks like a secret." }, button("Start check"));
  if (unfinished(c)) return noticeWith({ tone: "info", lead: icon("loader-circle"), title: "The publication check is running", text: "Started " + fromNow(c.startedAt || c.createdAt) + ". Make public waits for it to end clean." });
  if (c.state === "failed") return notice("danger", "The newest publication check failed", c.reason || "Check again.", button("Check again"));
  if (c.truncated) {
    return notice("danger", "Too many findings to be clean", "It recorded the first " + count(c.findingCount) + " findings. Take them out of what " + name + " would publish, then check again.", report);
  }
  if (c.openFindingCount) return notice("warning", many(c.openFindingCount, "finding") + " to decide", "Mark each fixed or dismiss it, then make " + name + " public.", report);
  if (c.stale) return notice("warning", name + " changed since its check", "The newest check was clean, but what it read changed since.", button("Check again"));
  if (!c.cleared) return notice("warning", "The newest check read only part of " + name, "It's from before checks read everything " + name + " would publish.", button("Check again"));
  return notice("success", "The newest publication check is clean", "Done " + fromNow(c.finishedAt) + " · " +
    (!c.findingCount ? "nothing found." : many(c.findingCount, "finding") + ", each fixed or dismissed."));
}

// gateFailure is the gate's notice when it can't tell: what it couldn't do, and why.
const gateFailure = (title, err) => notice("danger", title, err.message || String(err));
