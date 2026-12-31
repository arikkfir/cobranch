import { chipsOf } from "../../lib/agentchips.js";
import { heldIssues, recentTasks } from "../../lib/agentfeed.js";
import { readAgents } from "../../lib/agents.js";
import { directing, standingOf, startOfDay } from "../../lib/agentstanding.js";
import { h } from "../../lib/dom.js";
import { ago, capitalized, whenExactly } from "../../lib/format.js";
import { branchHref } from "../../lib/issues.js";
import { replaceKeeping } from "../../lib/keepstate.js";
import { drawAgain, followLists, readPages, readTagged } from "../../lib/live.js";
import { authorFace, principalFace, principalParts } from "../../lib/principal.js";
import { reviewsWhat } from "../../lib/reviewerdata.js";
import { redirect } from "../../lib/router.js";
import { answeredToday, firstStops, greeting, landedWords, mainStanding, mentionWords, movingWords, todayNow, welcome } from "../../lib/sentences/today.js";
import { showMoreButton } from "../../lib/showmore.js";
import { base, me } from "../../lib/state.js";
import { branchStops } from "../../lib/stops.js";
import { link, primaryButton, secondaryButton } from "../../lib/ui/actions.js";
import { card, cardBody, emptyState, eventRow, eventsOf, eventSubject, failure, hero, hint, listOf, listRow, listTitle, rowAside, rowStanding, waitingCards, waysForward } from "../../lib/ui/containers.js";
import { lineOfStops } from "../../lib/ui/data.js";
import { unclaimedAvatar } from "../../lib/ui/people.js";
import { statusDisc, statusWord } from "../../lib/ui/status.js";
import { cardsOf, waitingBranch, waitingIssue, waitingRow } from "../../lib/waitingcards.js";

export const nav = { label: "Today", order: 0, icon: "house" };
// allowed keeps Today to members: a visitor's home is the repositories (lib/organization.js).
export const allowed = (can) => can("org.read");
export const crumbs = [{ label: "Today", trailHidden: true }];
export const view = "organization";

// cardCount is how many of the things that wait for the viewer have a card, the rest a row; heldCount how many of the lists that
// it follows the page asks about at a time, since a page may hold three requests open.
const cardCount = 5, heldCount = 3;

// Today, an organization's home: a sentence that says what needs the viewer and what goes on without them, how its agents
// stand, then what waits for the viewer, each with what settles it, the messages that mention them until they open each, the branches that move and those that landed since the
// day began. It follows them all while it shows. An organization without a repository shows what to bring instead. shown is
// what every draw of the page shares: pageCount, how many pages of the branches the viewer asked for. The month's figures
// were here once, and an address that names a period of theirs leads to them.
export default async function show({ org, main, can }, shown = { pageCount: 1 }) {
  if (new URLSearchParams(location.search).has("period")) return redirect("/" + org.slug + "/activity/month");
  const { today, follow, standings, readsPushes } = await readToday(org, can, shown);
  const again = () => show({ org, main, can }, shown);
  const isFirstDay = !today.mains.length && !today.branches.length && !today.landed.count && !today.waiting.length && !today.mentions?.count;
  const drawn = h("div", { class: "today" }, isFirstDay ? firstDay(org, can) : partsOf(org, today, { standings, readsPushes, shown, again }));
  replaceKeeping(main, [drawn]);
  const still = () => drawn.isConnected;
  followLists(follow, still, () => drawAgain(again, still), { heldCount });
}

// readToday reads what Today shows: today, what the organization's work comes to, with its branches of every page read and
// the issues that wait for the viewer, where each agent stands, whether one reads pushes by itself, and what follows them.
// Reviewers that can't be read cost an agent's chip a word, never the page. It reads once more where the viewer asked for
// more pages meanwhile, so that a draw which a change began before doesn't take away what Show more brought.
async function readToday(org, can, shown) {
  const { pageCount } = shown, path = "/orgs/" + org.slug, zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [{ pages, hasMore, follow }, { agents, follow: agentsFollow }, recent, held, reviewers] = await Promise.all([readPages(path + "/today?" + new URLSearchParams({ zone }), pageCount),
    readAgents(org, true), recentTasks(org), heldIssues(org), readTagged(path + "/reviewers").catch(() => null)]);
  if (pageCount < shown.pageCount) return readToday(org, can, shown);
  const dayStart = startOfDay(), directs = directing(org, can), [first] = pages;
  return { today: { ...first, branches: pages.flatMap((page) => page.moving.branches), waiting: first.issues?.issues ?? [], hasMore }, follow: [...follow, agentsFollow, recent.follow, ...(reviewers ? [[path + "/reviewers", reviewers.tag]] : [])],
    standings: agents.map((agent) => standingOf(agent, { tasks: recent.tasks, issues: held }, dayStart, directs)), readsPushes: (agentID) => Boolean(reviewsWhat(reviewers?.data.reviewers ?? [], agentID)) };
}

