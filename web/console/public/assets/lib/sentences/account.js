// What the viewer's own settings say of what acts as them (pages/settings/): their tokens, their SSH keys, the apps they
// connected, who sees their artifacts, and the browsers they are signed in from.

import { appHost, onThisComputer } from "../consent.js";
import { andList, fromNow, onDay, sinceDay } from "../format.js";

const day = 864e5;

// inThirdPerson is a permission as people read it, as what a token that has it does: "Push and create branches" is "pushes and
// creates branches".
const verb = (word) => word + (/(?:s|sh|ch|x)$/.test(word) ? "es" : "s");
const inThirdPerson = (label) => label.replace(/^\w+/, (word) => verb(word.toLowerCase())).replace(/(?<= and )(?:approve|create|delete|edit)\b/, verb);

// shownDeeds is how many things that a token does its row names before it counts the rest.
const shownDeeds = 3;

// tokenDeeds says what token does, given labels, every permission that a role gives as people read it, in one clause: those it
// holds beside them, such as to manage the installation, by their IDs and never only counted, what it reads together, then the
// rest.
export function tokenDeeds(token, labels) {
  const held = labels.filter((p) => token.permissions.includes(p.id)), beside = token.permissions.filter((id) => !labels.some((p) => p.id === id));
  const holds = beside.length ? ["holds " + andList(beside)] : [];
  if (held.length === labels.length) return [...holds, "everything that your roles let you do"].join(", and ");
  const isRead = (p) => p.label.startsWith("Read "), reads = held.filter(isRead).map((p) => p.label.slice("Read ".length));
  const others = held.filter((p) => !isRead(p) && !(p.id === "org.view" && token.permissions.includes("org.read"))).map((p) => inThirdPerson(p.label));
  const named = [...(reads.length ? ["reads " + andList(reads.slice(0, shownDeeds))] : []), ...others].slice(0, shownDeeds);
  const restCount = Math.max(0, reads.length - shownDeeds) + others.length + (reads.length ? 1 : 0) - named.length;
  return [...holds, ...named, ...(restCount ? ["and " + restCount + " more"] : [])].join(", ") || "nothing";
}

// lastUsed says when something was last used, by what tells it.
const lastUsed = (thing) => (thing.lastUsedAt ? "used " + fromNow(thing.lastUsedAt) : "never used");

// tokenWords is what a token's row says under its name, and tokenRevoked what revoking it stops.
export const tokenWords = (token, labels) => [tokenDeeds(token, labels), "its last four are " + token.hint, lastUsed(token)].join(" · ");
export const tokenRevoked = (token) => "Whatever uses it stops working at once. " + (token.lastUsedAt ? "It was last used " + fromNow(token.lastUsedAt) : "It was never used") + ". This can’t be undone.";

// daysLeft is how many days a token has left, the last of them begun, and 0 once it ended.
const daysLeft = (token) => Math.max(0, Math.ceil((new Date(token.expiresAt) - Date.now()) / day));

// endsSoon is whether a token ends within a week, and hasEnded whether it did already. endWords says when it does, or did.
export const hasEnded = (token) => !daysLeft(token);
export const endsSoon = (token) => !hasEnded(token) && daysLeft(token) <= 7;
export const endWords = (token) => (hasEnded(token) ? "ended " + onDay(token.expiresAt) : daysLeft(token) === 1 ? "ends within a day" : endsSoon(token) ? "ends in " + daysLeft(token) + " days" : "ends " + sinceDay(token.expiresAt));

// endTone is how a token's end stands: danger once it came, or on its last day, a warning within a week, and nothing before.
export const endTone = (token) => (daysLeft(token) <= 1 ? "danger" : endsSoon(token) ? "warning" : null);

// keyKind is the algorithm of an SSH key, by the first word of its line: ED25519, ECDSA or RSA, and whether it is on a security
// key.
export function keyKind({ publicKey }) {
  const [type] = publicKey.split(" "), kind = /ed25519|ecdsa|rsa/.exec(type)?.[0].toUpperCase() ?? type;
  return kind + (type.startsWith("sk-") ? " on a security key" : "");
}

// keyWords is what an SSH key's row says under its name. Its fingerprint's two ends tell it from another.
export const keyWords = (key) => [keyKind(key), key.fingerprint.length > 20 ? key.fingerprint.slice(0, 13) + "…" + key.fingerprint.slice(-4) : key.fingerprint, "since " + sinceDay(key.createdAt)].join(" · ");
export const keyUsed = (key) => (key.lastUsedAt ? "Used " + fromNow(key.lastUsedAt) : "Never used");

// appWords is what a connected app's row says under its name: where it is from, what it does and where, and since when. orgNames
// are the viewer's organizations' names by their ID.
const appDeeds = { administer: "reads, writes and runs the installation,", write: "reads and writes", read: "only reads," };
export function appWords(connected, orgNames) {
  const ids = connected.organizationIDs, names = ids?.map((id) => orgNames.get(id)).filter(Boolean);
  const reach = !ids ? "every organization of yours" : names.length === ids.length ? andList(names) : ids.length + (ids.length === 1 ? " organization" : " organizations");
  return [appHost(connected.app.id) + (onThisComputer(connected.redirectURI) ? ", on this computer" : ""), appDeeds[connected.access] + " in " + reach, "since " + sinceDay(connected.createdAt)].join(" · ");
}
export const appActed = (connected) => (connected.lastUsedAt ? "Acted " + fromNow(connected.lastUsedAt) : "Hasn’t acted yet");

// granteeWords says how the viewer knows somebody who sees their artifacts: the agent of an organization, or the organizations
// both are in, orgs, none of which is left once one of the two has left.
export const granteeWords = (kind, orgs) => (!orgs.length ? "In no organization of yours any more" : (kind === "agent" ? "An agent of " : "In ") + andList(orgs.map((org) => org.name)));

// browsers and systems are what a browser may call itself by, the first that fits being what it is: most name others too.
const browsers = [[/\bEdg/, "Edge"], [/\bOPR\//, "Opera"], [/\b(?:Firefox|FxiOS)\//, "Firefox"], [/\b(?:Headless)?(?:Chrome|CriOS)\//, "Chrome"], [/\bSafari\//, "Safari"]];
const systems = [[/\biPhone\b/, "iPhone"], [/\biPad\b/, "iPad"], [/\bAndroid\b/, "Android"], [/\bWindows\b/, "Windows"], [/\bMac OS X\b/, "macOS"], [/\bCrOS\b/, "ChromeOS"], [/\bLinux\b/, "Linux"]];
const named = (names, userAgent) => names.find(([pattern]) => pattern.test(userAgent))?.[1];

// browserName is the browser of a session, on what it runs, and isPhone whether that is a phone.
export function browserName({ userAgent }) {
  const browser = named(browsers, userAgent) ?? "A browser", system = named(systems, userAgent);
  return browser + (system ? " on " + system : "");
}
export const isPhone = ({ userAgent }) => /\biPhone\b|\bAndroid\b.*\bMobile\b/.test(userAgent);

// sessionWords is what a session's row says under its browser: where it was seen last, and when it began and ends.
export const sessionWords = (session) => ["From " + session.ip, "signed in " + onDay(session.createdAt), "ends by itself " + onDay(session.expiresAt)].join(" · ");
export const sessionSeen = (session) => "Seen " + fromNow(session.lastSeenAt);
