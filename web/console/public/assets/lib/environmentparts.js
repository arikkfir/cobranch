// What runs in an environment, as the parts of its page (lib/environmentpage.js) and of its branch's: its objects, its Helm
// releases, and what the last delivery published or applied beside them.

import { openNotes } from "./environment.js";
import { healths, healthWord, releaseWord } from "./facts.js";
import { capitalized, whenExactly } from "./format.js";
import { objectAmount, releaseAmount } from "./sentences/environmentpage.js";
import { ghostButton } from "./ui/actions.js";
import { part } from "./ui/data.js";
import { statusWord } from "./ui/status.js";

// objectGlyphs are the icons of the kinds of objects that run something.
const objectGlyphs = { Deployment: "server", StatefulSet: "server", DaemonSet: "server", ReplicaSet: "server", Pod: "server", Job: "clock", CronJob: "clock" };
// rootParts are the kinds of roots that leave no object: what each is, its icon, and what the last delivery did with it.
const rootParts = { image: { glyph: "container", kind: "Image", did: "Copied" }, terraform: { glyph: "cloud", kind: "Terraform root", did: "Applied" }, bucket: { glyph: "folder", kind: "Files", did: "Published" } };

// ailing are the healths of what isn't well, the worst first.
const ailing = ["degraded", "missing", "progressing"];

// environmentParts are the Parts of e: objects, what isn't well first and then what runs, releases, its Helm releases, and
// roots, those of held, the delivery whose commit it holds.
export function environmentParts(at, e, { objects, releases, held, roots }) {
  const rank = (o) => (ailing.includes(o.health) ? ailing.indexOf(o.health) : objectGlyphs[o.kind] ? ailing.length : ailing.length + 1);
  const sorted = objects.toSorted((a, b) => rank(a) - rank(b)), quiet = sorted.findIndex((o) => rank(o) > ailing.length);
  const ofObjects = sorted.map(objectPart), others = quiet < 0 ? [] : ofObjects.splice(quiet);
  return [...ofObjects, ...releases.map(releasePart), ...roots.filter((r) => rootParts[r.kind] && r.state === "succeeded").map((r) => rootPart(at, e, held, r)), ...others];
}

const objectPart = (o) => part({ glyph: objectGlyphs[o.kind] || "file-text", name: o.name, kind: o.kind, why: o.health !== "healthy" && o.message ? o.message : null, amount: objectAmount(o), standing: healthWord(o.health),
  title: [(o.namespace ? o.namespace + "/" : "") + o.name, o.createdAt ? "created " + whenExactly(o.createdAt) : null].filter(Boolean).join(", ") });

const releasePart = (r) => part({ glyph: "box", name: r.name, kind: "Helm release", amount: releaseAmount(r), standing: r.status ? releaseWord(r.status) : statusWord(...healths.unknown),
  mark: r.notes ? ghostButton("Notes", { size: "xs", title: "Read the notes of " + r.name + "\u2019s chart", onclick: () => openNotes(r) }) : null, title: r.namespace + "/" + r.name });

const rootPart = (at, e, held, r) => part({ glyph: rootParts[r.kind].glyph, name: r.name, href: at.delivery(e.id, held.number) + "?" + new URLSearchParams({ root: r.name }), kind: rootParts[r.kind].kind,
  standing: statusWord("success", "circle-check", rootParts[r.kind].did), title: capitalized(rootParts[r.kind].did.toLowerCase()) + " by delivery #" + held.number });
