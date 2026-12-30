import { api } from "./api.js";
import { keptText } from "./choice.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { visiting } from "./organization.js";
import { passwordMade } from "./sentences/repository.js";
import { base, config } from "./state.js";
import { link, secondaryButton, segmentedControl, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, failure, noticeWith, statusSentence, well } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";
import { copyButton, copyField } from "./ui/forms.js";

export { cloneURL };

// How a repository's code reaches a machine and comes back from it: the addresses to clone it from, and its first push.

// cloneURL is the repository's address at the Git server of serverURL, over HTTPS or over SSH.
const cloneURL = (serverURL, org, repo) => serverURL + "/" + org.slug + "/" + repo.slug + ".git";
// settingsLink is words that lead to a part of the viewer's own settings: their tokens, or their SSH keys.
const settingsLink = (words, part) => link(words, base + "settings/" + part, { inSentence: true, "data-nav": "" });
// What a viewer reads where the installation's Git server has no address, or where they may not push.
const noAddress = "This installation's Git server has no address yet, so its repositories can't be cloned. Its operator gives it one.";
const noPush = "You may read this repository, but not push to it.";

// cloneWays are what the heading's Clone button opens: the command that clones the repository, over HTTPS or over SSH, the
// one its viewer picked last in this browser, over how Git signs in there. A visitor, who has no account to sign in with,
// gets the command alone. An installation that names no Git server says it has nothing to clone yet.
export function cloneWays(org, repo, push) {
  const isVisitor = visiting(org);
  const ways = [
    config.gitURL ? { value: "https", words: "HTTPS", serverURL: config.gitURL, signsIn: () => passwordMaker(org, repo, push) } : null,
    config.gitSSHURL ? { value: "ssh", words: "SSH", serverURL: config.gitSSHURL, signsIn: keyNote } : null,
  ].filter(Boolean).slice(0, isVisitor ? 1 : 2);
  if (!ways.length) return h("p", { class: "muted-paragraph" }, noAddress);
  const picked = keptText("cobranch.clone"), way = ways.find(({ value }) => value === picked.value()) ?? ways[0];
  const shown = h("div", { class: "clone-way" });
  const show = ({ words, serverURL, signsIn }) => shown.replaceChildren(copyField("git clone " + cloneURL(serverURL, org, repo), { size: "s", name: "Clone over " + words }), ...(isVisitor ? [] : [signsIn()]));
  show(way);
  return [ways.length > 1 ? h("div", {}, segmentedControl("Clone over", ways, way.value, (value) => {
    picked.set(value);
    show(ways.find((one) => one.value === value));
  }, { size: "s" })) : null, shown, push || isVisitor ? null : h("p", { class: "caption" }, noPush)];
}

// passwordMaker offers a password for Git over HTTPS that works for this repository alone, for an hour, one that pushes
// too for who may, and shows the one it made, which nothing shows again.
function passwordMaker(org, repo, push) {
  const failed = failure();
  const make = (access) => async (e) => {
    const button = e.currentTarget;
    showBusy(button);
    try {
      const { password, expiresAt } = await api("POST", `/orgs/${org.slug}/repos/${repo.slug}/git-credentials`, { access });
      const field = copyField(password, { size: "s", name: "Password" });
      el.replaceChildren(field, h("p", { class: "caption" }, passwordMade(access, expiresAt)));
      field.querySelector("button").focus(); // the button that had the focus is gone
    } catch (err) {
      failed.fail(err);
      showReady(button);
    }
  };
  const el = h("div", { class: "clone-password" }, h("p", { class: "caption" }, "Git asks for a password, with any username."),
    h("div", { class: "clone-password-kinds" }, secondaryButton("Make one that lasts an hour", { onclick: make("read") }), push ? secondaryButton("One that pushes too", { onclick: make("write") }) : null), failed.el);
  return el;
}

// keyNote says which keys Git signs in with over SSH, and leads who has none to add one.
function keyNote() {
  const el = h("p", { class: "caption" }, "Git signs in with the ", settingsLink("keys on your account", "ssh-keys"), ".");
  api("GET", "/me/ssh-keys").then(({ sshKeys }) => {
    if (!sshKeys.length) el.replaceChildren("Git signs in with a key, and your account has none yet. ", settingsLink("Add a key", "ssh-keys"), ".");
  }, () => {}); // the line holds for whoever has keys, and the page it leads to says the rest
  return el;
}

// firstPush is what a repository shows whose main has no commits yet, on its home and its Files: the way every branch
// goes from its push to main, and the commands that make the first push, for who has code already and for who starts
// from nothing, over how Git signs in. A viewer who may not push gets no commands, and says so; neither does anyone
// while the Git server has no address.
export function firstPush(org, repo, push) {
  const serverURL = config.gitURL || config.gitSSHURL;
  const stops = [
    { state: "now", glyph: "git-branch", says: "Next", word: "Push", note: "It makes main" },
    { state: "next", glyph: "list-checks", word: "Checks", note: "From cobranch.yaml" },
    { state: "next", glyph: "eye", word: "Preview", note: "The branch, running" },
    { state: "next", glyph: "user", word: "Review", note: "People and agents" },
    { state: "next", glyph: "list-ordered", word: "Queue", note: "One at a time" },
    { state: "next", glyph: "rocket", word: "main", note: "And live" },
  ];
  const sentence = [statusSentence("neutral", "git-branch", [h("code", {}, "main"), " has no commits yet."], push ? "Push it to start its history." : "Its history starts with the first push."),
    card({}, cardBody(lineOfStops("What a push goes through", stops)))];
  if (!push || !serverURL) return [...sentence, noticeWith({ tone: "neutral", text: push ? noAddress : noPush, lead: icon("info") })];
  const url = cloneURL(serverURL, org, repo);
  const way = (title, ...commands) => {
    const lines = commands.join("\n"), shown = well(lines, { code: true });
    return card({ title }, cardBody([shown, h("div", {}, copyButton(lines, shown))]));
  };
  const signsIn = !config.gitURL ? ["Git signs in with the ", settingsLink("keys on your account", "ssh-keys"), "."]
    : ["Git asks for a password over HTTPS: a ", settingsLink("personal token", "tokens"), ".", config.gitSSHURL ? [" Or add an SSH ", settingsLink("key to your account", "ssh-keys"), " once, and clone over SSH."] : null];
  return [...sentence, h("div", { class: "first-push-ways" },
    way("You have code already", "git remote add origin " + url, "git branch -M main", "git push -u origin main"),
    way("You start from nothing", "git clone " + url, `cd ${repo.slug} && git commit --allow-empty -m "chore: start"`, "git push -u origin main")),
  noticeWith({ tone: "neutral", text: signsIn, lead: icon("key-round") })];
}
