// The agents of an organization, whom its pages tell from people, name and describe (lib/state.js agents). This is
// their one reader. They stay current two ways: a page of the organization reads them again before it draws
// (lib/organization.js), one request a move, and the sidebar's Agents, which lists them, reads them again whenever they
// change while a page shows, with the request it holds for them anyway.

import { readTagged } from "./live.js";
import { setAgents } from "./state.js";

// freshMillis is how long, in milliseconds, what readAgents read answers for who asks next.
const freshMillis = 60000;
// latestRead is the newest read of an organization's agents, unless it failed: its path in the API, when it started and
// the promise of its answer.
let latestRead = null;

// readAgents answers the agents of org and the list a part that shows them follows, its path in the API and the ETag of
// what was read ({ agents, follow }), and keeps them for the other modules (setAgents). Without again it takes a read
// that started less than a minute ago, the one in flight included.
export async function readAgents(org, again = false) {
  const path = "/orgs/" + org.slug + "/agents";
  if (again || latestRead?.path !== path || Date.now() - latestRead.at >= freshMillis) latestRead = { path, at: Date.now(), answer: readTagged(path) };
  const read = latestRead;
  try {
    const { data, tag } = await read.answer;
    if (read === latestRead) setAgents(org, data.agents);
    return { agents: data.agents, follow: [path, tag] };
  } catch (err) {
    if (read === latestRead) latestRead = null;
    throw err;
  }
}
