// What an API key's row says: how each of its secrets stands, and what about the key asks for somebody's eye.

import { ago, when } from "../format.js";

const day = 864e5;

// works is whether one of a key's secrets still does: nobody revoked it, and it hasn't ended.
export const works = (secret) => !secret.revokedAt && !(secret.expiresAt && new Date(secret.expiresAt) <= Date.now());

// newest is the latest of the times that at picks from a key's secrets, or undefined when none has one.
const newest = (key, at) => key.secrets.map(at).filter(Boolean).sort().at(-1);

// hinted is how a secret is told from another: by its last four characters, which is all that Cobranch shows of it.
export const hinted = (secret) => "…" + secret.hint;

const usedWords = (secret) => (secret.lastUsedAt ? "used " + ago(secret.lastUsedAt) : "never used");
const endWords = (secret) => (secret.expiresAt ? "ends " + when(secret.expiresAt) : "never ends");

// keyWords says how a key stands: each secret that works, with when it was last used and when it ends, or else when the
// last of them stopped, and when the key was made.
export function keyWords(key) {
  const working = key.secrets.filter(works), last = key.secrets.at(-1), revokedAt = newest(key, (s) => s.revokedAt);
  const gone = last ? hinted(last) + (revokedAt ? " revoked " + ago(revokedAt) : " expired " + ago(newest(key, (s) => s.expiresAt))) : "no secret";
  return [...(working.length ? working.map((s) => hinted(s) + " " + usedWords(s) + ", " + endWords(s)) : [gone]), "made " + when(key.createdAt)].join(" · ");
}

// keyStanding is the status of a key that asks for somebody's eye, as statusWord takes it, or null: it no longer works,
// its newest secret ends within a week, or nobody used it in the week since it was made.
export function keyStanding(key) {
  const working = key.secrets.filter(works), endsAt = working.at(-1)?.expiresAt;
  if (!working.length) return newest(key, (s) => s.revokedAt) ? ["neutral", "ban", "Revoked"] : ["neutral", "circle-x", "Expired"];
  const dayCount = endsAt ? Math.ceil((new Date(endsAt) - Date.now()) / day) : Infinity;
  if (dayCount <= 7) return ["warning", "clock", dayCount === 1 ? "Ends within a day" : "Ends in " + dayCount + " days"];
  return !newest(key, (s) => s.lastUsedAt) && Date.now() - new Date(key.createdAt) > 7 * day ? ["warning", "circle-alert", "Never used"] : null;
}
