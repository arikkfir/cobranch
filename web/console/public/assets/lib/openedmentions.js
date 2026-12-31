import { api } from "./api.js";
import { me } from "./state.js";

// The mentions that the viewer opened (docs/cobranch/designs/mentions.mdx, "Telling who was mentioned"): Today lists a
// message that mentions them until it was on their screen, wherever the Console shows it.

// told are the messages, each at the version it had, that the API was told of since the page loaded: a message draws again
// with each change to its thread.
const told = new Set();

// openMention tells the API that the viewer opened the mention of theirs in message m of the organization org, a slug, once
// their name in el, the drawn message, shows, or el itself where isLinked says that the page's address names the message. It
// tells nothing of a message that neither mentions them nor is linked.
export function openMention(org, m, el, isLinked) {
  const version = m.id + "/" + m.version, shows = me && (isLinked ? el : el.querySelector(`.mention[data-id="${me.id}"]`));
  if (!shows || told.has(version)) return;
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    seen.disconnect();
    if (told.has(version)) return;
    told.add(version);
    // A mention that couldn't be opened stays on Today, and the message tries again the next time it draws.
    api("PUT", "/orgs/" + org + "/mentions/" + m.id + "/opened").catch(() => told.delete(version));
  });
  seen.observe(shows);
}
