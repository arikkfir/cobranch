// What a task's transcript holds, as the pages that show it read it (lib/transcript.js, lib/agentnow.js): its entries, from the API
// and then from its stream, and the steps that they make. It draws nothing.

import { activeTask } from "./agent.js";
import { api } from "./api.js";
import { plural } from "./format.js";
import { newEntries } from "./livetranscript.js";
import { followStream } from "./stream.js";

// keepTranscript keeps the entries of a task's transcript. isReadable is whether the viewer may read them, null until read
// asked.
export function keepTranscript() {
  const entries = [];
  let readable = null;
  // read appends the entries after the last one read, a page at a time, and answers whether there were any; once the
  // API refuses the viewer them, it reads no more.
  const read = async (path) => {
    if (readable === false) return false;
    let more = false;
    for (;;) {
      let page;
      try {
        page = await api("GET", path + "/transcript?" + new URLSearchParams({ after: entries.length ? entries[entries.length - 1].seq : 0, limit: 500 }));
      } catch (err) {
        if (err.status !== 403) throw err;
        readable = false;
        return false;
      }
      readable = true;
      entries.push(...page.entries);
      more = more || page.entries.length > 0;
      if (page.entries.length < 500) return more;
    }
  };
  // follow follows the task through its transcript's stream (lib/stream.js) until the task ends. The stream starts
  // after the last entry read, and each time it opens again, after the last entry it sent. follow keeps each entries
  // event's new entries. It calls onChange with the task each time the task changes, and with nothing each time the
  // transcript does. It answers once the task ended or signal aborts, and rejects when the API refuses the stream for good.
  const follow = (path, onChange, signal) => followStream(path + "/transcript-stream", (kind, data) => {
    if (kind !== "entries") {
      onChange(data);
      return kind === "end";
    }
    // Only a viewer who reads the transcript gets its entries.
    readable = true;
    const added = newEntries(entries, data.entries);
    entries.push(...added);
    if (added.length) onChange();
    return false;
  }, signal, entries.length ? String(entries[entries.length - 1].seq) : null);
  return { entries, isReadable: () => readable, read, follow };
}

// stepsOf are a transcript's entries as its page shows them: what the task was given, each move of its state, what the
// model thought and said, and each tool it called, with what the call answered once it did. Each step's key names it
// among them by its entry's number: a turn's thoughts, its text, and each of its calls by its place in the turn. The
// steps of a subagent come under one that names it.
export function stepsOf(entries, t) {
  const out = [];
  const calls = new Map();
  let inputs = 0;
  for (const e of entries) {
    const b = e.body || {};
    if (e.kind === "result" && calls.has(b.callId)) {
      calls.get(b.callId).result = b;
    } else if (e.kind === "turn") {
      const { subagent } = b;
      if (typeof b.thoughts === "string" && b.thoughts) out.push({ key: e.seq + " think", at: e.createdAt, kind: "think", text: b.thoughts, size: b.thoughtsSize, subagent });
      if (typeof b.text === "string" && b.text.trim()) out.push({ key: e.seq + " say", at: e.createdAt, kind: "say", text: b.text, html: e.html, subagent });
      (Array.isArray(b.calls) ? b.calls : []).forEach((c, place) => {
        const s = { key: e.seq + " call " + place, at: e.createdAt, kind: "call", call: c, seq: e.seq, subagent };
        calls.set(c.id, s);
        out.push(s);
      });
    } else {
      out.push({ key: String(e.seq), at: e.createdAt, kind: e.kind, body: b, html: e.html, first: e.kind === "input" && b.by !== "harness" && inputs++ === 0, seq: e.seq });
    }
  }
  return out.flatMap((s, i) => s.subagent && s.subagent !== out[i - 1]?.subagent ? [{ key: s.key + " subagent", at: s.at, kind: "subagent", name: s.subagent }, s] : [s])
    .map((s) => ({ ...s, offset: offset(s.at, t.startedAt || t.createdAt) }));
}

// offset is how long after its task started a step came, in minutes and seconds: 0:02, 12:40, 75:10.
function offset(at, from) {
  const s = Math.max(0, Math.floor((new Date(at) - new Date(from)) / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

// callNote says how a tool's call went: running while its task waits on it, failed, how many lines it answered, or
// that its output was cut.
export function callNote(s, t) {
  const r = s.result;
  if (!r) return activeTask(t) ? "running" : "no answer";
  if (r.error) return "failed";
  const lines = r.text ? r.text.split("\n").length : 0;
  return (lines ? plural(lines, "line") : "no output") + (r.cut ? " · cut" : "");
}
