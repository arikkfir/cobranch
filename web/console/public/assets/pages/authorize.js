import { showArrival, startStep } from "../lib/arrival.js";
import { answerOf, appHost, cantAsk, managesInstallation, onThisComputer, sendsTo } from "../lib/consent.js";
import { h } from "../lib/dom.js";
import { replaceKeeping } from "../lib/keepstate.js";
import { unlessLeft } from "../lib/router.js";
import { base, config, me, orgs } from "../lib/state.js";
import { inverseButton, primaryButton, secondaryButton, showBusy, showReady } from "../lib/ui/actions.js";
import { appAndPerson, fact, factsOf, failure, notice, panelButtons, panelForm, panelNote, well } from "../lib/ui/containers.js";
import { option, optionsField, radio } from "../lib/ui/forms.js";
import { personAvatar } from "../lib/ui/people.js";
import { showSignIn } from "./sign-in.js";

// The consent page (Figma "Letting an app in"): where the Auth server sends a person whom an app, such as Claude, asks to
// act as, with the request's token, /authorize/<token>. It names the app, where it is from and where it sends them back
// to, and asks what it may do, read only or read and write, or, to an administrator, run the installation too, and where,
// in all their organizations or only those they pick, which an app that runs the installation never is; their answer goes
// to the Auth server, which sends them back to the app. A request the Auth server couldn't put to them comes as
// /authorize?error=<code>&client=<its client ID>, and the page says why ("Cobranch can't ask"). A signed-out viewer signs
// in first, and comes back here.

// showAuthorize draws the consent page for the route's parts after /authorize.
export async function showAuthorize(rest) {
  const params = new URLSearchParams(location.search);
  const token = rest[0];
  if (params.get("error") || !token) return showCantAsk(params.get("error") || "expired", params.get("client"));
  if (!me) return showSignIn();
  let read;
  try {
    read = await unlessLeft(fetch(config.authURL + "/authorizations/" + encodeURIComponent(token), { credentials: "include", headers: { Accept: "application/json" } }));
  } catch {
    return showCantAsk("internal");
  }
  if (read.status === 401) return showSignIn();
  if (read.status === 404) return showCantAsk("expired");
  if (!read.ok) return showCantAsk("internal");
  showConsent(token, await unlessLeft(read.json()));
}

// showCantAsk says why Cobranch can't ask the viewer about an app, by the Auth server's code.
function showCantAsk(code, clientID) {
  showArrival("app", { title: "Cobranch can't ask you about this app", text: cantAsk(code, clientID) }, panelButtons(secondaryButton("Go to Cobranch", { size: "l", href: base, "data-nav": "" })));
}

// showConsent asks the viewer about the request the token names: the app, and what it may do where.
function showConsent(token, request) {
  const name = request.client.name;
  const error = failure();
  const picked = new Set();
  const picks = h("div", { class: "consent-picks", role: "group", "aria-label": "Organizations it may act in" });
  const deny = secondaryButton("Not now", { size: "l" });
  const allow = primaryButton("Allow", { size: "l" });
  const form = panelForm({ onsubmit: (e) => e.preventDefault() },
    optionsField("What it may do", [option(radio({ name: "access", value: "read", checked: true }), "Read only", "Reads what you may read: code, branches, issues, conversation and runs."),
      option(radio({ name: "access", value: "write" }), "Read and write", "Does what you may do, in the organizations below. Never manages your tokens, keys or apps."),
      managesInstallation(me) ? option(radio({ name: "access", value: "administer" }), "Read, write and run the installation",
        "Also runs the installation through the Back-office's tools, as you may: its organizations, users, settings and sign-in. Always in all your organizations.") : null], null, { role: "radiogroup" }),
    optionsField("Where", [option(radio({ name: "where", value: "all", checked: true }), "All your organizations", "Including those you join later."),
      option(radio({ name: "where", value: "picked" }), "Only the ones I pick"), picks], null, { role: "radiogroup" }));
  const value = (field) => form.querySelector("input[name=" + field + "]:checked").value;
  // An app that may act only in organizations the viewer picks waits for one; an app that runs the installation acts in
  // all of them.
  const pickOnly = form.querySelector("input[value=picked]");
  const update = () => {
    pickOnly.disabled = orgs.length === 0 || value("access") === "administer";
    if (pickOnly.disabled && pickOnly.checked) form.querySelector("input[value=all]").checked = true;
    picks.hidden = value("where") !== "picked";
    allow.disabled = !picks.hidden && picked.size === 0;
  };
  // Each organization is a button that stays on, inked, once it is picked.
  const showPicks = () => {
    replaceKeeping(picks, orgs.map((o) => (picked.has(o.id) ? inverseButton : secondaryButton)(o.name, { glyph: picked.has(o.id) ? "check" : null, "aria-pressed": String(picked.has(o.id)), "data-key": o.id, onclick: () => {
      if (!picked.delete(o.id)) picked.add(o.id);
      showPicks();
    } })));
    update();
  };
  form.addEventListener("change", update);
  showPicks();
  const send = async (allowed) => {
    showBusy(allowed ? allow : deny);
    (allowed ? deny : allow).disabled = true;
    error.el.hidden = true;
    const next = await answer(token, answerOf(allowed, value("access"), value("where") === "picked" ? picked : null));
    if (next.redirectURL) return location.assign(next.redirectURL);
    if (next.status === 401 || next.status === 404) {
      await (next.status === 401 ? showSignIn() : showCantAsk("expired"));
      return startStep();
    }
    error.fail(next);
    showReady(allowed ? allow : deny);
    deny.disabled = false;
    update();
  };
  deny.addEventListener("click", () => send(false));
  allow.addEventListener("click", () => send(true));
  showArrival("app", { lead: appAndPerson(personAvatar(me.displayName, { size: 40 })), centred: true, title: name + " wants to act as you", text: "If you allow it, " + name + " uses Cobranch as you, within what you choose below." },
    well(factsOf(fact("App", name), fact("From", appHost(request.client.id)), fact("Sends you to", sendsTo(request.redirectURI)), fact("As", [personAvatar(me.displayName), me.displayName]),
      me.emails && me.emails.length ? fact("Email", me.emails[0].email) : null)),
    onThisComputer(request.redirectURI) ? notice("warning", null, name + " gets your approval on this computer. Allow it only if you started it here just now.") : null,
    form, error.el, panelButtons(allow, deny), panelNote("You can end its access at any time in your account, under Connected apps.", { centred: true }));
}

// answer posts the viewer's answer to the Auth server, and answers where their browser goes next, or why it didn't
// take the answer: its status and a message to show.
async function answer(token, body) {
  try {
    const r = await fetch(config.authURL + "/authorizations/" + encodeURIComponent(token), {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body),
    });
    const answered = await r.json().catch(() => ({}));
    if (r.ok && answered.redirectURL) return { redirectURL: answered.redirectURL };
    return { status: r.status, message: answered.message || "Cobranch couldn't record your answer. Try again." };
  } catch {
    return { status: 0, message: "Cobranch couldn't reach its sign-in. Try again in a moment." };
  }
}
