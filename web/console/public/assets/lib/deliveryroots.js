// The card of one of a delivery's roots (Figma "Report card"; lib/delivery.js): what became of it, in a sentence, the facts of its
// kind, and what was done to each of the things that it holds, an object, a resource, a tag or a file. What it says is in
// lib/sentences/deliveryroots.js.

import { h } from "./dom.js";
import { whenExactly } from "./format.js";
import { chartOf, notesLines } from "./releases.js";
import { rootName, rootSubject } from "./sentences/delivery.js";
import { bucketReport, helmReport, imageReport, kubernetesReport, otherReport, shortDigest, stoppedReport, terraformReport } from "./sentences/deliveryroots.js";
import { ghostButton } from "./ui/actions.js";
import { cardPart, fact, factsOf, reportCard, well } from "./ui/containers.js";
import { objectChange, objectChanges } from "./ui/data.js";
import { pill, statusWord } from "./ui/status.js";

// shownRowCount is how many of the things that a root changed its card lists before Show all, and quietRowCount how many of those that it
// left as they were it lists among them, without a button that shows them.
const shownRowCount = 8, quietRowCount = 1;

const glyphs = { terraform: "layers", kubernetes: "boxes", helm: "box", image: "container", bucket: "archive" };

// kinds are, for each kind of root, what became of root r of delivery d, given with, what the page read of the delivery and its
// environment e, and facts, those that its card says of it beside what it depends on. An object applied before roots applied
// apart names none, as the one root of a delivery that lists none.
const kinds = {
  image: { report: (d, r, roots, { image }) => imageReport(d, r, roots, image), facts: (r, { image }) => image && [fact("Source", image.source, { code: true }),
    image.sourceDigest ? fact("Digest", h("span", { title: image.sourceDigest }, shortDigest(image.sourceDigest)), { code: true }) : null] },
  bucket: { report: (d, r, roots, { bucket }) => bucketReport(d, r, roots, bucket), facts: (r, { bucket }) => bucket && [fact("Source", bucket.source, { code: true }),
    fact("Destination", (bucket.bucket ? bucket.bucket + " \u00b7 " : "") + bucket.destination, { code: true })] },
  terraform: { report: (d, r, roots, { terraform }) => terraformReport(d, r, roots, terraform), facts: () => null },
  kubernetes: { report: (d, r, roots, { objects }) => kubernetesReport(d, r, roots, objects), facts: (r, { e }) => e?.namespace && [fact("Namespace", e.namespace, { code: true })] },
  helm: { report: (d, r, roots, { objects }) => helmReport(d, r, roots, objects), facts: ({ release }) => release && [fact("Release", release.name, { code: true }), chartOf(release) ? fact("Chart", chartOf(release), { code: true }) : null,
    fact("Namespace", release.namespace, { code: true })] },
};
// otherKind is a kind that the Console doesn't list yet.
const otherKind = { report: otherReport, facts: () => null };

// rootCard is the card of root r of delivery d, whose roots are roots, to environment e. reports hold what the delivery's pods
// reported of its image, bucket and Terraform roots, and the objects that its environment holds. unfolded are the lists that the
// viewer asked for all of, by name, which stay so while the page draws again.
export function rootCard(d, r, roots, { e, reports, unfolded }) {
  const reported = (list) => (list || []).find((report) => report.name === r.name);
  const given = { e, image: reported(reports.image), bucket: reported(reports.bucket), terraform: reported(reports.terraform), objects: (reports.objects || []).filter((o) => (o.root || "*") === r.name) };
  const { report, facts } = kinds[r.kind] || otherKind, { says, about, mark: [tone, word], rows = [], quiet = [], outputs = [], notes } = { ...report(d, r, roots, given), ...stoppedReport(r) };
  const reportedAt = given[r.kind]?.reportedAt;
  return reportCard({ glyph: glyphs[r.kind] || "circle-dashed", name: rootSubject(r), says, about, mark: pill(word, { tone, title: reportedAt ? "Reported " + whenExactly(reportedAt) : null }),
    facts: [facts(r, given), r.dependsOn?.length ? fact("Depends on", r.dependsOn.join(", "), { code: true }) : null].flat().filter(Boolean) },
  changesPart(r, rows, quiet, unfolded), outputs.length ? cardPart("Outputs", outputsOf(outputs)) : null,
  notes ? cardPart("What the chart says, from its NOTES.txt", well(notesLines(notes).join("\n"), { code: true })) : null);
}

// changesPart are what root r changed, rows, its first eight until the viewer asks for all of them, and what it left as it was, quiet, once the
// viewer asks for it.
function changesPart(r, rows, quiet, unfolded) {
  if (!rows.length && !quiet.length) return null;
  const isWhole = (name) => unfolded.has(r.name + "/" + name), list = objectChanges("What " + rootName(r) + " holds", []);
  // folded is a button that shows the rest of a list, called name, in place of itself.
  const folded = (name, words, rest) => {
    const button = ghostButton(words, { size: "s", onclick: () => {
      unfolded.add(r.name + "/" + name);
      const last = list.childElementCount;
      draw();
      list.children[last]?.scrollIntoView?.({ block: "nearest" });
    } });
    return rest.length ? button : null;
  };
  const buttons = h("div", { class: "root-more" });
  const draw = () => {
    const shown = isWhole("changed") || rows.length <= shownRowCount + 1 ? rows : rows.slice(0, shownRowCount), isQuietShown = isWhole("same") || quiet.length <= quietRowCount || !rows.length && quiet.length <= shownRowCount;
    list.replaceChildren(...[...shown, ...(isQuietShown ? quiet : [])].map((row) => objectChange(rowOf(row))));
    const rest = [folded("changed", "Show all " + rows.length.toLocaleString(), rows.slice(shown.length)), folded("same", "Show " + quiet.length.toLocaleString() + " without a change", isQuietShown ? [] : quiet)].filter(Boolean);
    buttons.replaceChildren(...rest);
    buttons.hidden = !rest.length;
  };
  draw();
  return [list, buttons];
}
const rowOf = ({ rank, ...row }) => row; // rank orders rows, and is nothing that a Change says

// outputsOf are a Terraform root's outputs: each one's name, and its value or that it is sensitive.
const outputsOf = (outputs) => factsOf(...outputs.map((o) => (o.sensitive ? fact(o.name, statusWord("neutral", "lock", "Sensitive")) : fact(o.name, o.value || "\u2013", { code: true }))));
