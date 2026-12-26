// terminal.js reads a task's shell commands and its other tools' calls as its transcript shows them (lib/task.js): what
// a command printed and how it failed, which of its lines show at first, and what a call asked in one line.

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

// maxLineLength is how much of what a call asked its line holds.
const maxLineLength = 160;

// written is an argument's value as text.
const written = (value) => (typeof value === "string" ? value : JSON.stringify(value));

// callArguments are what a call asked, by name.
const callArguments = (args) => (args && typeof args === "object" ? Object.entries(args) : []);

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
