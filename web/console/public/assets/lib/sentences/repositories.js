// What the lists of repositories say, an organization's (pages/org/repos.js) and the home's (pages/home.js): how each one's
// main stands and how much of it moves, from its standing as the API answers it, and what all of them come to.

import { plural, since, when } from "../format.js";
import { countOf, inFigures, inWords, opening } from "./words.js";

const deliveryLooks = { failed: ["danger", "circle-x", "Delivery failed"], unhealthy: ["danger", "circle-x", "Unhealthy"], delivering: ["info", "loader-circle", "Delivering"], live: ["success", "circle-check", "Live"] };
const checkLooks = { failing: ["danger", "circle-x", "Checks fail"], running: ["info", "loader-circle", "Checks run"], passing: ["success", "circle-check", "Checks pass"] };

// mainStanding is how a repository's main stands, a tone, an icon and words: by what matters most of its deliveries and of
// checks, the state of the checks on its head, where the list has it: what fails, what runs, then what is well.
export function mainStanding({ main: { state, commit, liveSince, environments } }, checks) {
  const look = [["failed", "unhealthy"].includes(state) && deliveryLooks[state], checks === "failing" && checkLooks.failing, state === "delivering" && deliveryLooks.delivering, checks === "running" && checkLooks.running,
    state === "live" && deliveryLooks.live, checks === "passing" && checkLooks.passing].find(Boolean);
  const [tone, glyph, words] = look || ["neutral", "circle-dashed", !commit ? "No commits yet" : environments.length ? "Not delivered yet" : "Not delivered"];
  return { tone, glyph, words: look === deliveryLooks.live && liveSince ? words + " " + since(liveSince) : words };
}

const dayMillis = 24 * 3600 * 1000;
// quietWords say how long nothing moves in a repository that was last pushed to at pushedAt, or never.
function quietWords(pushedAt) {
  if (!pushedAt) return "Nothing pushed yet";
  const days = Math.floor((Date.now() - Date.parse(pushedAt)) / dayMillis);
  if (days < 7) return "Pushed " + since(pushedAt);
  return "Quiet " + (days < 60 ? "for " + plural(Math.floor(days / 7), "week") : "since " + when(pushedAt));
}

// movement is how much of a repository moves, and how much waits for the viewer, apart, for whoever may act on it: a branch
// moves for a week after a push, and one that is quiet may still wait.
export function movement({ branches: { movingCount, needsViewerCount: needCount } }, pushedAt) {
  const moving = movingCount ? movingCount.toLocaleString() + " moving" : quietWords(pushedAt);
  return needCount ? { moving: moving + ",", waits: needCount.toLocaleString() + (needCount === 1 ? " waits for you" : " wait for you") } : { moving };
}

// branchCounts are how many of a repository's branches are open, how many of those are ready to merge, where the list has
// it, and when it was last pushed to, for whoever points at how much of it moves.
export const branchCounts = ({ branches: { openCount } }, readyCount, pushedAt) => [(openCount ? inFigures(openCount, "open branch", "open branches") : "No open branch") + (readyCount ? ", " + readyCount.toLocaleString() + " ready" : ""),
  pushedAt ? "pushed " + since(pushedAt) : "nothing pushed yet"].join("; ");

// moreBranches says of count more branches at a stage of a rail that they are there: at least so many where the API left some out.
export const moreBranches = (count, stageName, isCut) => (isCut ? "At least " : "") + count.toLocaleString() + " more at " + stageName;

// repositoriesStanding is what an organization's list says first of its count repositories: how many of them move, and how
// many wait for the viewer, in the end where some do.
export function repositoriesStanding(count, movingCount, needCount) {
  const now = opening(count, "repository", "repositories") + ".", moving = movingWords(count, movingCount), isOne = count === 1;
  if (!needCount) return { now, rest: moving + "." };
  return { now: now + " " + moving + ", and", rest: isOne ? "it waits for you." : inWords(needCount) + (needCount === 1 ? " waits for you." : " wait for you."), waits: true };
}

const movingWords = (count, movingCount) => (count === 1 ? (movingCount ? "It is moving" : "It is quiet") : movingCount ? opening(movingCount, "is", "are") + " moving" : "None is moving");

// publicStanding is what it says first to a visitor of the organization orgName, of its count public repositories.
export const publicStanding = (orgName, count, movingCount) => (count ? { now: orgName + " has " + countOf(count, "public repository", "public repositories") + ".", rest: movingWords(count, movingCount) + "." }
  : { now: orgName + " has no public repository yet.", rest: "Its members see the rest once they sign in." });

// noRepositories is what it says of none, a lead and the rest.
export const noRepositories = ["No repositories yet.", "A repository holds code, its branches, jobs and deliveries."];

// noneMatches says why the list shows no repository, by the share of it that shows, moving, needs or quiet, or all of it, and
// by words, those searched.
export function noneMatches(share, words) {
  const of = { moving: "None that moves", needs: "None that waits for you", quiet: "None that is quiet" }[share] ?? "None";
  if (words) return of + " has \u201c" + words + "\u201d in its name or in what it says of itself.";
  return { moving: "Nobody pushed to a branch in the last 7 days.", needs: "No branch waits for you.", quiet: "A branch moves in each of them." }[share];
}

// whatDotsAre is the note under the list, around the name of main: what stands before it, and after.
export const whatDotsAre = ["Every dot is a branch on its way to ", ". A round one is with a person, a square one with an agent. Hover one to see which."];

// welcome is what the home says first: to whoever is signed out, what Cobranch is; to whoever is in no organization, what
// they can do; and to a member, how many branches of their repositories wait for them, of all of them where isWhole says that
// the page has them all. isOpen is whether something may be public here.
export function welcome(me, { isMember, isOpen, needCount, isWhole }) {
  if (!me) return { now: "Cobranch hosts code, runs its jobs and delivers what merges.", rest: "People and agents work on the same branches." + (isOpen ? " This is what they build in the open." : "") };
  const firstName = me.displayName.trim().split(/\s+/)[0];
  if (!isMember) return { now: "Welcome, " + firstName + ". You are in no organization yet.", rest: "Start one or ask to join one." + (isOpen ? " Until then you read what is public, like anyone." : "") };
  const now = "Welcome back, " + firstName + ".";
  if (!needCount) return { now, rest: isWhole ? "Nothing waits for you." : "Nothing waits for you in what was pushed to last." };
  return { now, rest: (isWhole ? opening(needCount, "branch waits", "branches wait") : "At least " + countOf(needCount, "branch waits", "branches wait")) + " for you.", waits: true };
}

// visitorNote is what a visitor may do in a public repository, which is to read, signed in or not. It tells whoever is signed
// in that they visit the organization visitedName, where the page is one's.
export const visitorNote = (me, visitedName) => (me && visitedName ? "You are visiting " + visitedName + ". " : "") + "You can read the code, the branches, their reviews and their runs. "
  + (me ? "To push, review, comment or ask, join " + (visitedName ? "it." : "their organization.") : "Members sign in to push, review, comment or ask.");
