// What the form of a webhook (lib/webhooks.js) makes of what it holds, apart from the page that draws it: the branches and
// issues it watches as its fields write them, the webhooks that a header may copy from, and the body it sends. What the
// settings say of a webhook is in lib/sentences/webhooks.js.
import { isKnown } from "./sentences/webhooks.js";

// wantedEvents are the events a webhook's form sends: the kinds checked, and those of the webhook's own the Console
// doesn't list yet, which it has no box for and so keeps.
export const wantedEvents = (checked, current = []) => [...checked, ...current.filter((kind) => !isKnown(kind))];

// listed are the words of a comma-separated field, each trimmed, without the empty ones. A word in double quotes may
// hold commas, as a branch's name may, and doubles each quote of its own.
function listed(text) {
  const words = [];
  let word = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') {
      word += c;
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) {
      words.push(word);
      word = "";
    } else word += c;
  }
  words.push(word);
  return words.map((w) => w.trim()).filter(Boolean);
}

// branchField is the branches a webhook watches as its Branches field shows them: comma-separated, with a name that
// holds a comma or a double quote in double quotes and its own quotes doubled, so the field reads back as the same
// names.
export const branchField = (branches) => branches.map((name) => (/[,"]/.test(name) ? '"' + name.replaceAll('"', '""') + '"' : name)).join(", ");

// watchedIssues are the issue numbers a webhook's Issues field lists, comma-separated, each with or without its #. A
// word that is not a number is refused unsent.
export function watchedIssues(text) {
  return listed(text).map((word) => {
    const digits = word.replace(/^#/, "");
    if (!/^[1-9][0-9]*$/.test(digits)) throw Object.assign(new Error("Issues are numbers, such as 12 or 31. “" + word + "” is not one."), { status: 400 });
    return Number(digits);
  });
}

// copyLabel is how a webhook reads where a header copies from it: its receiver's host and the last two parts of its
// path, which tell two Claude routines' API triggers apart.
export function copyLabel(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const parts = parsed.pathname.split("/").filter(Boolean);
  return parsed.host + (parts.length > 2 ? "/…/" + parts.slice(-2).join("/") : parts.map((part) => "/" + part).join(""));
}

// copySources are the webhooks of a page that a header may copy from: those with headers, but the one being changed,
// whose ID is exceptID.
export const copySources = (webhooks, exceptID) => webhooks.filter((w) => w.id !== exceptID && w.headerNames.length);

// webhookBody is the body that adds or changes a webhook, from its form's fields: its receiver's URL, the events
// checked, how its posts carry them, its headers as [name, value, fromWebhookID] rows, and its Branches and Issues
// fields as typed. A header without a value goes by its name alone, which keeps the value the webhook has sealed for
// it; one with fromWebhookID copies the value of the header of the same name of that webhook. The lists go as the form
// shows them, so emptied ones clear. A webhook that wants no event is refused unsent.
export function webhookBody(url, events, bodyFormat, headers, branches = "", issues = "") {
  if (!events.length) throw Object.assign(new Error("Choose at least one event."), { status: 400 });
  const header = ([name, value, fromWebhookID]) => (fromWebhookID ? { name: name.trim(), fromWebhookID } : value ? { name: name.trim(), value } : { name: name.trim() });
  return { url: url.trim(), events, bodyFormat, branches: listed(branches), issues: watchedIssues(issues), headers: headers.map(header) };
}
