import { api } from "../lib/api.js";
import { h } from "../lib/dom.js";
import { input } from "../lib/forms.js";
import { when } from "../lib/format.js";
import { showCard, signOut } from "../lib/layout.js";
import { readOrganizations } from "../lib/orgs.js";
import { go } from "../lib/router.js";
import { base, me, orgs, setMe } from "../lib/state.js";
import { usernameField } from "../lib/usernames.js";

// The welcome page: a user who belongs nowhere keeps or changes the username sign-up gave them, and creates, asks to
// join, or accepts an invitation. It is also /new.
export async function showWelcome() {
  const [invitations, requests] = await Promise.all([api("GET", "/me/invitations").then((d) => d.invitations), api("GET", "/me/join-requests").then((d) => d.joinRequests)]);
  const error = h("p", { class: "banner banner-danger banner-plain", hidden: true });
  const fail = (err) => { error.textContent = err.message; error.hidden = false; };
  const sections = [h("div", { class: "row" }, h("h2", { class: "section-header-title" }, "Welcome, " + me.displayName),
    h("div", {}, h("a", { class: "btn btn-sm", href: base + "settings", "data-nav": "" }, "Your settings"), " ", h("button", { class: "btn btn-sm", type: "button", onclick: signOut }, "Sign out"))), error];
  if (orgs.length) sections.push(h("p", { class: "muted-paragraph" }, "You belong to ", orgs.map((o, i) => [i ? ", " : "", h("a", { class: "link", href: base + o.slug, "data-nav": "" }, o.name)]), "."));
  else sections.push(usernameSection(fail));
  if (invitations.length) {
    sections.push(h("section", { class: "card card-body" }, h("h3", { class: "overline" }, "Invitations"), ...invitations.map((inv) => h("div", { class: "row" },
      h("div", {}, h("strong", {}, inv.orgName), h("p", { class: "muted-paragraph" }, "as " + (inv.roleName || "a member") + ", to " + inv.email + ", until " + when(inv.expiresAt))),
      h("div", {}, h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => api("POST", "/me/invitations/" + inv.id + "/accept").then(reloadTo).catch(fail) }, "Accept"), " ",
        h("button", { class: "btn btn-sm", type: "button", onclick: () => api("POST", "/me/invitations/" + inv.id + "/decline").then(() => showWelcome()).catch(fail) }, "Decline"))))));
  }
  if (me.permissions.includes("orgs.create")) sections.push(await createOrganization(fail));
  const joinSlug = input({ name: "slug", required: true, placeholder: "acme" });
  const note = input({ name: "note", placeholder: "A word for its managers (optional)", maxlength: 500 });
  sections.push(h("section", { class: "card card-body" }, h("h3", { class: "overline" }, "Ask to join"),
    h("form", { class: "welcome-form welcome-form-tall", onsubmit: (e) => { e.preventDefault(); api("POST", "/orgs/" + encodeURIComponent(joinSlug.value) + "/join-requests", { note: note.value }).then(() => showWelcome()).catch(fail); } },
      h("label", { class: "field" }, "Organization slug", joinSlug), h("label", { class: "field" }, "Note", note), h("div", {}, h("button", { class: "btn", type: "submit" }, "Ask to join"))),
    requests.length ? h("p", { class: "muted-paragraph" }, "Waiting: ", requests.map((r, i) => [i ? ", " : "", h("strong", {}, r.orgName)]), ".") : null));
  showCard(...sections);
}

// usernameSection asks a user who belongs nowhere yet, as one who just signed up, to keep the username sign-up made of
// their email or pick another, checked as they type it.
function usernameSection(fail) {
  const username = usernameField({ value: me.username, own: me.username, ownHelp: me.username + " is yours.", note: "You can change it later in Account." });
  const save = async () => {
    if (!(await username.check())) return;
    if (username.input.value.trim().toLowerCase() === me.username) return;
    setMe(await api("PATCH", "/me", { username: username.input.value.trim() }, { "Content-Type": "application/merge-patch+json", "If-Match": `"${me.version}"` }));
    await showWelcome();
  };
  return h("section", { class: "card card-body" }, h("h3", { class: "overline" }, "Choose your username"),
    h("p", { class: "muted-paragraph" }, "People and agents name you by it, as a required reviewer for one. We made one from your email: keep it or pick another."),
    h("form", { class: "welcome-form", onsubmit: (e) => { e.preventDefault(); save().catch(fail); } }, username.el, h("div", {}, h("button", { class: "btn btn-primary", type: "submit" }, "Save username"))));
}

// createOrganization is the form that creates an organization, with how many the viewer created against the most a
// user may create; once they reach it, the reason takes the button's place.
async function createOrganization(fail) {
  const orgUsage = (await api("GET", "/me/usage")).organizations;
  const count = (n) => n + (n === 1 ? " organization" : " organizations");
  const reached = orgUsage.limit > 0 && orgUsage.amount >= orgUsage.limit;
  const slug = input({ name: "slug", required: true, placeholder: "acme", pattern: "[a-z0-9]+(-[a-z0-9]+)*", minlength: 2, maxlength: 39, disabled: reached });
  const name = input({ name: "name", required: true, placeholder: "Acme", disabled: reached });
  const submit = reached
    ? h("p", { class: "caption" }, "You created " + count(orgUsage.amount) + ", and a user may create at most " + orgUsage.limit + " here. An administrator can create more for you.")
    : h("div", {}, h("button", { class: "btn btn-primary", type: "submit" }, "Create"));
  return h("section", { class: "card card-body" }, h("div", { class: "row" }, h("h3", { class: "overline" }, "Create an organization"),
    orgUsage.limit > 0 && !reached ? h("span", { class: "caption" }, "You created " + orgUsage.amount + " of " + count(orgUsage.limit)) : null),
    h("form", { class: "welcome-form welcome-form-tall", onsubmit: (e) => { e.preventDefault(); if (!reached) api("POST", "/orgs", { slug: slug.value, name: name.value }).then(reloadTo).catch(fail); } },
      h("label", { class: "field" }, "Name", name), h("label", { class: "field" }, "Slug", h("span", { class: "field-help" }, "Its URL: 2 to 39 lowercase letters, digits and hyphens."), slug), submit));
}

// reloadTo reloads the viewer's organizations and opens org.
async function reloadTo(org) {
  await readOrganizations();
  go("/" + org.slug);
}
