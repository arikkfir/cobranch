// What stands in the place of a page that can't show, in the shell (Figma Today, "When there is nothing to show"): that
// Cobranch doesn't answer, until it does; that nothing is at the address; or what went wrong.

import { apiPage } from "./api.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { shellOf } from "./island.js";
import { frameAgain, hasDrawn, showPanel, showUnreachable } from "./layout.js";
import { pause, untilShown } from "./listchange.js";
import { show } from "./router.js";
import { follows } from "./state.js";
import { showSignIn } from "../pages/sign-in.js";
import { primaryButton, secondaryButton } from "./ui/actions.js";
import { pageHero } from "./ui/containers.js";

// showFailure says that the page at the address shown can't show, for err, which its render rejected with. A page that
// drew something before it failed stays as it drew, and a viewer whose session ended signs in.
export function showFailure(err) {
  if (err.status === 401) return showSignIn();
  if (hasDrawn()) return;
  const isOutOfReach = !!err.path && !(err.status < 500);
  const page = frameAgain();
  if (!page) return isOutOfReach ? showUnreachable() : showPanel({ title: "This page didn’t load", text: whyOf(err) });
  if (err.status === 404) return showNothing(page);
  if (isOutOfReach) return tryUntilAnswered(page.main, err.path);
  page.main.replaceChildren(pageHero("This page didn’t load.", whyOf(err), primaryButton("Try again", { size: "l", glyph: "refresh-cw", onclick: () => show("route") })));
}

// whyOf is why a page didn't load, in the API's words where it said.
const whyOf = (err) => (err.status && err.message) || "The Console couldn’t draw it.";

// tryUntilAnswered says in main that Cobranch doesn't answer, and asks it again for the read of path that failed, a second
// later at first and twice as long after each try, or at once as the viewer asks. Once it answers, the page draws. All of
// it stops as the viewer moves on.
async function tryUntilAnswered(main, path) {
  const stop = new AbortController(), since = Date.now();
  follows(stop);
  let press = new AbortController(); // aborts as the viewer asks for a try at once
  const tried = h("span", {}, "It tries again by itself."), next = h("span");
  main.replaceChildren(pageHero("Cobranch doesn’t answer.", tried,
    primaryButton("Try now", { size: "l", glyph: "refresh-cw", onclick: () => press.abort() }), next));
  for (let seconds = 1; ; seconds = Math.min(seconds * 2, 60)) {
    press = new AbortController();
    const waiting = AbortSignal.any([stop.signal, press.signal]);
    for (let secondsLeft = seconds; secondsLeft > 0 && !waiting.aborted; secondsLeft--) {
      next.textContent = "Next try in " + plural(secondsLeft, "second");
      await pause(1000, waiting);
    }
    await untilShown(stop.signal);
    if (stop.signal.aborted) return;
    next.textContent = "Trying now";
    const isAnswered = await apiPage(path, stop.signal).then(() => true, (err) => err.status < 500);
    if (stop.signal.aborted) return;
    if (isAnswered) return show("route");
    tried.textContent = "It has tried for " + plural(Math.round((Date.now() - since) / 1000), "second") + ", and tries again by itself.";
  }
}

// showNothing says in main that nothing is at the address shown, or nothing that the viewer may see, which it doesn't tell
// apart, with the ways to the first of the places of org, where the viewer acts with can, and to its repositories.
export function showNothing({ main, org, can }) {
  const [first, ...others] = shellOf(org, can).island.places, repositories = others.find(({ part }) => part === "repos");
  main.replaceChildren(pageHero("Nothing is here.", "It was deleted or moved, or you may not see it. Cobranch doesn’t say which.",
    [primaryButton("Back to " + (first.backTo ?? first.name), { size: "l", href: first.href, "data-nav": "" }),
      repositories && secondaryButton("See your repositories", { size: "l", href: repositories.href, "data-nav": "" })]));
}
