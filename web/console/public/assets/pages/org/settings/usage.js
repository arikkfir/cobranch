import { h } from "../../../lib/dom.js";
import { size } from "../../../lib/format.js";
import { icon } from "../../../lib/icons.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { base } from "../../../lib/state.js";
import { emptyState } from "../../../lib/ui/containers.js";
import { meter, shareMeter } from "../../../lib/ui/data.js";

export const tab = { label: "Usage", order: 70 };
export const view = "organization.usage";
export default ({ org, main }) => showUsage(org, main);

// bytes is a size in binary units, as limits are written: 1 GiB, 2.5 MiB.
const bytes = (n) => size(n).replace(".0 ", " ");

// sectionHeader is a section's title over the line on what it holds.
const sectionHeader = (title, description) => h("header", { class: "section-header" },
  h("div", { class: "section-header-text" }, h("h2", { class: "section-header-title" }, title), h("p", { class: "section-header-description" }, description)));

// limitRow is one limit's row: a Meter of what is used against the limit; a limit of 0 caps nothing.
const limitRow = (label, { amount, limit }, format) => h("div", { class: "card-row" },
  limit ? meter(label, format(amount), " of " + format(limit), amount / limit) : meter(label, format(amount), ", without a limit"));

// showUsage is what the organization takes of what its limits cap, for anyone who reads it, and the Git data of each
// repository the viewer reads, largest first, with its share of the organization's; it follows them while it shows.
async function showUsage(org, main) {
  const path = "/orgs/" + org.slug + "/usage";
  const { data: usage, tag } = await readTagged(path);
  const list = [...usage.byRepository].sort((a, b) => b.gitDataBytes - a.gitDataBytes || a.slug.localeCompare(b.slug));
  const unread = usage.repositories.amount - list.length;
  const whole = usage.gitData.amount;
  const row = (r) => {
    const share = whole ? r.gitDataBytes / whole : 0;
    return h("tr", {},
      h("td", {}, h("a", { class: "cell-person cell-mono", href: base + org.slug + "/" + r.slug, "data-nav": "" }, icon("folder-git-2"), r.slug)),
      h("td", { class: "cell-number" }, bytes(r.gitDataBytes)),
      h("td", {}, shareMeter("Share of " + r.slug, share, Math.round(share * 100) + "%")));
  };
  main.replaceChildren(
    sectionHeader("Limits", "What the organization uses against the limits this installation sets."),
    h("section", { class: "card" }, limitRow("Repositories", usage.repositories, String), limitRow("Git data", usage.gitData, bytes),
      limitRow("Run artifacts", usage.runArtifacts, bytes), limitRow("Artifact storage", usage.artifacts, bytes)),
    sectionHeader("Git data per repository", "Each repository's packs as the object store keeps them, and its share of the organization's."),
    list.length ? h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", {}, "Repository"), h("th", { class: "cell-number" }, "Total"), h("th", {}, "Share"))), h("tbody", {}, list.map(row)))
      : h("div", { class: "card" }, emptyState("folder-git-2", "No repositories yet", "Their Git data shows here once there are some.")),
    unread > 0 ? h("p", { class: "usage-unread" }, (unread === 1 ? "1 repository you can't read counts" : unread + " repositories you can't read count") + " toward these too.") : "");
  const drawn = main.firstElementChild;
  const still = () => drawn.isConnected;
  followLists([[path, tag]], still, () => drawAgain(() => showUsage(org, main), still));
}
