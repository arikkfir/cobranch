// Your settings · Profile (Figma "Settings", Profile): who the viewer is to everybody, as sentences. Their name and their email
// come from how they sign in; their username is theirs to change.

import { api } from "../../lib/api.js";
import { h } from "../../lib/dom.js";
import { andParts } from "../../lib/format.js";
import { signOut } from "../../lib/layout.js";
import { base, me, orgs, setMe } from "../../lib/state.js";
import { link, secondaryButton } from "../../lib/ui/actions.js";
import { settingsCard } from "../../lib/ui/containers.js";
import { editableWord, sentence, sentences } from "../../lib/ui/forms.js";
import { takenWords, usernameShape } from "../../lib/usernamedata.js";
import { usernameField } from "../../lib/usernames.js";

export const tab = { label: "Profile", order: 0, glyph: "user" };
export const view = "settings";

export default ({ restate }) => {
  const email = me.emails?.[0]?.email, joined = orgs.map((org) => link(org.name, base + org.slug, { inSentence: true, "data-nav": "" }));
  const username = editableWord("Username", me.username, { code: true, wordsOf: (typed) => typed.toLowerCase(), save: (typed) => rename(typed).then(restate),
    field: (value) => usernameField({ value, own: me.username, ownHelp: "It is yours.", note: "Your old one is free for anyone once you change it.", size: "l", code: true }).el });
  return settingsCard({ title: "Profile", about: "Who you are to everybody here.", foot: "Signing out ends this session alone. Your others are under Sessions.",
    footAction: secondaryButton("Sign out", { glyph: "log-out", onclick: signOut }) },
  sentences(sentence("You are ", h("strong", {}, me.displayName), email ? [", and your email is ", h("strong", {}, email), ". Both come from how you sign in."] : ". It comes from how you sign in."),
    sentence("People and agents name you by ", username, "."),
    joined.length ? sentence("You are a member of ", andParts(joined), ".") : sentence("You are in no organization yet. An invitation shows on Today, or you can ", link("create one", base + "new", { inSentence: true, "data-nav": "" }), ".")));
};

// rename gives the viewer the username typed, in lower case as every username is, from the version of them that the Console
// read. Their own changes nothing.
async function rename(typed) {
  const wrong = usernameShape(typed);
  if (wrong) throw new Error(wrong);
  const username = typed.trim().toLowerCase();
  if (username === me.username) return;
  setMe(await api("PATCH", "/me", { username }, { "Content-Type": "application/merge-patch+json", "If-Match": `"${me.version}"` })
    .catch((err) => { throw err.code === "username.taken" ? new Error(takenWords) : err; }));
}
