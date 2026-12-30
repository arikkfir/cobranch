// The narrow column beside a repository's README (pages/repo/index.js): how the repository stands now, what it did in the
// last 30 days, who works on it, what it is written in, and what it takes (docs/cobranch/designs/repository-home.mdx).

import { api } from "./api.js";
import { h } from "./dom.js";
import { calendarDay } from "./format.js";
import { authorFace, principalFace } from "./principal.js";
import { readStore } from "./reads.js";
import { authorsCount, branchesStanding, commitBars, gitData, historyLength, issuesStanding, languageShares, licenseLines, mainStanding, outcomeFigures, quietPeriod, tagStanding } from "./sentences/repository.js";
import { link, secondaryButton } from "./ui/actions.js";
import { sideLine, sideLines, sideSection, standing, standings } from "./ui/containers.js";
import { lowBars, lowMeter, statistic, statistics } from "./ui/data.js";
import { avatarStack } from "./ui/people.js";

// statisticsReads holds the last 30 days' figures of each repository whose home was seen, by its API path: a home seen
// again within a minute shows them at once, and reads nothing.
const statisticsReads = readStore(60 * 1000);

// repositoryAside is the column of ctx's repository, which stands as shown says: its element, el, and say, which shows
// how it stands since. The figures show once they are read, at once where they were; isAgain reads them again.
export function repositoryAside(ctx, shown, isAgain) {
  const period = h("div", { class: "repository-aside-period" });
  let current = shown, rows = nowRows(ctx, current);
  const el = h("aside", { class: "repository-aside", "aria-label": "How " + ctx.repo.slug + " stands" }, sideSection("Now", null, rows), period);
  const showNow = () => {
    const next = nowRows(ctx, current);
    rows.replaceWith(next);
    rows = next;
  };
  const showPeriod = () => {
    const { value, failed } = statisticsReads.entry(ctx.path) ?? {};
    if (value && tagStanding(value)) showNow();
    if (value) period.replaceChildren(...periodSections(ctx, value));
    else if (failed) period.replaceChildren(unreadPeriod(() => read(true)));
  };
  const read = (again) => statisticsReads.read(ctx.path, () => readStatistics(ctx.path), again).then(showPeriod);
  showPeriod();
  read(isAgain);
  return {
    el,
    say(data) {
      current = data;
      showNow();
    },
  };
}

// nowRows say how main, the open branches and the open issues stand, and which tag is the latest, each a link to more. A
// phone's heading says how main stands already, so its row is left out there. The API leaves out the issues of who may
// not read them. The tag comes with the statistics, so it shows once those were read.
function nowRows({ at, root, path }, { main, branches, issues }) {
  const { title, note, tone, glyph, environment } = mainStanding(main), delivery = environment?.state === "failed" && environment.delivery;
  const open = branchesStanding(branches), asked = issues && issuesStanding(issues), tag = tagStanding(statisticsReads.entry(path)?.value ?? {});
  return standings(
    standing(glyph, title, note, { tone, class: environment ? "repository-aside-main" : null, href: !environment ? root + "/environments" : delivery ? at.delivery(environment.id, delivery.number) : at.environment(environment.id) }),
    standing("git-branch", open.title, open.note, { noteTone: open.tone, href: root + "/branches" }),
    asked ? standing("circle-dot", asked.title, asked.note, { href: root + "/issues" }) : null,
    tag ? standing("tag", tag.title, tag.note, { href: at.tree(tag.title) }) : null);
}

// readStatistics reads what the repository at path did in the last 30 days, today among them, in the viewer's time zone.
function readStatistics(path) {
  const now = new Date(), from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
  return api("GET", path + "/statistics?" + new URLSearchParams({ from: calendarDay(from), to: calendarDay(now), zone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
}

// periodSections are what the figures say: what the days came to, who worked in them, what the code is written in, and
// how long its history is, what its Git data takes and its license. A section with nothing to say is left out.
function periodSections({ at }, figures) {
  const outcomes = outcomeFigures(figures), commits = commitBars(figures), authors = authorsCount(figures), languages = languageShares(figures);
  const history = historyLength(figures), data = gitData(figures);
  const about = [history && sideLine("git-commit-horizontal", link(history, at.history("main"), { "data-nav": "" })), data && sideLine("database", data),
    ...licenseLines(figures).map(({ words, path }) => sideLine("file-text", path ? link(words, at.blob("main", path), { "data-nav": "" }) : words))].filter(Boolean);
  return [
    sideSection("The last 30 days", null, outcomes.length ? statistics(...outcomes.map(([value, words]) => statistic(value, words))) : null,
      commits ? lowBars("Commits by day", commits.title, commits.days, { stack: commits.stack }) : null,
      outcomes.length || commits ? null : h("p", { class: "caption" }, quietPeriod)),
    authors ? sideSection("Who works on it", null, avatarStack("Who works on it", facesOf(figures), { size: 28 }), h("p", { class: "caption repository-aside-authors" }, authors)) : null,
    languages.length ? sideSection("Written in", null, h("div", { class: "repository-aside-languages" }, languages.map(({ name, share, words }) => lowMeter(name, share, words)))) : null,
    about.length ? sideSection("About", null, sideLines(about)) : null,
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
const unreadPeriod = (onRetry) => sideSection("The last 30 days", null, h("p", { class: "caption" }, "These figures couldn’t be read just now."),
  h("div", {}, secondaryButton("Try again", { size: "s", glyph: "refresh-cw", onclick: onRetry })));
