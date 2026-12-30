// What the pages of a change, a commit's (lib/commitchanges.js) and a branch's (lib/change.js), share: what stands in the place of
// one that can't show, and bringing the message that the address names into view.

import { linkedMessage } from "./chat.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { arrival, settle } from "./place.js";
import { reveal } from "./scroll.js";
import { secondaryButton } from "./ui/actions.js";
import { emptyCard } from "./ui/containers.js";

// leftOut says how many of diff d's files don't show, past the most that a diff shows, or null while all of them do.
export const leftOut = (d) => d.filesLeftOut ? h("p", { class: "diff-left-out" }, plural(d.filesLeftOut, "more file") + " changed past the 3,000 a diff shows.") : null;

// onlyWhitespace stands for a change that makes no other than whitespace, in what words name, while its viewer hides that;
// showThem shows it again.
export const onlyWhitespace = (words, showThem) => emptyCard("eye", "Only whitespace changed", "You hide changes of whitespace alone, and " + words + " makes no other.", secondaryButton("Show them", { onclick: showThem }));

// unreadChanges stands for a change that err kept from being read; tryAgain reads it again.
export const unreadChanges = (err, tryAgain) => (err.code === "git.unavailable" ? emptyCard("server", "No Git server", "This installation runs none, so the changes can’t be shown.")
  : emptyCard("triangle-alert", "The changes couldn’t be read", err.message, secondaryButton("Try again", { glyph: "refresh-cw", onclick: tryAgain }), { tone: "warning" }));

// revealedArrival is the arrival (lib/place.js) whose message a diff last brought into view: the page drawn again leaves
// the viewer where they scrolled since.
let revealedArrival = null;

// revealLinked brings the message the page's address names into view, when threads (lib/diffthreads.js) hold it, once
// the page shows the diff: its file's card with its lines in place of a document's Preview (showLines). Until
// then each frame looks again, for up to two seconds.
export function revealLinked(threads, showLines, frames = 120) {
  if (!linkedMessage() || revealedArrival === arrival || !threads.linked()) return;
  requestAnimationFrame(() => {
    const el = threads.linked();
    if (!el || !el.isConnected) {
      if (frames) revealLinked(threads, showLines, frames - 1);
      return;
    }
    revealedArrival = arrival;
    showLines(el.closest(".diff-card"));
    settle();
    reveal(el, "center");
  });
}
