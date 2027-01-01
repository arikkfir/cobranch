// The dialog that adds a mirror to a repository (Figma "Settings", Mirrors), from its settings: where the remote is, how
// Cobranch signs in to it, what it does with what someone else writes there, whether GitHub runs its workflows and who reads it. A mirror on GitHub goes through
// GitHub's own page and back (lib/github.js, pages/connect.js).

import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { continueOnGitHub, mirrorConnection } from "./github.js";
import { render } from "./router.js";
import { notice } from "./ui/containers.js";
import { fieldRow, formField, option, optionsField, radio, select, textArea, textField } from "./ui/forms.js";

// oneOf is a Form field of choices of which one is picked, each its value, its words and what it means, the first picked:
// el, and value, the one that is.
function oneOf(label, name, choices, onchange) {
  const radios = choices.map(([value], i) => radio({ name, value, checked: !i, onchange }));
  return { el: optionsField(label, radios.map((one, i) => option(one, choices[i][1], choices[i][2])), null, { role: "radiogroup" }), value: () => radios.find((one) => one.checked).value };
}

// addMirror asks for a mirror of repo, whose API path is path, and adds it. Its secret is one of those that the viewer may
// list, the repository's and the organization's. An SSH remote also takes the host key that it must present. Only a viewer who
// may publish the repository says who reads the remote: anyone else's is private, and the API refuses that of a GitHub
// repository that is public, which would publish this one.
export async function addMirror({ org, repo, path, publishes }) {
  const secretsAt = (at) => api("GET", at + "/secrets").then((d) => d.secrets, (err) => { if (err.status === 403) return []; throw err; });
  const [own, shared] = await Promise.all([secretsAt(path), secretsAt("/orgs/" + org.slug)]), namesOf = (secrets) => secrets.map((s) => [s.id, s.name]);
  const address = textField({ name: "url", type: "url", size: "l", code: true, required: true, maxlength: 2000, placeholder: "https://git.example.com/acme/website.git", pattern: "(https|ssh)://.+", title: "An https:// or ssh:// address.", oninput: () => aim() });
  const username = textField({ name: "username", size: "l", code: true, maxlength: 100, placeholder: "git" });
  const secret = select([["", "Pick a secret"], { label: "This repository’s", choices: namesOf(own) }, { label: org.name + "’s", choices: namesOf(shared) }], { name: "secretID", size: "l", required: true });
  const hostKey = textArea({ name: "sshHostKey", size: "l", code: true, rows: 3, placeholder: "ssh-ed25519 AAAA…" });
  const secretLabel = h("span", {}, "Token");
  const signIn = fieldRow([formField("Username", username), formField(secretLabel, secret)], "A secret of this repository or of " + org.name + ". Of the mirrors, this one alone is let to read it.");
  const hostKeyField = formField("Host key", hostKey, "The public key the host must present, as ssh-keyscan prints it, without the host’s name.");
  const onDrift = oneOf("When someone else writes there", "onDrift", [["repair", "Put it back at once"], ["pause", "Pause, and wait for someone here to look"]]);
  const readers = oneOf("Who reads it", "visibility", [["private", "Only those its host lets in"], ["public", "Anyone: it publishes this repository", "It syncs only while a check of the whole history is clean, and Cobranch starts one."]]);
  const actions = oneOf("GitHub Actions", "actionsEnabled", [["false", "Off"], ["true", "On: its workflows run on GitHub", "With the secrets GitHub keeps for it, for any branch pushed here."]]);
  const github = githubChoice(path, address, () => aim());
  const isSSH = () => address.value.startsWith("ssh://");
  const aim = () => {
    const throughApp = github.aim();
    signIn.hidden = throughApp;
    actions.el.hidden = !throughApp;
    secret.required = !throughApp;
    hostKeyField.hidden = throughApp || !isSSH();
    hostKey.required = !throughApp && isSSH();
    secretLabel.textContent = isSSH() ? "Private key" : "Token";
  };
  aim();
  openDialog({ title: "New mirror", action: github.action,
    body: [formField("Address", address, "An https:// or ssh:// address, without a password in it. It becomes an exact copy: what it holds that this repository doesn’t is deleted."),
      github.field, signIn, hostKeyField, onDrift.el, actions.el, publishes ? readers.el : null, github.notice],
    submit: async () => {
      const mirror = { url: address.value, visibility: publishes ? readers.value() : "private", onDrift: onDrift.value() };
      if (await github.asked()) return continueOnGitHub({ org: { slug: org.slug, name: org.name }, slug: repo.slug }, { ...mirror, actionsEnabled: actions.value() === "true" });
      return api("POST", path + "/mirrors", { ...mirror, username: username.value || undefined, secretID: secret.value, sshHostKey: isSSH() ? hostKey.value.trim() : undefined }).then(render);
    } });
}

// githubChoice asks how the repository at path would mirror to the remote that address holds, a moment after it changes, and
// holds the parts of the dialog that follow the answer: field, how Cobranch signs in, for a remote on GitHub that the
// installation's App may mirror; notice, that GitHub asks first; and action, the words of the dialog's button. aim draws them
// and answers whether the mirror goes through the App; asked does once it has the answer for the address as it is, as when
// someone adds the mirror before it came; and changed hears of each new answer and pick.
function githubChoice(path, address, changed) {
  let connection = null, connectionURL = ""; // how the repository would mirror, and to which remote
  let askCount = 0, timer = 0; // askCount numbers the asks, so that only the last one's answer counts
  const means = oneOf("How Cobranch signs in", "means", [["app", "With Cobranch’s GitHub App", "No token to paste, and GitHub refuses everyone else’s pushes."],
    ["token", "With a token, as on any Git host", "Cobranch can’t keep it read-only then."]], () => changed());
  const title = h("span"), about = h("span"), action = h("span"), note = notice("info", title, about);
  const ask = async () => {
    const number = ++askCount, url = address.value;
    const answer = address.validity.valid ? await mirrorConnection(path, url).catch(() => null) : null;
    if (number !== askCount) return;
    [connection, connectionURL] = [answer, url];
    changed();
  };
  address.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(ask, 300);
  });
  const aim = () => {
    const isOnGitHub = connection?.host === "github", throughApp = isOnGitHub && means.value() === "app";
    means.el.hidden = !isOnGitHub;
    note.hidden = !throughApp;
    action.textContent = throughApp ? "Continue on GitHub" : "Add mirror";
    if (!throughApp) return false;
    title.textContent = connection.installed ? "Installed on GitHub already" : "GitHub asks first";
    about.textContent = connection.installed ? "Confirm there that you administer " + connection.repository + ". GitHub then sends you back, and the mirror is added."
      : "Install Cobranch’s App on " + connection.repository + " there. GitHub checks that you administer it, then sends you back, and the mirror is added.";
    return true;
  };
  const asked = async () => {
    if (connectionURL !== address.value) {
      clearTimeout(timer);
      await ask();
    }
    return aim();
  };
  return { field: means.el, notice: note, action, aim, asked };
}