// partsOf are the parts of Today once there is anything to follow.
function partsOf(org, today, { standings, readsPushes, shown, again }) {
  const needing = today.branches.filter(({ need }) => need), moving = today.branches.filter(({ need }) => !need);
  const { el: failed, fail } = failure();
  const things = [...needing.map((moved) => waitingBranch(org, moved)), ...today.waiting.map((waiting) => waitingIssue(org, waiting))];
  const needCount = today.moving.needsViewerCount + (today.issues?.count ?? 0), movingCount = today.moving.count - today.moving.needsViewerCount;
  const standing = mainStanding(today.mains), answered = needCount ? "" : answeredToday(today.answered);
  const [now, rest] = todayNow({ needCount, workingCount: standings.filter(({ state }) => state === "working").length, movingCount }, standing && mainWords(org, standing));
  return [h("div", { class: "today-top" }, hero(now, rest, { greeting: greeting(me.displayName), waits: needCount > 0 }), h("div", { class: "today-agents" }, chipsOf(org, standings, readsPushes))), failed,
    things.length ? h("section", { class: "today-part today-needs" }, listTitle("Needs you", needCount), waitingCards("What needs you", cardsOf(things.slice(0, cardCount), again, fail)), rowsOf(things.slice(cardCount).map(waitingRow))) : null,
    today.mentions?.count ? h("section", { class: "today-part" }, listTitle("Mentioned you", today.mentions.count), eventsOf(today.mentions.mentions.map(mentionRow), { onPage: true })) : null,
    moving.length ? h("section", { class: "today-part" }, listTitle("In flight", movingCount), rowsOf(moving.map((moved) => movingRow(org, moved)))) : null,
    today.hasMore ? h("div", {}, showMoreButton(shown, again, fail)) : null,
    today.landed.count ? h("section", { class: "today-part" }, listTitle("Landed today", today.landed.count), rowsOf(today.landed.branches.map((landed) => landedRow(org, landed)))) : null,
    answered ? hint("sparkles", answered) : null, standing ? h("p", { class: "today-main" }, mainWord(org, standing)) : null];
}

// rowsOf is a list of what moves, each a row, whose words line up with the title over them.
const rowsOf = (rows) => (rows.length ? h("div", { class: "today-rows" }, listOf(rows, { onPage: true, moving: true })) : null);

// mentionRow is a message that mentions the viewer: who wrote it, on what, which leads to the message, their words, and when.
function mentionRow(mention) {
  const { on, about, isCode, says } = mentionWords(mention), { author, mentionedAt: at } = mention, { pathname, search, hash } = new URL(mention.url, location.href);
  return eventRow({ face: author ? principalFace(author, { size: 32 }) : unclaimedAvatar("", { size: 32 }), name: author ? principalParts(author).name : "Someone since gone", more: says, when: { at, words: ago(at), exactly: whenExactly(at) }, "data-key": mention.messageID },
    " mentioned you on ", eventSubject(on, { code: isCode, href: pathname + search + hash, "data-nav": "" }), " ", about);
}

// mainLooks are the tone and the icon of how main stands, and unwell the states of one that somebody should look at.
const mainLooks = { failed: ["danger", "circle-x"], unhealthy: ["danger", "triangle-alert"], delivering: ["info", "loader-circle"], live: ["success", "circle-check"] };
const unwell = ["failed", "unhealthy"];

// mainWords say how main stands, in the sentence that Today opens with, and mainWord does under it all on a phone, which has no
// room for them there. While it is unwell they lead to its environments, or, where it is in several repositories, to those.
const mainWords = (org, { state, words, repositories }, attrs = { inSentence: true }) => (unwell.includes(state)
  ? link(words, base + org.slug + "/" + (repositories.length === 1 ? repositories[0] + "/environments" : "repos"), { ...attrs, "data-nav": "" }) : words);
const mainWord = (org, standing) => statusWord(...mainLooks[standing.state], mainWords(org, { ...standing, words: capitalized(standing.words) }, {}));

// movingRow is a branch that moves: how it stands and what it waits for, its stops, who is behind it and when it last moved.
const movingRow = (org, { repository, branch }) => branchRow(org, { ...branch, repository }, movingWords(branch), branch.commit && authorFace(branch.commit.author, { size: 24 }));
// landedRow is a branch that merged since the day began, and where its merge runs.
const landedRow = (org, landed) => branchRow(org, landed, landedWords(landed.stops), landed.author && principalFace(landed.author, { size: 24 }));

const branchRow = (org, { repository, name, number, stops, updatedAt }, { word, tone, glyph, says }, face) => listRow({ lead: statusDisc(tone, glyph), title: name, number: "#" + number, code: true, href: branchHref(org, repository, name),
  mark: rowAside(repository, { code: true }), meta: rowStanding(tone, word, says), dots: branchStops("#" + number, stops), "data-key": repository + "#" + number }, face, rowAside(ago(updatedAt), { width: "time" }));

// firstDay is Today before the organization has a repository that the viewer reads: the line that everything in it will follow,
// over the ways forward that their permissions open.
function firstDay(org, can) {
  const to = (path) => ({ size: "l", href: base + org.slug + path, "data-nav": "" }), brings = can("repos.create"), ways = [
    brings ? emptyState("folder-git-2", "Bring code", "Start empty, or push a repository with its history. An agent can write the first branch.", primaryButton("New repository", { glyph: "plus", ...to("/new") }), { tone: "info" }) : null,
    can("org.members.manage") ? emptyState("users", "Bring people", "They sign in with the address you invite. Each gets a role, which you can change later.", secondaryButton("Invite someone", to("/settings/members"))) : null,
    can("agents.create") ? emptyState("bot", "Bring agents", "An agent is a member that works: it reads issues, pushes branches and reviews. Connect a model first.", secondaryButton("New agent", to("/agents")), { tone: "ai" }) : null].filter(Boolean);
  const stops = [["Push", "push", "git-branch"], ["Checks", "checks", "list-checks"], ["Preview", "preview", "eye"], ["Review", "review", "user"], ["Queue", "queue", "list-ordered"], ["Live", "live", "rocket"]];
  return [hero(...welcome(org.name, me.displayName, brings)), card({}, cardBody(lineOfStops("What a branch goes through", stops.map(([word, name, glyph], i) => ({ word, note: firstStops[name], glyph, state: i ? "next" : "now" }))))),
    ways.length ? waysForward(...ways) : null];
}
