import { entryRows } from "./directory.js";
import { icon } from "./icons.js";
import { readTagged } from "./live.js";
import { renderedFrame } from "./markdown.js";
import { visiting } from "./organization.js";
import { overviewNotice } from "./sentences/writtenoverview.js";
import { base } from "./state.js";
import { secondaryButton } from "./ui/actions.js";
import { fileDocument, tree } from "./ui/code.js";
import { card, cardNote, noticeWith } from "./ui/containers.js";

// writtenOverview is what the home of ctx's repository opens on where main has no README (pages/repo/index.js): the
// overview that Cobranch wrote of its code, or, without one, main's files, as read holds them (lib/directory.js
// readDirectory), under a notice that says which. It follows the overview, and changes in place: one that is the same
// stays as it is, under what the notice says since.
export async function writtenOverview(ctx, read) {
  const { path, follow } = ctx, address = path + "/written-overview";
  let { overview, tag } = await readOverview(ctx.org, address);
  let notice = noticeOf(ctx, read, overview), body = bodyOf(ctx, read, overview);
  const el = card({}, notice, body);
  const changed = (now) => {
    const next = noticeOf(ctx, read, now);
    notice.replaceWith(next);
    notice = next;
    if (now.html !== overview.html) {
      const nextBody = bodyOf(ctx, read, now);
      body.replaceWith(nextBody);
      body = nextBody;
    }
    overview = now;
    return true;
  };
  follow(address, tag, changed);
  return el;
}

// readOverview reads the overview and its ETag. A visitor reads none, and one that can't be read is left out, as one that
// an installation can't write: the files are there all the same.
async function readOverview(org, address) {
  const none = { overview: { state: "unavailable" }, tag: null };
  if (visiting(org)) return none;
  return readTagged(address).then(({ data, tag }) => ({ overview: data, tag }), () => none);
}

function noticeOf({ org, orgCan }, read, overview) {
  const { title, text, byCobranch, toModels } = overviewNotice(overview, { orgName: org.name, main: read.directory.commitSHA, manages: orgCan("org.manage") });
  return noticeWith(byCobranch ? { tone: "ai", title, text } : { tone: "neutral", lead: icon("info"), title, text },
    toModels ? secondaryButton(toModels, { size: "s", href: base + org.slug + "/settings/models", "data-nav": "" }) : null);
}

function bodyOf({ at }, read, { html }) {
  if (html !== undefined) return fileDocument(renderedFrame(html), { leading: true });
  return read.directory.entries.length ? tree(entryRows(at, "main", read)) : cardNote("main holds no files yet.");
}
