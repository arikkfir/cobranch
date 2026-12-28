// The family Data on /help/components (pages/help.js): each builder of lib/ui/data.js in each state that the section Data
// of Figma's Components page draws, under Figma's names and with its words, so that the two are held side by side. A
// state that a page needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { states } from "./specimens.js";
import { limitTone, lineOfStops, meter, rail, shareMeter } from "./ui/data.js";

// ground is the raised surface that a component stands on in Figma's section.
const ground = (...parts) => h("section", { class: "card specimens-ground" }, parts);

const pushes = [{ state: "done", word: "Push", note: "4 commits" }, { state: "failed", word: "Checks", note: "ci/test failed" }, { state: "needs-you", word: "Review", note: "Waits for you" },
  { state: "agent", word: "Preview", note: "Builder sets it up" }, { state: "now", word: "Queue", note: "Second in line" }, { state: "next", word: "Live" }];
const steps = [{ state: "done", word: "clone", note: "6 s" }, { state: "live", word: "images", note: "Image · 2 min 40 s" }, { state: "failed", word: "go test", note: "1 min 05 s" }, { state: "now", word: "go build", note: "38 s" },
  { state: "agent", word: "Builder #7", note: "12 min" }, { state: "needs-you", word: "approve", note: "Waits for you" }, { state: "next", word: "upload" }];
// linked are stops that open what they stand for, the one at index selected, or held in a state that a pointer or the
// keyboard gives.
const linked = (stops, index, more = { selected: true }) => stops.map((stop, i) => ({ ...stop, href: "#", ...(i === index ? more : {}) }));
// upTo are the stops of a branch's line, done up to the one at index, which is in state.
const upTo = (index, state) => ["Push", "Checks", "Preview", "Review", "Queue", "Live"].map((word, i) => ({ word, state: i < index ? "done" : i === index ? state : "next" }));

const branch = (name, state, reason, more = {}) => ({ name, state, reason, href: "#", ...more });
const agent = { agent: true };
const stages = (...branches) => ["Pushed", "Checks", "Preview", "Review", "Queue"].map((name, i) => ({ name, branches: branches[i] || [] }));
const moving = (more = {}) => stages([branch("#424 agent/kf-65-run-cost", "now", "Builder works on it", agent)], [branch("#412 feature/push-worker", "failed", "Blocked: ci/test failed", more)], [],
  [branch("#421 noa/invites", "needs-you", "Waits for your review"), branch("#419 agent/kf-61-rotate", "needs-you", "Waits for your review", agent), branch("#418 agent/kf-57-api", "ready", "Ready to merge", agent)], [branch("#417 noa/webhooks", "now", "First in line")]);

// meters are a Meter in each tone: its tone, label, amount, what that is out of, and its share.
const meters = [[limitTone(0.42), "Job minutes", "8,412", " of 20,000", 0.42], ["ai", "Agents' spend", "$41.20", " of $120.00", 0.34], ["success", "Viewed", "7", " of 12 files", 7 / 12],
  [limitTone(0.86), "Storage", "43", " of 50 GiB", 0.86], [limitTone(1.04), "Job minutes", "20,800", " of 20,000", 1.04]];

// dataSpecimens are the family's sections on the page, each as section(title, says, names, ...specimens) lays one out.
export const dataSpecimens = (section) => [
  section("Lines", "Steps in their order, and how far they are. A stop's disc says its state, by its colour, its icon and a word for assistive technology, and a stop that has a page of its own is a link to it. In a row of a list the line is one picture of dots, which says all of its stops.",
    [["Line of stops, Line stop", "lineOfStops()"], ["Rail, Rail branch", "rail()"]],
    states(["Large", ground(lineOfStops("The line of #412", linked(pushes, 1)))], ["Large, pointed at", ground(lineOfStops("The line of #412", linked(pushes, 1, { "data-held": "hover" })))], ["Large, focused", ground(lineOfStops("The line of #412", linked(pushes, 1, { "data-held": "focus" })))],
      ["Medium", ground(lineOfStops("Steps", linked(steps, 2), { size: "medium" }))], ["Medium, pointed at", ground(lineOfStops("Steps", linked(steps, 2, { "data-held": "hover" }), { size: "medium" }))], ["Medium, focused", ground(lineOfStops("Steps", linked(steps, 2, { "data-held": "focus" }), { size: "medium" }))],
      ["Vertical", ground(lineOfStops("Steps", linked(steps, 2), { size: "vertical" }))], ["Vertical, pointed at", ground(lineOfStops("Steps", linked(steps.slice(0, 2), 0, { "data-held": "hover" }), { size: "vertical" }))],
      ["Vertical, focused", ground(lineOfStops("Steps", linked(steps.slice(0, 2), 0, { "data-held": "focus" }), { size: "vertical" }))],
      ["Mini", ground(h("div", { class: "specimens-stack" }, [[1, "failed"], [4, "now"], [2, "agent"], [3, "needs-you"], [5, "live"]].map(([index, state]) => lineOfStops("#412", upTo(index, state), { size: "mini" }))))]),
    states(["Live", rail("Open branches of cobranch", moving(), { state: "live", words: "Live 1 h ago" })], ["Delivering", rail("Open branches of docs", stages([], [], [], [], [branch("#87 noa/typos", "now", "First in line")]), { state: "delivering", words: "Delivering" })],
      ["Failed", rail("Open branches of cli", stages([], [branch("#12 agent/login", "now", "Checks run", agent)]), { state: "failed", words: "Delivery failed" })], ["Pointed at", h("div", { class: "specimens-tipped" }, rail("Open branches of cobranch", moving({ "data-held": "hover" }), { state: "live", words: "Live 1 h ago" }))],
      ["Focused", h("div", { class: "specimens-tipped" }, rail("Open branches of cobranch", moving({ "data-held": "focus" }), { state: "live", words: "Live 1 h ago" }))])),
  section("Meters", "How much of a limit is used, or how much of a set is done. Ink measures machines and storage, violet what agents spend, and green what is done. From 80% of a limit the track is amber, and from 100% red. An amount without a limit has no track.",
    [["Meter Kind=Labelled", "meter()"], ["Meter Kind=Share", "shareMeter()"]],
    states(["Labelled", ground(h("div", { class: "specimens-fields" }, meters.map(([tone, label, amount, rest, share]) => meter(label, amount, rest, share, { tone })), meter("Preview hours", "310", ", without a limit")))],
      ["Share", ground(h("div", { class: "specimens-fields" }, meters.map(([tone, label, , , share]) => shareMeter(label, share, Math.round(100 * share) + "%", { tone }))))],
      ["Share, as wide as its cell", ground(shareMeter("Issues delivered", 7 / 12, "7 of 12", { tone: "success", fill: true }), shareMeter("Files viewed", 7 / 12, null, { tone: "success", fill: true }))])),
];
