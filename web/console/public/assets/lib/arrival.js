// What the pages of whoever comes in share, all outside the shell: signing in (pages/sign-in.js), the first organization
// (pages/welcome.js) and letting an app in (pages/authorize.js). Each step is an Arrival (lib/ui/containers.js) around its
// own Panel, beside words on what the person comes to, and a line that goes on from step to step.

import { credit } from "./brand.js";
import { app } from "./dom.js";
import { showOutside } from "./layout.js";
import { setScrollTop } from "./scroll.js";
import { arrival, panel } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";

// stops are what a change goes through, which the line pictures.
const stops = ["Push", "Checks", "Preview", "Review", "Queue", "Live"];

// besides are what stands beside each step's panel: its words, and which of stops the line has come to.
const besides = {
  "sign-in": { lead: "Every change,", rest: "one line from push to live.", at: 3 },
  username: { lead: "People and agents,", rest: "on the same branch.", at: 1 },
  organization: { lead: "One place for the code,", rest: "the issues and the agents.", at: 2 },
  app: { lead: "Your tools,", rest: "acting as you.", at: 2 },
};

// showArrival draws step, one of besides, with a Panel of what says and body (panel), and names the browser's tab after
// it, or as tab says.
export function showArrival(step, { tab, ...says }, ...body) {
  const { at, ...words } = besides[step];
  const line = lineOfStops("The way of a change", stops.map((word, i) => ({ word, state: i < at ? "done" : i === at ? "now" : "next" })), { size: "small" });
  showOutside({ class: "" }, arrival({ ...words, line }, panel({ lead: null, ...says }, ...body), [credit, "·", "© 2026 Arik Kfir"]));
  document.title = (tab ?? says.title) + " · Cobranch";
}

// startStep takes the viewer to the start of a step that came without a move to another address, as such a move does: to
// the page's top, with the focus in the field that comes first (autofocus), or else on its title.
export function startStep() {
  setScrollTop(0);
  const title = app.querySelector("h1");
  title.tabIndex = -1; // for code alone: Tab goes on from it, and never to it
  (app.querySelector("[autofocus]:enabled") ?? title).focus();
}
