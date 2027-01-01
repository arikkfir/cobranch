// Settings · Mirrors of a repository (Figma "Settings", Mirrors): the remotes on other Git hosts that Cobranch keeps exact
// copies of it, each with how it stands and why. Whoever manages mirrors adds one, answers what one waits for, syncs one
// now, pauses, resumes and deletes it, and turns a GitHub one's Actions on or off; everyone who reads the repository reads its mirrors and what their syncs did.

import { api } from "../../../lib/api.js";
import { ask, openDialog } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { readTagged } from "../../../lib/live.js";
import { addMirror } from "../../../lib/newmirror.js";
import { render } from "../../../lib/router.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { lacksSecret, mirrorLine, mirrorStanding, planWords, remoteName, syncLines, syncStanding, syncTitle, waitsForCheck } from "../../../lib/sentences/mirrors.js";
import { primaryButton, secondaryButton, showBusy, showReady } from "../../../lib/ui/actions.js";
import { listOf, listRow, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { dialogNote, menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "Mirrors", order: 30, glyph: "git-fork" };

export default async ({ org, repo, path, root, can, orgCan, fail, follow }) => {
  const listPath = path + "/mirrors", { data: { mirrors }, tag } = await readTagged(listPath);
  follow(listPath, tag);
  const place = { org, repo, path, root, fail, manages: can("repo.mirrors.manage"), publishes: can("repo.manage"), secrets: await secretsLacked(org, mirrors, can, orgCan) };
  const { listing, search } = filteredList(mirrors.map((m) => mirrorRow(place, m)), "Filter mirrors", "No mirror matches.", "Look for another address.");
  return [settingsCard({ title: "Mirrors", about: "Exact, read-only copies of this repository on other Git hosts, kept in step with every push.",
    actions: [search, place.manages ? primaryButton("New mirror", { size: "l", glyph: "plus", onclick: (e) => whileBusy(e.currentTarget, addMirror(place)).catch(fail) }) : null],
    foot: "A mirror’s remote holds what this repository holds, and nothing else: Cobranch puts back what anyone else writes there." },
  ...(mirrors.length ? listing : [statusSentence("neutral", "git-fork", "No mirrors yet.", "Add a repository on another Git host, and Cobranch keeps it an exact copy of this one.")]))];
};

// whileBusy shows button busy until read, what its press reads, is answered or refused.
const whileBusy = (button, read) => {
  showBusy(button);
  return read.finally(() => showReady(button));
};

// secretsLacked are the secrets that some of mirrors may not read and the viewer may let them, by their ID: whoever manages
// the organization's grants and reads the secret themselves. Its name is null for a viewer who doesn't manage it.
async function secretsLacked(org, mirrors, can, orgCan) {
  const ids = orgCan("org.grants.manage") && can("secrets.read") ? [...new Set(mirrors.filter((m) => lacksSecret(m) && m.secretID).map((m) => m.secretID))] : [];
  const read = await Promise.all(ids.map((id) => api("GET", "/orgs/" + org.slug + "/secrets/" + id).catch(() => null)));
  return new Map(ids.map((id, i) => [id, { name: read[i]?.name ?? null }]));
}

const ifMatch = (m) => ({ "If-Match": '"' + m.version + '"' });
const patch = (mirrorPath, m, changes) => api("PATCH", mirrorPath, changes, { ...ifMatch(m), "Content-Type": "application/merge-patch+json" });

// mirrorRow is a mirror: its remote, how it stands and why, what the viewer may do about that, and the rest that they may do.
function mirrorRow(place, m) {
  const { org, path, root, fail, manages, publishes, secrets } = place, mirrorPath = path + "/mirrors/" + m.id, name = remoteName(m.url), secret = secrets.get(m.secretID);
  const act = (call) => call.then(render).catch(fail), change = (state) => act(patch(mirrorPath, m, { state }));
  const next = manages && m.state === "waiting" ? secondaryButton("Review the sync", { onclick: (e) => whileBusy(e.currentTarget, reviewSync(mirrorPath, m)).catch(fail) })
    : manages && m.state === "paused" ? secondaryButton("Resume", { onclick: () => change("active") })
      : publishes && waitsForCheck(m) ? secondaryButton("See the check", { href: root + "/settings/publication", "data-nav": "" })
        : lacksSecret(m) && secret ? secondaryButton("Let it read", { onclick: () => act(api("POST", "/orgs/" + org.slug + "/secrets/" + m.secretID + "/access", { principalID: m.principalID })) }) : null;
  const isGoing = m.state === "deleting";
  const whyNoSync = m.state === "paused" ? "It is paused: resume it first." : m.state === "waiting" ? "It waits for you: review the sync first." : waitsForCheck(m) ? "It waits for a clean check of the repository." : null;
  return listRow({ glyph: "git-fork", code: true, title: h("span", { title: m.url }, name), meta: mirrorLine(m, { manages, secretName: secret?.name, canGrant: !!secret, orgName: org.name }), wrapped: true, "data-filter": m.url.toLowerCase() },
    statusWord(...mirrorStanding(m, manages)), next, moreButton("More for " + name, () => [
      manages && !isGoing ? menuItem("Sync now", { glyph: "refresh-cw", why: whyNoSync, onclick: () => act(api("POST", mirrorPath + "/syncs", {})) }) : null,
      menuItem("See its history", { glyph: "history", onclick: () => showHistory(mirrorPath, name).catch(fail) }),
      manages && !isGoing && m.state !== "paused" ? menuItem("Pause it", { glyph: "circle-pause", onclick: () => change("paused") }) : null,
      manages && !isGoing && m.host === "github" ? (m.actionsEnabled ? menuItem("Turn off GitHub Actions", { glyph: "circle-slash", onclick: () => act(patch(mirrorPath, m, { actionsEnabled: false })) })
        : menuItem("Turn on GitHub Actions", { glyph: "play", onclick: () => turnOnActions(mirrorPath, m, name) })) : null,
      manages && !isGoing ? menuItem("Delete it", { glyph: "trash-2", danger: true, onclick: () => remove(mirrorPath, m, name) }) : null].filter(Boolean)));
}

// turnOnActions asks before it turns on the GitHub Actions of mirror m, whose workflows may use GitHub's secrets.
const turnOnActions = (mirrorPath, m, name) => ask("Turn on GitHub Actions for " + name + "?",
  "Its workflows then run on GitHub, with the secrets GitHub keeps for it. Whoever may push a branch to this repository can change a workflow, and so use those secrets.",
  "Turn on", () => patch(mirrorPath, m, { actionsEnabled: true }).then(render));

// remove asks before it deletes mirror m, whose remote keeps what it holds.
const remove = (mirrorPath, m, name) => ask("Delete the mirror of " + name + "?",
  m.host === "github" ? "Cobranch stops syncing it, and takes its rulesets off GitHub, so that its owner can write there again. It keeps what it holds." : "Cobranch stops syncing it. It keeps what it holds.",
  "Delete", () => api("DELETE", mirrorPath, undefined, ifMatch(m)).then(render));

// reviewSync shows what the sync of m, a mirror that waits, does to its remote, and syncs it by that plan alone: a remote that
// changed meanwhile leaves the mirror waiting, with its new plan.
async function reviewSync(mirrorPath, m) {
  const plan = await api("GET", mirrorPath + "/plan"), { shown, rest } = planWords(plan), name = remoteName(m.url);
  openDialog({ title: "Review the sync", action: "Sync and overwrite", danger: true,
    body: [h("p", {}, m.syncedAt ? "Someone else wrote to " + name + ". Syncing makes it an exact copy again, so it changes what is there:" : name + " holds what this repository doesn’t. Syncing makes it an exact copy, so it changes what is there:"),
      listOf(shown.map((c) => listRow({ title: c.ref, code: true, meta: c.words, wrapped: true }, statusWord(...c.standing))), { flush: true }), rest ? dialogNote(rest) : null],
    submit: () => api("POST", mirrorPath + "/syncs", { planID: plan.id }).then(render) });
}

// showHistory shows the syncs of the mirror of name that did or found something, newest first.
async function showHistory(mirrorPath, name) {
  const { syncs } = await api("GET", mirrorPath + "/syncs");
  openDialog({ title: "History of " + name, body: syncs.length
    ? [listOf(syncs.map((s) => listRow({ title: syncTitle(s), meta: syncLines(s).flatMap((line, i) => (i ? [h("br"), line] : [line])), wrapped: true }, statusWord(...syncStanding(s)))), { flush: true }),
      dialogNote("Only the syncs that did or found something.")]
    : statusSentence("neutral", "history", "Nothing yet.", "No sync of it did or found anything.") });
}
