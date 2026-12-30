// What a repository whose main has no README.md says in its place: of the overview that Cobranch wrote of its code, or of
// why there is none (docs/cobranch/designs/written-overviews.mdx).

import { fromNow, shortSHA } from "../format.js";
import { providerName } from "../modeldata.js";

// failureWords are why the provider's model wrote nothing, by the API's reason.
const failureWords = {
  key_missing: (provider) => provider + "’s key is gone",
  key_refused: (provider) => provider + " refused the key",
  provider_failed: (provider) => provider + " gave no answer",
  answer_unusable: (provider) => provider + "’s answer can’t be shown",
};
const failed = ({ failedAt, reason, provider }) => fromNow(failedAt) + ": " + failureWords[reason](providerName(provider)) + ".";

// missingWords are what a viewer who manages the organization can do for an overview, by the state it is in: the text, and
// the words of the button that leads to the organization's models.
const missingWords = {
  no_model: (orgName) => ["Cobranch can write an overview from the code, once " + orgName + " has a model for it.", "Choose a model"],
  off: (orgName) => ["Cobranch can write an overview from the code. " + orgName + " turned that off.", "Open Models"],
  failed: (orgName, failure) => ["Cobranch couldn’t write an overview " + failed(failure) + " It tries again by itself.", "Open Models"],
};

// overviewNotice is what the notice over the overview, or over main's files without one, says: its title and text;
// byCobranch, for what Cobranch wrote or is writing; and toModels, the words of the button that leads to the
// organization's models. overview is the API's, main the commit main is at, and manages says that the viewer may change
// the models: only they read what is missing, since nobody else can do something about it.
export function overviewNotice(overview, { orgName, main, manages }) {
  const { state, text, commit, writtenAt, failure } = overview;
  if (text !== undefined) {
    const rest = failure ? "A newer one failed " + failed(failure) : state === "failed" ? "A newer one failed, and Cobranch tries again by itself." : "It follows the code, until a README.md takes its place.";
    return { title: "Cobranch wrote this overview", text: "By a model, from the code at " + shortSHA(commit) + ", " + fromNow(writtenAt) + ". " + rest, byCobranch: true, toModels: failure ? "Open Models" : null };
  }
  if (state === "writing") {
    return { title: "Cobranch is writing an overview", text: "From the code at " + shortSHA(main) + ", because there is no README.md. It takes a minute or two, and appears here by itself.", byCobranch: true };
  }
  const known = manages && (state !== "failed" || failure) ? missingWords[state]?.(orgName, failure) : null;
  const [words, toModels] = known ?? ["Once main has one, the repository opens on it.", null];
  return { title: "There is no README.md", text: words, toModels };
}
