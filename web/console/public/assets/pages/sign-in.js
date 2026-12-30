import { showArrival, startStep } from "../lib/arrival.js";
import { keptText } from "../lib/choice.js";
import { h } from "../lib/dom.js";
import { unlessLeft } from "../lib/router.js";
import { config, shownAddress } from "../lib/state.js";
import { secondaryButton, showBusy } from "../lib/ui/actions.js";
import { notice, panelButtons, panelNote, panelOr, wayIn, waysIn } from "../lib/ui/containers.js";
import { personAvatar } from "../lib/ui/people.js";
import { pill } from "../lib/ui/status.js";

// What a failed sign-in's error code means, by the code the Auth server sent us back with.
const signInErrors = {
  provider: "The identity provider didn't sign you in. Try again.",
  flow: "The sign-in took too long, or began in another browser. Try again.",
  refused: "This installation doesn't let you sign up. Ask its operator for an invitation.",
  email_taken: "Another account already holds your email, through a different identity provider. Sign in with that one.",
  unknown_provider: "That identity provider isn't set up here.",
  internal: "Something went wrong on our side. Try again in a moment.",
};

// returnPath is the Console's page a sign-in from this one returns to. Drawn in place of a page that takes signing in, it
// is that page. At /sign-in it is the page a visitor was reading, which its Sign in button names (lib/layout.js), when
// it is one of the Console's paths, or else its home. The Auth server keeps only such a path, too.
const returnPath = (params) => {
  const shown = shownAddress();
  if (shown.split(/[/?#]/)[1] !== "sign-in") return shown;
  const path = params.get("return") || "/";
  return path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\") ? path : "/";
};

// signInHref is where a sign-in starts, at the Auth server: with who, a provider or a demo user, and back, its return.
const signInHref = (who, back) => config.authURL + "/sign-in?" + new URLSearchParams({ ...who, return: back });

// showSignIn draws the sign-in page, which returns to the page its address names: the identity providers, first the one
// that this browser signed in through last time, until that one fails, and the demo users where demo data is on.
export async function showSignIn() {
  const params = new URLSearchParams(location.search);
  const back = returnPath(params);
  const error = params.get("error");
  const lastProvider = keptText("cobranch.sign-in-provider");
  if (error) lastProvider.set("");
  const { providers, seeded, isDown } = await unlessLeft(readWays());
  const isLast = (p) => p.id === lastProvider.value();
  const says = providers.some(isLast) ? { title: "Welcome back", text: "Sign in the way you did last time." } : { title: "Sign in to Cobranch", text: "Where people and agents work on the same branches." };
  const through = (p) => wayIn({ lead: p.name, name: "Continue with " + p.name, end: isLast(p) ? pill("last time", { tone: "success" }) : null, href: signInHref({ provider: p.id }, back), onclick: () => lastProvider.set(p.id) });
  const as = (user) => wayIn({ lead: personAvatar(user.displayName, { size: 24 }), name: user.displayName, end: h("code", {}, user.subject), href: signInHref({ user: user.subject }, back) });
  showArrival("sign-in", { ...says, tab: "Sign in" },
    error ? notice("danger", null, signInErrors[error] || signInErrors.internal) : null,
    isDown ? unanswered() : null,
    !isDown && !providers.length && !seeded.length ? notice("warning", "Sign-in isn't set up yet", ["This installation lists no identity provider. Its operator adds one to the chart's ", h("code", {}, "auth.providers"), "."]) : null,
    providers.length ? [waysIn(providers.toSorted((a, b) => isLast(b) - isLast(a)).map(through)), seeded.length ? panelOr() : panelNote("New here? Sign in the same way. Where sign-up is open, that makes your account.")] : null,
    seeded.length ? [h("p", { class: "muted-paragraph" }, "Demo data is on: sign in as one of its users."), waysIn(seeded.map(as))] : null);
}

// readWays reads who one may sign in through here, providers, and as, seeded: nobody where nothing is set up, nor while the
// Auth server doesn't answer, or something else answers in its place, which isDown says.
async function readWays() {
  if (!config.authURL) return { providers: [], seeded: [] };
  const answer = await fetch(config.authURL + "/providers", { headers: { Accept: "application/json" } }).then((r) => r.ok ? r.json() : null).catch(() => null);
  return Array.isArray(answer?.providers) && Array.isArray(answer.seeded) ? answer : { providers: [], seeded: [], isDown: true };
}

// unanswered says that the Auth server doesn't answer, over a button that asks it again.
function unanswered() {
  const button = secondaryButton("Try again", { size: "l", onclick: () => {
    showBusy(button);
    showSignIn().then(startStep);
  } });
  return [notice("warning", "Sign-in isn't answering", "Try again in a moment."), panelButtons(button)];
}
