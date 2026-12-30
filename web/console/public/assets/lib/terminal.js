// terminal.js reads a task's shell commands, its other tools' calls and its model's thoughts as its transcript shows
// them (lib/transcript.js): what a command printed and how it failed, which of its lines show at first, how much of a thought
// does, and what a call asked in one line.

// shell is the name of the tool that runs a command, as the harness names it. The transcript draws its calls as a
// terminal does, and every other tool's as a card.
export const shell = "shell";

// tailCount is how many of a command's lines show until the viewer asks for them all: its last ones, as a terminal
// leaves them, where a failure says why.
const tailCount = 12;

// commandOutput is what a command's result says, as a terminal shows it: the lines it printed, and why it failed. The
// harness writes "(no output)" for a command that printed nothing, and puts a failure before what was printed.
export function commandOutput(result) {
  let text = result.text || "", failure = "";
  if (result.error) {
    const [first, ...rest] = text.split("\n\n");
    failure = first.replace(/^shell failed: /, "");
    text = rest.join("\n\n");
  } else if (text === "(no output)") {
    text = "";
  }
  return { text: text.replace(/\n+$/, ""), failure };
}

// earlierCount is how many of a command's lineCount lines hide above those that show at first. A single line never
// hides, since the row that says so takes its place.
export const earlierCount = (lineCount) => (lineCount > tailCount + 1 ? lineCount - tailCount : 0);

// leadLength and leadLineCount are how much of what a model thought in a turn shows until the viewer asks for it all.
const leadLength = 320, leadLineCount = 6;

// thoughtsLead is the first part of what a model thought in a turn, which shows until the viewer asks for the rest, and
// how many words hide after it: none of short thoughts, nor of those only a little longer than their first part, since
// the row that says so takes a line too.
export function thoughtsLead(text) {
  // An emoji the cut splits in two goes whole.
  const start = text.split("\n", leadLineCount).join("\n").slice(0, leadLength).replace(/[\uD800-\uDBFF]$/, "");
  if (text.length - start.length <= leadLength / 4) return { lead: text, hiddenWordCount: 0 };
  // A word that the first part would end in the middle of hides whole.
  const lead = (/\s/.test(text[start.length]) ? start : start.replace(/\s+\S*$/, "")).trimEnd();
  return { lead: lead + " …", hiddenWordCount: text.slice(lead.length).trim().split(/\s+/).length };
}

// maxLineLength is how much of what a call asked its line holds.
const maxLineLength = 160;

// written is an argument's value as text.
const written = (value) => (typeof value === "string" ? value : JSON.stringify(value));

// callArguments are what a call asked, by name.
const callArguments = (args) => (args && typeof args === "object" ? Object.entries(args) : []);

// calledTool is the tool that call calls, by its name, and what it asks of it, args. Cobranch's other tools are called
// through one of them, which names the tool and holds what it takes as the text of a JSON object.
export function calledTool(call) {
  const wrapped = call.name === "cobranch" && call.arguments?.tool;
  return { name: String(wrapped || call.name || ""), args: wrapped ? inputOf(call.arguments.input) : call.arguments };
}

// inputOf is what a call through Cobranch's tool asks, by name. A text that holds no JSON object, which that tool refused,
// stays as the model wrote it.
function inputOf(input) {
  if (typeof input !== "string") return input;
  try {
    const args = JSON.parse(input || "{}");
    if (args && typeof args === "object" && !Array.isArray(args)) return args;
  } catch { /* it isn't JSON */ }
  return { input };
}

// callLine is what a call asked, in one line: its first text as it is, then every other argument after its name. cut is
// whether the line leaves some of it out.
export function callLine(args) {
  const entries = callArguments(args);
  const first = entries.find(([, value]) => typeof value === "string");
  const parts = entries.filter((entry) => entry !== first).map(([name, value]) => name + ": " + written(value));
  const asked = (first ? [first[1], ...parts] : parts).join(" · ").trim();
  const flat = asked.replace(/\s+/g, " ");
  const line = flat.length > maxLineLength ? flat.slice(0, maxLineLength) + "…" : flat;
  return { line, cut: line !== asked };
}

// callText is all a call asked, each argument after its name, as its opened card shows it.
export const callText = (args) => callArguments(args).map(([name, value]) => name + ": " + written(value)).join("\n");

// followsEnd is whether a viewer whose page scrolled from lastTop to top follows the end of a transcript from now on.
// Scrolling up stops, though the end may still show, unless the page only grew shorter under a viewer at its end.
// Scrolling down until the end shows follows it.
export function followsEnd(following, { endInView, atPageEnd, top, lastTop }) {
  if (top < lastTop) return following && atPageEnd;
  return following || (top > lastTop && endInView);
}
