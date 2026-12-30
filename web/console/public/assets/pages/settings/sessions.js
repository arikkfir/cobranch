// Your settings · Sessions (Figma "Settings", Sessions): every browser that is signed in as the viewer, this one first, any
// other of which they end here.

import { api } from "../../lib/api.js";
import { filteredList } from "../../lib/rowsearch.js";
import { browserName, isPhone, sessionSeen, sessionWords } from "../../lib/sentences/account.js";
import { sideWords } from "../../lib/sidewords.js";
import { secondaryButton, showBusy, showReady } from "../../lib/ui/actions.js";
import { listRow, settingsCard } from "../../lib/ui/containers.js";
import { statusWord } from "../../lib/ui/status.js";

export const tab = { label: "Sessions", order: 60, glyph: "monitor" };
export const view = "settings.sessions";

export default async ({ acting, refresh, fail }) => {
  const sessions = (await acting.sessions).toSorted((a, b) => b.current - a.current || (a.lastSeenAt < b.lastSeenAt ? 1 : -1));
  const { listing, search } = filteredList(sessions.map((session) => sessionRow(session, refresh, fail)), "Filter sessions", "No session matches.", "Look for another browser or address.");
  return settingsCard({ title: "Where you are signed in", about: "Every browser that is signed in as you. End one that you don’t know.", actions: search }, ...listing);
};

// sessionRow is a browser that is signed in: where from, until when, and either that it is this one, or when it was seen last
// and what signs it out.
function sessionRow(session, refresh, fail) {
  const name = browserName(session), words = sessionWords(session);
  const row = { glyph: isPhone(session) ? "smartphone" : "monitor", title: name, wrapped: true, "data-filter": (name + " " + session.ip).toLowerCase() };
  if (session.current) return listRow({ ...row, meta: words }, statusWord("success", "circle-check", "This one"));
  const seen = sideWords(words, sessionSeen(session));
  const end = ({ currentTarget: button }) => {
    showBusy(button);
    return api("DELETE", "/me/sessions/" + session.id).then(refresh).catch((err) => { showReady(button); fail(err); });
  };
  return listRow({ ...row, meta: seen.meta }, seen.aside, secondaryButton("End it", { "aria-label": "End the session of " + name, onclick: end }));
}
