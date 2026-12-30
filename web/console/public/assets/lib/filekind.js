// What a file is, by its name and by what the API answers of it, for its page (lib/file.js) and its commits' (pages/repo/commits.js).

import { size } from "./format.js";
import { fileKind } from "./sentences/files.js";

// imageFile reports whether a file's name is an image's, which its page shows from its bytes.
export const imageFile = (name) => /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(name);

// languages names a file's language by its whole name, else by its extension, for the facts beside its name.
const languages = new Map(Object.entries({ go: "Go", js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript", ts: "TypeScript",
  tsx: "TypeScript", py: "Python", rb: "Ruby", rs: "Rust", java: "Java", kt: "Kotlin", swift: "Swift", c: "C", h: "C", cc: "C++", cpp: "C++",
  hpp: "C++", cs: "C#", php: "PHP", sh: "Shell", bash: "Shell", zsh: "Shell", sql: "SQL", html: "HTML", css: "CSS", scss: "SCSS", json: "JSON",
  yaml: "YAML", yml: "YAML", toml: "TOML", xml: "XML", md: "Markdown", markdown: "Markdown", mdx: "MDX", proto: "Protocol Buffers", tf: "Terraform",
  lua: "Lua", graphql: "GraphQL", svg: "SVG", txt: "Text", dockerfile: "Dockerfile", makefile: "Makefile", "go.mod": "Go module", "go.sum": "Go checksums" }));
export const language = (name) => {
  const lower = name.toLowerCase();
  return languages.get(lower) || (lower.includes(".") ? languages.get(lower.split(".").pop()) : undefined);
};

// kindOf is what file f is, as the API answers one, in a few words, for its Tile.
export function kindOf(f) {
  if (f.kind === "symlink") return fileKind({ isLink: true });
  if (imageFile(f.name)) return fileKind({ isPicture: true, size: size(f.size) });
  if (f.binary || f.truncated) return fileKind({ size: size(f.size), language: f.binary ? undefined : language(f.name) });
  return fileKind({ lineCount: hasLines(f) ? f.text.replace(/\n$/, "").split("\n").length : 0, language: language(f.name) });
}

// hasLines says whether the page of file f shows its lines, which Blame then says who wrote.
export const hasLines = (f) => f.kind !== "symlink" && !imageFile(f.name) && !f.binary && !f.truncated && f.text !== "";
