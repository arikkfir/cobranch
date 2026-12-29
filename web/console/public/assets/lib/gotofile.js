// Go to file: a field that finds a file of a ref by its path, or by a few of its letters, over a directory's rows and
// over a file (lib/code.js, lib/file.js).

import { api } from "./api.js";
import { place } from "./menu.js";
import { showPopover } from "./popovers.js";
import { go } from "./router.js";
import { base } from "./state.js";
import { searchField } from "./ui/forms.js";
import { fileItem, filesMenu, menuDivider, menuNote } from "./ui/overlay.js";

// goToFile is the field: as its viewer types, a popover under it lists the ten files of the ref whose paths best hold the
// letters typed, in order, those under dir, the directory the page shows, first among equals; the letters that matched
// are marked. The arrow keys move through them, Enter opens the one picked and Escape closes the list. T goes to the
// field from anywhere on the page. The ref's paths are read once, when the field is first used, and a page that draws
// itself again leaves the field, and what is typed in it, as it is.
export function goToFile(path, at, ref, dir) {
  const field = searchField("Go to file", () => update(), { type: "text", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", autocomplete: "off", spellcheck: "false", shortcut: "T", class: "goto" });
  field.setAttribute("data-keep", [path, ref, dir].join("\n"));
  const box = field.querySelector("input");
  let paths = null, list = null, results = [], at0 = 0;
  const readPaths = () => (paths ||= api("GET", path + "/paths?" + new URLSearchParams({ ref })).catch((err) => { paths = null; throw err; }));
  const close = () => {
    if (!list) return;
    list.remove();
    list = null;
    box.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("scroll", stand, true);
  };
  const outside = (e) => { if (!field.contains(e.target) && !(list && list.contains(e.target))) close(); };
  const stand = () => place(list, field, "end");
  const footer = (words) => [menuDivider(), menuNote(words)];
  const show = (...rows) => {
    if (!list) {
      list = filesMenu([], { id: "goto-files" });
      showPopover(list, field);
      box.setAttribute("aria-controls", "goto-files");
      box.setAttribute("aria-expanded", "true");
      document.addEventListener("pointerdown", outside, true);
      window.addEventListener("scroll", stand, true);
    }
    list.replaceChildren(...rows.flat());
    stand();
  };
  const pick = (i) => {
    at0 = i;
    list.querySelectorAll("[role=option]").forEach((row, n) => row.setAttribute("aria-selected", String(n === i)));
  };
  const update = async () => {
    const typed = box.value.trim();
    if (!typed) return close();
    let all;
    try {
      all = await readPaths();
    } catch (err) {
      return show(menuNote("These files can’t be read: " + err.message), footer("esc close"));
    }
    if (box.value.trim() !== typed) return;
    results = bestPaths(all.paths, typed, 10, dir);
    if (!results.length) return show(menuNote("No file matches “" + typed + "”."), footer("Type a path, or a few of its letters · esc close"));
    const total = all.paths.length.toLocaleString("en-US") + (all.truncated ? "+" : "");
    show(results.map((m) => fileItem(m.path, m.at, { href: at.blob(ref, m.path), "data-nav": "", onclick: close })), footer(results.length + " of " + total + " files · ↑↓ move · ↵ open · esc close"));
    pick(0);
  };
  box.addEventListener("focus", () => { readPaths().catch(() => {}); if (box.value.trim()) update(); });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (list) { e.preventDefault(); close(); } else box.blur();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && list && results.length) {
      e.preventDefault();
      pick((at0 + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
    } else if (e.key === "Enter" && list && results.length) {
      e.preventDefault();
      close();
      go(at.blob(ref, results[at0].path).slice(base.length - 1));
    }
  });
  return field;
}

// bestPaths are up to n of paths that hold the letters typed (spaces aside) in order, best first: the fewest runs of
// matched letters, then those under dir, then the shortest path, then by name; each with the positions its letters
// matched at, leftmost first, or the run that holds them all when there is one.
function bestPaths(paths, typed, n, dir = "") {
  const want = typed.toLowerCase().replace(/\s+/g, "");
  if (!want) return [];
  const found = [];
  for (const path of paths) {
    const lower = path.toLowerCase();
    const whole = lower.lastIndexOf(want);
    let at = null;
    if (whole >= 0) at = Array.from(want, (_, i) => whole + i);
    else {
      at = [];
      for (let i = 0, from = 0; i < want.length; i++) {
        const k = lower.indexOf(want[i], from);
        if (k < 0) { at = null; break; }
        at.push(k);
        from = k + 1;
      }
    }
    if (!at) continue;
    const runs = at.filter((k, i) => i === 0 || at[i - 1] !== k - 1).length;
    found.push({ path, at, runs, far: dir && !path.startsWith(dir + "/") ? 1 : 0 });
  }
  found.sort((a, b) => a.runs - b.runs || a.far - b.far || a.path.length - b.path.length || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return found.slice(0, n);
}

