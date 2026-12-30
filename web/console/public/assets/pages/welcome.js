import { api } from "../lib/api.js";
import { showArrival, startStep } from "../lib/arrival.js";
import { keptText } from "../lib/choice.js";
import { h } from "../lib/dom.js";
import { signOut } from "../lib/layout.js";
import { readOrganizations } from "../lib/orgs.js";
import { go, unlessLeft } from "../lib/router.js";
import { opening } from "../lib/sentences/words.js";
import { base, me, orgs, setMe } from "../lib/state.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "../lib/ui/actions.js";
import { failure, invitation, invitations, panelButtons, panelForm, panelNote, panelOr, panelSection, panelViewer } from "../lib/ui/containers.js";
import { formField, showHelp, showValue, textField } from "../lib/ui/forms.js";
import { personAvatar } from "../lib/ui/people.js";
import { usernameField } from "../lib/usernames.js";
import { suggestedUsername } from "../lib/usernamedata.js";

// The first organization, for whoever belongs to none: they keep or change the username that sign-up gave them, and then
// accept an invitation, start an organization or ask to join one. For whoever belongs to some it is /new, another
// organization, and /invitations, where an invitation's email leads, with the invitation's ID in its fragment.

// keptUsername holds the ID of the last user who kept or picked their username in this browser, so that it asks them once.
const keptUsername = () => keptText("cobranch.username-kept-by");

// showWelcome draws the step that the viewer is at.
export async function showWelcome() {
  if (!orgs.length && keptUsername().value() !== me.id) return showUsername();
  await showOrganization();
}

// viewer is the foot of each step's panel, who is signed in and the ways out of it.
const viewer = () => panelViewer(personAvatar(me.displayName), me.displayName, ghostButton("Your settings", { href: base + "settings", "data-nav": "" }), ghostButton("Sign out", { onclick: signOut }));

// attempt runs work, what a press on button began, with button busy meanwhile, and has error, a failure, say why it failed.
async function attempt(button, error, work) {
  error.el.hidden = true;
  showBusy(button);
  try {
    await work();
  } catch (err) {
    error.fail(err);
  }
  showReady(button);
}

// submitted is what a form does when it is submitted by button: work, as attempt runs it.
const submitted = (button, error, work) => (e) => { e.preventDefault(); attempt(button, error, work); };

// showUsername asks the viewer to keep the username that sign-up made of their email or to pick another, checked as they
// type it.
function showUsername() {
  const username = usernameField({ size: "l", code: true, value: me.username, own: me.username, ownHelp: me.username + " is yours.", note: "You can change it later in Account." });
  const error = failure();
  const button = primaryButton("Continue", { size: "l", type: "submit" });
  const save = async () => {
    if (!(await username.check())) return;
    const picked = username.input.value.trim();
    if (picked.toLowerCase() !== me.username) setMe(await api("PATCH", "/me", { username: picked }, { "Content-Type": "application/merge-patch+json", "If-Match": `"${me.version}"` }));
    keptUsername().set(me.id);
    await showOrganization();
    startStep();
  };
  showArrival("username", { title: "Pick your name here", text: "People and agents name you by it, as a required reviewer for one. We made one from your email: keep it or pick another." },
    panelForm({ onsubmit: submitted(button, error, save) }, username.el, error.el, panelButtons(button)),
    panelNote("Step 1 of 2. Next you join an organization, or start one."), viewer());
}

// showOrganization asks the viewer where they will work: what invited them, first the one that the address names, then a
// new organization, or, where they may not create one, the one they ask to join.
async function showOrganization() {
  const mayCreate = me.permissions.includes("orgs.create");
  const [invited, requests, created] = await unlessLeft(Promise.all([api("GET", "/me/invitations").then((d) => d.invitations), api("GET", "/me/join-requests").then((d) => d.joinRequests),
    mayCreate ? api("GET", "/me/usage").then((d) => d.organizations) : null]));
  const hasReachedLimit = mayCreate && created.limit > 0 && created.amount >= created.limit;
  const canStart = mayCreate && !hasReachedLimit;
  const belongs = orgs.length ? ["You belong to ", listed(orgs.map((o) => link(o.name, base + o.slug, { inSentence: true, "data-nav": "" }))), "."] : null;
  const limit = hasReachedLimit ? "You created " + created.amount + (created.amount === 1 ? " organization" : " organizations") + ", and a user may create at most " + created.limit + " here. An administrator can create more for you." : null;
  // The view has one primary action: to join what invited the viewer, or else to start an organization or to ask to join one.
  const button = invited.length ? secondaryButton : primaryButton;
  const says = { title: orgs.length ? "Another organization" : "Where will you work?", text: belongs || limit ? [belongs, belongs && limit ? " " : null, limit] : "An organization holds repositories, issues and agents." };
  const draw = () => showArrival("organization", says, ...parts);
  const ask = () => {
    showAsk(() => { draw(); startStep(); });
    startStep();
  };
  const parts = [
    invited.length ? waiting(invited) : null,
    requests.length ? panelNote(["You asked to join ", listed(requests.map((r) => h("strong", {}, r.orgName))), requests.length === 1 ? ". Its managers answer." : ". Their managers answer."], { waits: true }) : null,
    invited.length ? panelOr() : null,
    canStart ? newOrganization(button, created, ask) : panelSection("Ask to join one", {}, askToJoin(button)),
    orgs.length ? null : panelNote("Step 2 of 2. Asking to join sends its managers a request, and you wait for their yes."),
    viewer()];
  draw();
}

