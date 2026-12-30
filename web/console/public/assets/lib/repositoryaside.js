// The narrow column beside a repository's README (pages/repo/index.js): how the repository stands now, what it did in the
// last 30 days, who works on it, and what it takes (docs/cobranch/designs/repository-home.mdx).

import { api } from "./api.js";
import { h } from "./dom.js";
import { calendarDay } from "./format.js";
import { authorFace, principalFace } from "./principal.js";
import { readStore } from "./reads.js";
import { authorsCount, branchesStanding, commitBars, gitData, issuesStanding, mainStanding, outcomeFigures, quietPeriod } from "./sentences/repository.js";
import { secondaryButton } from "./ui/actions.js";
import { sideLine, sideLines, sideSection, standing, standings } from "./ui/containers.js";
import { lowBars, statistic, statistics } from "./ui/data.js";
import { avatarStack } from "./ui/people.js";

// statisticsReads holds the last 30 days' figures of each repository whose home was seen, by its API path: a home seen
// again within a minute shows them at once, and reads nothing.
const statisticsReads = readStore(60 * 1000);

// repositoryAside is the column of ctx's repository, which stands as shown says: its element, el, and say, which shows
// how it stands since. The figures show once they are read, at once where they were; isAgain reads them again.
export function repositoryAside(ctx, shown, isAgain) {
  const period = h("div", { class: "repository-aside-period" });
  let rows = nowRows(ctx, shown);
  const el = h("aside", { class: "repository-aside", "aria-label": "How " + ctx.repo.slug + " stands" }, sideSection({ title: "Now" }, rows), period);
  const showPeriod = () => {
    const { value, failed } = statisticsReads.entry(ctx.path) ?? {};
    if (value) period.replaceChildren(...periodSections(value));
    else if (failed) period.replaceChildren(unreadPeriod(() => read(true)));
  };
  const read = (again) => statisticsReads.read(ctx.path, () => readStatistics(ctx.path), again).then(showPeriod);
  showPeriod();
  read(isAgain);
  return {
    el,
    say(data) {
      const next = nowRows(ctx, data);
      rows.replaceWith(next);
      rows = next;
    },
  };
}

// nowRows say how main, the open branches and the open issues stand, each a link to more. A phone's heading says how
// main stands already, so its row is left out there. The API leaves out the issues of who may not read them.
function nowRows({ at, root }, { main, branches, issues }) {
  const { title, note, tone, glyph, environment } = mainStanding(main), delivery = environment?.state === "failed" && environment.delivery;
  const open = branchesStanding(branches), asked = issues && issuesStanding(issues);
  return standings(
    standing(glyph, title, note, { tone, class: environment ? "repository-aside-main" : null, href: !environment ? root + "/environments" : delivery ? at.delivery(environment.id, delivery.number) : at.environment(environment.id) }),
    standing("git-branch", open.title, open.note, { noteTone: open.tone, href: root + "/branches" }),
    asked ? standing("circle-dot", asked.title, asked.note, { href: root + "/issues" }) : null);
}

// readStatistics reads what the repository at path did in the last 30 days, today among them, in the viewer's time zone.
function readStatistics(path) {
  const now = new Date(), from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
  return api("GET", path + "/statistics?" + new URLSearchParams({ from: calendarDay(from), to: calendarDay(now), zone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
}

// periodSections are what the figures say: what the days came to, who worked in them, and what the Git data takes. A
// section with nothing to say is left out.
function periodSections(figures) {
  const outcomes = outcomeFigures(figures), commits = commitBars(figures), authors = authorsCount(figures), data = gitData(figures);
  return [
    sideSection({ title: "The last 30 days" }, outcomes.length ? statistics(...outcomes.map(([value, words]) => statistic(value, words))) : null,
      commits ? lowBars("Commits by day", commits.title, commits.days, { stack: commits.stack }) : null,
      outcomes.length || commits ? null : h("p", { class: "caption" }, quietPeriod)),
    authors ? sideSection({ title: "Who works on it" }, avatarStack("Who works on it", facesOf(figures), { size: 28 }), h("p", { class: "caption repository-aside-authors" }, authors)) : null,
    data ? sideSection({ title: "About" }, sideLines([sideLine("database", data)])) : null,
  ].filter(Boolean);
}

// The column holds a row of nine faces, of which agents take four at least where there are as many. A person whom no
// account holds is drawn as any commit draws its author.
const mostFaces = 9, leastAgentFaces = 4;
function facesOf({ people, agents }) {
  const agentFaces = agents.latest.slice(0, Math.max(leastAgentFaces, mostFaces - people.latest.length));
  return [...people.latest.slice(0, mostFaces - agentFaces.length).map((p) => authorFace({ name: p.displayName, principal: p }, { size: 28 })),
    ...agentFaces.map((p) => principalFace(p, { size: 28, agent: true }))];
}

// unreadPeriod takes the figures' place where they couldn't be read.
const unreadPeriod = (onRetry) => sideSection({ title: "The last 30 days" }, h("p", { class: "caption" }, "These figures couldn’t be read just now."),
  h("div", {}, secondaryButton("Try again", { size: "s", glyph: "refresh-cw", onclick: onRetry })));
