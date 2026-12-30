// An organization's month so far, for what the island's menus say of it: how many members it has, and what its agents
// spent. A menu that says either reads it as it opens, at most once a minute, and the Agents page as it draws.

import { api } from "./api.js";
import { readStore } from "./reads.js";

// months holds each organization's month as read last, by its slug.
const months = readStore(60000);

// monthOf is org's month as read last ({ members, totals }, as the API's overview has them), or undefined before that, and
// readMonth reads it, in the browser's time zone, and answers once it did or failed to. With again it reads one
// that is less than a minute old too.
export const monthOf = (org) => months.entry(org.slug)?.value;
export const readMonth = (org, again = false) => months.read(org.slug, () => api("GET", "/orgs/" + org.slug + "/overview?" + new URLSearchParams({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone })), again);
