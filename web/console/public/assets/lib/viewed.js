// The files of a branch's change that its viewer marked as read, which the API keeps for them (lib/change.js).

import { api } from "./api.js";

// viewedMarks reads a viewer's marks on a branch at url and answers what keeps them: has(f) tells whether the diff's file f
// is marked at the content it shows, so a file changed since its mark shows as not read again; set(files, on) marks files
// there, or takes their marks off, then tells each of listen's listeners.
export async function viewedMarks(url) {
  let marks = (await api("GET", url)).files;
  const listeners = [];
  return {
    has: (f) => !!marks[f.path] && (marks[f.path].object || "") === (f.object || ""),
    listen: (fn) => listeners.push(fn),
    async set(files, on) {
      // A file the branch deletes has no object: its mark holds none.
      const markOf = (f) => (!on ? null : f.object ? { object: f.object } : {});
      marks = (await api("PATCH", url, { files: Object.fromEntries(files.map((f) => [f.path, markOf(f)])) }, { "Content-Type": "application/merge-patch+json", "If-Match": "*" })).files;
      listeners.forEach((fn) => fn());
    },
  };
}
