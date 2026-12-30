// What an API key's row says: how each of its secrets stands, and what about the key asks for somebody's eye.

import { ago, when } from "../format.js";

const day = 864e5;

// works is whether one of a key's secrets still does: nobody revoked it, and it hasn't ended.
export const works = (secret) => !secret.revokedAt && !(secret.expiresAt && new Date(secret.expiresAt) <= Date.now());

// stoppedAt is when a secret that no longer works stopped: once somebody revoked it, or once it ended, if that came first.
const stoppedAt = (secret) => [secret.revokedAt, secret.expiresAt].filter(Boolean).sort()[0];

// lastStopped is the secret that stopped last, of a key none of whose secrets works; wasRevoked is how it did.
const lastStopped = (key) => key.secrets.toSorted((a, b) => (stoppedAt(a) < stoppedAt(b) ? -1 : 1)).at(-1);
const wasRevoked = (secret) => !!secret?.revokedAt && stoppedAt(secret) === secret.revokedAt;

// hinted is how a secret is told from another: by its last four characters, which is all that Cobranch shows of it.
export const hinted = (secret) => "…" + secret.hint;

const usedWords = (secret) => (secret.lastUsedAt ? "used " + ago(secret.lastUsedAt) : "never used");
const endWords = (secret) => (secret.expiresAt ? "ends " + when(secret.expiresAt) : "never ends");

// keyWords says how a key stands: each secret that works, with when it was last used and when it ends, or else how and when
// the last of them stopped, and when the key was made.
export function keyWords(key) {
  const working = key.secrets.filter(works), last = lastStopped(key);
  const gone = last ? hinted(last) + (wasRevoked(last) ? " revoked " : " expired ") + ago(stoppedAt(last)) : "no secret";
  return [...(working.length ? working.map((s) => hinted(s) + " " + usedWords(s) + ", " + endWords(s)) : [gone]), "made " + when(key.createdAt)].join(" · ");
}

// keyStanding is the status of a key that asks for somebody's eye, as statusWord takes it, or null: it no longer works,
// the last of its secrets ends within a week, or nobody used it in the week since it was made.
export function keyStanding(key) {
  const working = key.secrets.filter(works), endsAt = working.every((s) => s.expiresAt) ? working.map((s) => s.expiresAt).sort().at(-1) : null;
  if (!working.length) return wasRevoked(lastStopped(key)) ? ["neutral", "ban", "Revoked"] : ["neutral", "circle-x", "Expired"];
  const dayCount = endsAt ? Math.ceil((new Date(endsAt) - Date.now()) / day) : Infinity;
  if (dayCount <= 7) return ["warning", "clock", dayCount === 1 ? "Ends within a day" : "Ends in " + dayCount + " days"];
  return !key.secrets.some((s) => s.lastUsedAt) && Date.now() - new Date(key.createdAt) > 7 * day ? ["warning", "circle-alert", "Never used"] : null;
}
