import { h } from "./dom.js";
import { icon } from "./icons.js";
import { base, config } from "./state.js";
import { link } from "./ui/actions.js";
import { card, cardBody, noticeWith, statusSentence, well } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";
import { copyButton, copyField, groupField } from "./ui/forms.js";

export { cloneURL };

// How a repository's code reaches a machine and comes back from it: the addresses to clone it from, and its first push.

// cloneURL is the repository's address at the Git server of serverURL, over HTTPS or over SSH.
const cloneURL = (serverURL, org, repo) => serverURL + "/" + org.slug + "/" + repo.slug + ".git";
// settingsLink is words that lead to a part of the viewer's own settings: their tokens, or their SSH keys.
const settingsLink = (words, part) => link(words, base + "settings/" + part, { inSentence: true, "data-nav": "" });
// What a viewer reads where the installation's Git server has no address, or where they may not push.
const noAddress = "This installation's Git server has no address yet, so its repositories can't be cloned. Its operator gives it one.";
const noPush = "You may read this repository, but not push to it.";

// cloneWays are what the heading's Clone button opens: the repository's URLs over HTTPS and over SSH, each to copy, over
// how it signs in. An installation that names no Git server says it has nothing to clone yet.
export function cloneWays(org, repo, push) {
  const way = (protocol, serverURL, help) => groupField("Clone over " + protocol, copyField(cloneURL(serverURL, org, repo), { size: "s" }), help);
  if (!config.gitURL && !config.gitSSHURL) return h("p", { class: "muted-paragraph" }, noAddress);
  return [config.gitURL ? way("HTTPS", config.gitURL, ["Sign in with a ", settingsLink("personal token", "tokens"), " as the password."]) : null,
    config.gitSSHURL ? way("SSH", config.gitSSHURL, ["Sign in with the ", settingsLink("keys on your account", "ssh-keys"), "."]) : null,
    push ? null : h("p", { class: "caption" }, noPush)];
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
