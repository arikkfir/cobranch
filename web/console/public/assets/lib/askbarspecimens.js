// The Ask bar on /help/components (pages/help.js), of the family Getting around: its builders (lib/ui/askbar.js) in each
// state that the section draws on Figma's Components page, under Figma's names and with its words, so that the two are held
// side by side. A state that the bar needs and Figma lacks is drawn there first, then here.

import { markCode } from "./codemarks.js";
import { h } from "./dom.js";
import { states } from "./specimens.js";
import { showBusy } from "./ui/actions.js";
import { askBar, askBarMark, askBarNotice, askBarSearch, askButton } from "./ui/askbar.js";
import { composer, composerSend, composerText, showAsked } from "./ui/conversation.js";

const branch = { thing: "this branch", name: "#419", words: "everyone who reads it" };
const readers = { "A branch": branch, main: { ...branch, name: "main" }, "An issue": { thing: "this issue", name: "ACME-42", words: "everyone who reads it" }, "A repository": { name: "website", words: "only you" },
  "An organization": { words: "Only you" }, "An agent": { words: "Only you and Builder" }, "A long name": { name: "storefront-translated-pages-and-their-checks", words: "only you" } };
const change = "Ask about this change: why, what else it touches, what it risks", words = "Why does the worker wait for the graph before it answers the push?";

// bar is an Ask bar whose composer holds value, and asks the agent asked, if any.
function bar(value = "", { asked = null, held = null, busy = false, placeholder = change, isAsking = true } = {}) {
  const text = composerText(isAsking ? "Ask" : "Write a message", asked ? "Ask " + asked : placeholder, { "data-held": held }), send = composerSend(isAsking ? "Ask" : "Post", 40);
  const form = composer(text, { field: markCode(text), end: [send], onsubmit: (e) => e.preventDefault() });
  if (value) text.value = value;
  if (asked) showAsked(form, asked, () => {});
  if (busy) showBusy(send);
  if (value) requestAnimationFrame(() => text.dispatchEvent(new Event("input"))); // the browser knows how high the words are once they are on the page
  return askBar(form, { readers: branch, isAsking, close() {}, search: askBarSearch("⌘K") });
}
const onPhone = (...specimen) => h("div", { class: "specimens-ask-phone" }, bar(...specimen));

// askBarSpecimens are the sections of the bar on the page, each as section(title, says, names, ...specimens) lays one out.
export const askBarSpecimens = (section) => [
  section("Ask bar", "The composer at the foot of every page of an organization, while the page’s conversation doesn’t show. Its mark says who reads what is written, in every state. Sent with no agent picked, it asks which. On a phone a round button opens it, in the place of the bar of places.",
    [["Ask bar", "askBar()"], ["Ask bar’s key", "askBarSearch()"], ["Ask bar mark", "askBarMark()"], ["Ask button", "askButton()"]],
    states(["At rest", bar()], ["Focus", bar("", { held: "focus" })], ["Words", bar(words, { held: "focus" })], ["Many lines", bar(words + "\n\nA client that returns early shows the old status, and nobody can tell why.")],
      ["Asks an agent", bar(words, { asked: "Builder" })], ["Sending", bar(words, { asked: "Builder", busy: true })],
      ["Didn’t send", askBarNotice("It didn’t send: Cobranch doesn’t answer. Your words are still here.", () => {}), bar(words, { asked: "Builder" })],
      ["May not ask", bar("", { isAsking: false, placeholder: "Write to everyone who reads this branch" })],
      ["On a phone", onPhone()], ["On a phone, words", onPhone(words, { asked: "Builder", held: "focus" })]),
    states(...Object.entries(readers).map(([name, who]) => ["Mark, " + name, h("div", { class: "specimens-row" }, askBarMark(who))]),
      ["Ask button", h("div", { class: "specimens-row" }, [null, "hover", "pressed", "focus"].map((held) => askButton({ "data-held": held })))])),
];
