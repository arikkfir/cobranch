// The heading of a repository's pages: its name, who may read it, its mirrors, Clone and Settings, over the Tiles of its
// tabs, which say how each part of it stands (docs/cobranch/designs/repository-home.mdx).

import { cloneWays } from "./clone.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { pageHeading } from "./layout.js";
import { readTagged } from "./live.js";
import { visibilityPill, visiting } from "./organization.js";
import { readStore } from "./reads.js";
import { mainStanding } from "./sentences/repository.js";
import { sectionTiles } from "./tabs.js";
import { iconButton, secondaryButton } from "./ui/actions.js";
import { popoverButton } from "./ui/overlay.js";
import { pill } from "./ui/status.js";

// standingReader reads how the repository at path stands (getRepositoryStanding), once for the heading and the page
// that ask: until forget, before a page draws again, or learn, once the page that follows it is told how it stands now.
export function standingReader(path) {
  const standingPath = path + "/standing";
  let reading = null;
  return {
    path: standingPath,
    read: () => (reading ||= readTagged(standingPath)),
    forget: () => { reading = null; },
    learn: (data) => { reading = Promise.resolve({ data }); },
  };
}

// repositoryHeading is the heading of a page of ctx's repository, whose tabs are pages, each [part, module], the one at
// current shown: its element, el; whether everything it reads was read before (settled), and the reads it started; say,
// which shows how the repository stands as a page that follows it learnt it; and readAgain, which reads all of it again.
export function repositoryHeading(ctx, pages, current) {
  const { org, repo, root, can, standing } = ctx;
  const addressOf = (part) => root + (part ? "/" + part : ""), isTile = ([, m]) => !m.nav.glyph;
  const tiles = sectionTiles(repo.name, pages.filter(isTile).map(([part, m]) => ({ words: m.nav.label, href: addressOf(part), "data-nav": "", chosen: part === current,
    told: async () => m.told(await (m.count ? m.count(ctx) : standing.read().then(({ data }) => data)), ctx) })));
  const icons = pages.filter((page) => !isTile(page)).map(([part, m]) => iconButton(m.nav.glyph, m.nav.label, { size: 36, href: addressOf(part), "data-nav": "", "aria-current": part === current ? "page" : null }));
  const clone = popoverButton(secondaryButton("Clone", { size: "m", menu: true }), () => cloneWays(org, repo, can("repo.push")), { name: "Clone " + repo.slug, class: "clone-ways", align: "end" });
  const mirrors = mirrorsPill(ctx);
  const el = pageHeading({ class: "repository-heading", title: repo.name, code: true, large: true, mark: [visibilityPill(repo.visibility), mirrors.el], description: repo.description, standing: [], actions: [clone, icons], facets: tiles.el });
  const line = el.querySelector(".page-header-standing");
  const showLine = ({ main }) => {
    const { title, note, tone, environment } = mainStanding(main);
    line.replaceChildren(...(environment ? [h("strong", { class: "tone-" + tone }, title), ". " + note + "."] : []));
  };
  const readLine = () => standing.read().then(({ data }) => showLine(data), () => {}); // the Tiles go without what it says too
  return {
    el, mirrors, settled: tiles.settled, reads: [...tiles.reads, readLine()],
    say(data) {
      standing.learn(data);
      showLine(data);
      for (const [part, m] of pages.filter(isTile)) if (!m.count) tiles.say(addressOf(part), m.told(data, ctx));
    },
    readAgain() {
      tiles.readAgain();
      readLine();
    },
  };
}

// mirrorCounts holds how many mirrors each repository had when its heading last counted them, by their list's API path.
const mirrorCounts = readStore(0);

// mirrorsPill says how many mirrors ctx's repository has, once it has any, and links to them: at once as it counted them
// last, then as each draw counts them again (count), following their list with the page's. The list changes at each check
// of a mirror, every few minutes, so a change of it changes the count in place and draws nothing again. A count that fails
// to arrive leaves the heading as it was. A visitor reads no mirror.
function mirrorsPill({ org, path, root }) {
  const el = pill("", { href: root + "/settings/mirrors", "data-nav": "", hidden: true, title: "Exact copies of this repository on other Git hosts" });
  const list = path + "/mirrors", counted = !visiting(org);
  const show = (n) => {
    el.textContent = plural(n, "mirror");
    el.hidden = !n;
  };
  if (mirrorCounts.entry(list)?.value !== undefined) show(mirrorCounts.entry(list).value);
  const read = (follow) => readTagged(list).then(({ data, tag }) => {
    follow(list, tag, ({ mirrors }) => {
      mirrorCounts.keep(list, mirrors.length);
      show(mirrors.length);
      return true;
    }, list + "#count"); // a key of its own: the Mirrors page draws again as the list changes
    return data.mirrors.length;
  });
  return { el, settled: !counted || mirrorCounts.settled(list), count: (follow) => (counted ? mirrorCounts.read(list, () => read(follow), true, show) : null) };
}