// listed joins things in a sentence: "a", "a and b", "a, b and c".
const listed = (things) => things.map((thing, i) => [i === 0 ? "" : i === things.length - 1 ? " and " : ", ", thing]);

// showAgain draws the step again as things are now, after an answer that keeps the viewer on it.
const showAgain = () => showOrganization().then(startStep);

// waiting are the invitations that wait for the viewer, invited, first the one that the address names, which an email's
// link does.
function waiting(invited) {
  const error = failure();
  const named = location.hash.slice(1);
  const rows = invited.toSorted((a, b) => (b.id === named) - (a.id === named)).map((inv, i) => {
    const answer = (verb, then) => ({ currentTarget }) => attempt(currentTarget, error, () => api("POST", "/me/invitations/" + inv.id + "/" + verb).then(then));
    return invitation(inv.orgName, (inv.invitedBy ? "By " + inv.invitedBy.displayName + ", as " : "As ") + (inv.roleName || "a member") + ", to " + inv.email + ", until " + new Date(inv.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric" }),
      (i ? secondaryButton : primaryButton)("Join", { "aria-label": "Join " + inv.orgName, onclick: answer("accept", open) }), secondaryButton("Decline", { "aria-label": "Decline " + inv.orgName, onclick: answer("decline", showAgain) }));
  });
  const orgCount = new Set(invited.map((inv) => inv.orgID)).size;
  return [invitations((orgCount === 1 ? invited[0].orgName : opening(orgCount, "organization")) + " invited you", rows), error.el];
}

// newOrganization asks for the name and the address of an organization that the viewer starts, its button built by button,
// with how many of those they may create they did, created; ask is what Ask to join another does. The address follows the
// name until the viewer writes one.
function newOrganization(button, created, ask) {
  const name = textField({ size: "l", name: "name", placeholder: "Acme", required: true, autofocus: orgs.length ? true : null });
  const slug = textField({ size: "l", name: "slug", code: true, placeholder: "acme", required: true, pattern: "[a-z0-9]+(-[a-z0-9]+)*", title: "Lower case letters and digits, joined by single hyphens.", minlength: 2, maxlength: 39, autocapitalize: "none", spellcheck: false });
  const rules = "2 to 39 lowercase letters, digits and hyphens.";
  const address = formField("Address", slug, rules);
  const showAddress = () => showHelp(address, slug.value ? "It will be at " + location.host + base + slug.value + "." : rules);
  let isOwnSlug = false;
  name.addEventListener("input", () => { if (!isOwnSlug) { showValue(slug, suggestedUsername(name.value)); isOwnSlug = false; } });
  slug.addEventListener("input", () => { isOwnSlug = slug.value !== ""; showAddress(); });
  const error = failure();
  const start = button("Start it", { size: "l", type: "submit" });
  return panelSection("Start one of your own", { meta: created.limit > 0 ? "You created " + created.amount + " of " + created.limit : null, onsubmit: submitted(start, error, () => api("POST", "/orgs", { slug: slug.value, name: name.value }).then(open)) },
    formField("Name", name), address, error.el, panelButtons(start, secondaryButton("Ask to join another", { size: "l", onclick: ask })));
}

// showAsk asks the viewer which organization they ask to join, in place of the step, which back draws again.
function showAsk(back) {
  showArrival("organization", { title: "Ask to join", text: "Its managers get your request and answer it." }, askToJoin(primaryButton, secondaryButton("Back", { size: "l", onclick: back })), viewer());
}

// askToJoin is the form that asks to join an organization, its button built by button, before other, another, if any.
function askToJoin(button, other = null) {
  const slug = textField({ size: "l", name: "slug", code: true, placeholder: "acme", required: true, autofocus: other ? true : null, autocapitalize: "none", spellcheck: false });
  const note = textField({ size: "l", name: "note", maxlength: 500 });
  const error = failure();
  const ask = button("Ask to join", { size: "l", type: "submit" });
  return panelForm({ onsubmit: submitted(ask, error, () => api("POST", "/orgs/" + encodeURIComponent(slug.value.trim()) + "/join-requests", { note: note.value }).then(showAgain)) },
    formField("Its address", slug, "What follows " + location.host + base + " on its pages."), formField("A word for its managers", note, "They may read it. You can leave it out."), error.el, panelButtons(ask, other));
}

// open reads the viewer's organizations again and opens org, which they just joined or started.
async function open(org) {
  await readOrganizations();
  go("/" + org.slug);
}
