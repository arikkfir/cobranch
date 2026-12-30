// What a tool's call changes in a file, as its agent's transcript shows it (lib/transcript.js): the lines it adds, removes and
// leaves between them. OpenCode's edit replaces a text by another, its write writes a whole file, and its apply_patch
// carries a patch.

// comparedLimit bounds how many pairs of lines an edit compares: past it, every line of it was replaced.
const comparedLimit = 1e6;

// lineChange are the lines of before and after, in order, each { kind, text }, kind one of context, removed and added.
export function lineChange(before, after) {
  const old = before ? before.split("\n") : [], now = after ? after.split("\n") : [], isCompared = old.length * now.length <= comparedLimit, lines = [];
  // commonCounts[i][j] is how many lines old from i on and now from j on have in common, in order.
  const commonCounts = isCompared ? Array.from({ length: old.length + 1 }, () => new Uint32Array(now.length + 1)) : null;
  if (isCompared) for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) commonCounts[i][j] = old[i] === now[j] ? commonCounts[i + 1][j + 1] + 1 : Math.max(commonCounts[i + 1][j], commonCounts[i][j + 1]);
  for (let i = 0, j = 0; i < old.length || j < now.length;) {
    if (isCompared && i < old.length && j < now.length && old[i] === now[j]) { lines.push({ kind: "context", text: old[i++] }); j++; }
    else if (i < old.length && (j === now.length || !isCompared || commonCounts[i + 1][j] >= commonCounts[i][j + 1])) lines.push({ kind: "removed", text: old[i++] });
    else lines.push({ kind: "added", text: now[j++] });
  }
  return lines;
}

// patchLines are the lines of patch, which names each file it changes on a line of its own, starred.
const patchLines = (patch) => patch.replace(/\n$/, "").split("\n").filter((line) => !/^\*\*\* (Begin|End) /.test(line))
  .map((line) => (/^(\*\*\*|@@)/.test(line) ? { kind: "place", text: line.replace(/^(\*\*\*|@@) ?/, "") } : { kind: { "+": "added", "-": "removed" }[line[0]] ?? "context", text: line.slice(1) }))
  .filter(({ kind, text }) => kind !== "place" || text);

// callChange is what the call of the tool name with args changes: its lines, how many of them it adds and removes, and
// asked, what else it asked. It is null for a call that changes no file.
export function callChange(name, args) {
  if (!args || typeof args !== "object") return null;
  const { oldString, newString, content, patchText, ...asked } = args;
  const lines = typeof oldString === "string" && typeof newString === "string" ? lineChange(oldString, newString) : name === "write" && typeof content === "string" ? lineChange("", content.replace(/\n$/, ""))
    : typeof patchText === "string" ? patchLines(patchText) : null;
  if (!lines) return null;
  const files = lines.filter(({ kind, text }) => kind === "place" && / File: /.test(text)).map(({ text }) => text.replace(/^.* File: /, ""));
  const countOf = (kind) => lines.filter((line) => line.kind === kind).length;
  return { asked: files.length ? { path: files.join(", "), ...asked } : asked, lines, addedCount: countOf("added"), removedCount: countOf("removed") };
}
