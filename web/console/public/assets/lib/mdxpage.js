// An MDX page of a repository, rendered by the browser (lib/mdx.js), as a file's page (lib/file.js) and a diff's Preview
// (lib/diff.js) show it, and the style of the design pages' diagrams, which an issue's description draws too.

import { api } from "./api.js";
import { renderedFrame } from "./markdown.js";
import { documentOf, renderMDX, sentence } from "./mdx.js";
import { notice } from "./ui/containers.js";

// designStyle answers the design pages' stylesheet, which draws an issue description's Flow and Sequence diagrams
// as a design page does (frames/designs.js), from the Console's copy of it, read once. It answers none when it
// can't be read, and reads it again next time.
let designRules = null;
export const designStyle = () => designRules ??= fetch(new URL("../frames/designs/components.css", import.meta.url))
  .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
  .catch(() => { designRules = null; return ""; });

// untextual says why the API's answer b for a file holds no text an MDX page can read, or is null when it holds one.
export const untextual = (b) => (b.kind !== "blob" ? "it is a link" : b.binary ? "it is binary" : b.truncated ? "it is over 1 MiB" : null);

// mdxPage is MDX page f, a file the API read from the repository at path, rendered by the browser with the components
// it imports (lib/mdx.js renderMDX), or { error }, why it can't be shown. The page reads the files it imports from the
// repository, at its own commit, and its links open the Console's pages at ref, as a Markdown file's do. A file's page
// and a diff's Preview (lib/diff.js) show it.
export async function mdxPage(path, at, ref, f) {
  const read = async (p, as) => {
    if (as === "url") return { url: new URL(at.raw(f.commitSHA, p), location.href).href };
    const b = await api("GET", path + "/blob?" + new URLSearchParams({ ref: f.commitSHA, path: p }));
    const why = untextual(b);
    return why ? { error: why } : { text: b.text };
  };
  const links = { blob: (p) => at.blob(ref, p), tree: (p) => at.tree(ref, p), raw: (p) => at.raw(f.commitSHA, p) };
  return renderMDX(f.text, f.path, read, links).catch(pageFailure);
}

// pageFailure is what a page that failed with err answers in its place: why it can't be shown.
const pageFailure = (err) => ({ error: String((err && err.message) || err) });

// mdxFrame is page, a rendered MDX page (mdxPage), as its Preview shows it: its frame, which title names, or a danger
// Notice that says why it can't be shown.
export async function mdxFrame(page, title) {
  const shown = page.error === undefined ? await documentOf(page).catch(pageFailure) : page;
  return shown.error === undefined ? renderedFrame(shown.html, { style: shown.style, title }) : notice("danger", "This page can't be shown", sentence(shown.error));
}
