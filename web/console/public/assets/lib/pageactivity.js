// What a page with an activity at its right (lib/activity.js) has beside it, whatever the page is about.

import { activity } from "./activity.js";
import { linkedMessage, linkedThread } from "./chat.js";
import { hasActivity } from "./conversationhost.js";
import { h } from "./dom.js";
import { replaceKeeping } from "./keepstate.js";
import { visiting } from "./organization.js";
import { base, follows, me, shownAddress } from "./state.js";
import { secondaryButton, segmentedControl } from "./ui/actions.js";

// drawnActivity is the activity of subject, as lib/activity.js draws it, in place, "activity" on a page or "panelActivity" in a
// side panel, until the Console draws another there. marks tell it from one that its page would draw anew. show has the page show
// it, before a link to a message of it does, and filter and onCount are activity's.
export function drawnActivity(subject, place, { marks, show, filter, onCount }) {
  const stop = new AbortController();
  follows(stop, place);
  const shown = { marks, subject, stop: () => stop.abort(), ...activity(subject, stop.signal, { filter, onCount }) };
  const open = () => { show(); return shown.reveal(); };
  hasActivity({ el: shown.el, open });
  if (linkedMessage() || linkedThread()) open();
  return shown;
}

// writersNote is what a subject says to a viewer who may not post there: who may, on something of org's in the repository called
// repoSlug, or in none, and beside it a visitor's way to sign in.
export const writersNote = (org, repoSlug) => ({
  note: visiting(org) ? "Members of " + org.name + " write here." : "You read this. Writing here takes the permission to post messages in " + (repoSlug ?? org.name) + ".",
  noteAction: () => (me ? null : secondaryButton("Sign in", { size: "s", href: base + "sign-in?" + new URLSearchParams({ return: shownAddress() }), "data-nav": "" })),
});

// sayReaders has readers, those of a subject of org's, say who everyone is who reads it: visitors too, where it is public.
export function sayReaders(readers, org, isPublic) {
  Object.assign(readers, { isPublic, orgName: org.name });
  if (isPublic) Object.assign(readers, { words: "everyone, visitors too", firstWords: undefined });
}

// pageActivity is where a page has the activity of what it is about, el, an activityColumn (lib/ui/activity.js): at its right, or,
// in a window with no room for both, where pageTabs say so, in the place of its details (lib/shell.css).
export const pageActivity = (el) => h("div", { class: "page-activity" }, el);

// pageTabs are Details and Activity, of which a window with no room for both shows one on the page main (lib/shell.css): el, which
// goes right under the page's title, in the child of main that holds it, show(part), which shows one of them, and
// count(entryCount), which says how much is in the activity.
export function pageTabs(main) {
  const el = h("div", { class: "activity-tabs" });
  let entryCount;
  const pick = (part) => { main.dataset.part = part; };
  const draw = () => replaceKeeping(el, [segmentedControl("Show", [{ value: "details", words: "Details" }, { value: "activity", words: "Activity", count: entryCount }], main.dataset.part, pick)]);
  main.dataset.part ??= "details";
  draw();
  return { el, show: (part) => { pick(part); draw(); }, count: (count) => {
    if (count === entryCount) return;
    entryCount = count;
    draw();
  } };
}
