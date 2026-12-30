// What the settings of an organization, of a repository and of the viewer share: the switch between the three, and what each
// opens with, a sentence on how their parts stand over a tile for each part (lib/sentences/settings.js).

import { api } from "./api.js";
import { h } from "./dom.js";
import { replaceKeeping } from "./keepstate.js";
import { readStore } from "./reads.js";
import { base, me } from "./state.js";
import { segmentedLinks, settingsTiles } from "./ui/actions.js";
import { hero } from "./ui/containers.js";

// repositoryKey is where this browser keeps the slug of the organization's repository that the viewer opened last.
const repositoryKey = (org) => "cobranch.repository." + org.id;

// rememberRepository keeps the repository of org at slug as the one the viewer opened last, and forgetRepository forgets the
// one at slug, which is gone.
export function rememberRepository(org, slug) {
  try { localStorage.setItem(repositoryKey(org), slug); } catch { /* a convenience: the switch leaves the repository out */ }
}
export function forgetRepository(org, slug) {
  if (lastRepository(org) !== slug) return;
  try { localStorage.removeItem(repositoryKey(org)); } catch { /* it leads to a page that says the repository is gone */ }
}
function lastRepository(org) {
  try { return localStorage.getItem(repositoryKey(org)); } catch { return null; }
}

// scopeSwitch leads between the settings of org, those of its repository at repositorySlug, or else of the one that the
// viewer opened last, if any, and the viewer's own. scope is whose show: organization, repository or you. There is none for
// a viewer in no organization, who has only their own, nor for a visitor, who has none.
export function scopeSwitch({ org, repositorySlug, scope }) {
  if (!org || !me) return null;
  const slug = repositorySlug ?? lastRepository(org), root = base + org.slug;
  return h("div", { class: "settings-scopes" }, segmentedLinks("Whose settings", [{ scope: "organization", words: "Organization", note: org.name, glyph: "building-2", href: root + "/settings" },
    ...(slug ? [{ scope: "repository", words: "Repository", note: slug, glyph: "folder-git-2", href: root + "/" + slug + "/settings" }] : []),
    { scope: "you", words: "You", note: me.displayName, glyph: "user", href: base + "settings" }].map(({ scope: own, ...place }) => ({ ...place, isShown: own === scope }))));
}

// summaries holds how the parts of settings stood when they were read last, by the path of that read.
const summaries = readStore(0);

// settingsStanding is what settings open with, el: the sentence and the tiles that say(summary, failed) words, given what
// load answered last, which reads the API at path unless it is given, or null before it did, and whether that failed, with a
// tile for each of parts, { part, words, glyph, href, current }. It shows at once what was read last (settled, whether
// anything was), read reads it again, and show has say word it again, once something else that say words changed. A tile is the same one across two draws by its address, so the one with the focus
// keeps it (lib/keepstate.js).
export function settingsStanding(path, parts, say, load = () => api("GET", path)) {
  const el = h("div", { class: "settings-standing" });
  const show = () => {
    const { value = null, failed = false } = summaries.entry(path) ?? {};
    const { now, rest, waits, lines } = say(value, failed);
    replaceKeeping(el, [h("div", { class: "settings-sentence" }, hero(now, rest, { waits })),
      h("div", { class: "settings-index" }, settingsTiles("Settings", parts.map(({ part, ...tile }) => ({ "data-key": tile.href, ...tile, ...lines[part] }))))]);
  };
  show();
  return { el, show, settled: summaries.settled(path), read: () => summaries.read(path, load, true).then(show) };
}
