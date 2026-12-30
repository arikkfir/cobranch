// The words of an issue as they are written, its subject line and its description, in a dialog whose Preview shows them as the
// issue's page will: in New issue (lib/newissue.js), and in Edit, which this opens (Figma "Editing it").

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { descriptionView } from "./issue.js";
import { takeFiles } from "./issuefiles.js";
import { mentionMenu } from "./mentionmenu.js";
import { subjectLine } from "./subjectline.js";
import { segmentedControl } from "./ui/actions.js";
import { notice, noValue } from "./ui/containers.js";
import { draftSubject, draftSubjectShown, draftText, draftWords } from "./ui/overlay.js";

// textHints say, in the place of a description nobody has written, what one holds.
const textHints = { issue: "Why it matters and to whom, and what shows that it is done.", epic: "What the work is for, and when it is done. Its issues say how, one by one." };

// draftOf are the words of an issue, or an epic, of org, as they are written, from title and description, those it has: el, in
// which they are written, views, which shows them as its page will, subject and text, the text boxes, and focus, which shows
// the boxes and gives the focus to the first that is empty, or to the text. isWritten is whether they changed, and
// requireSubject refuses those without a subject line. identifier names the issue to the API as it renders the text, and takes
// readies the text's box, as to take files.
export function draftOf(org, { kind, identifier = "new", title = "", description = "", takes = (box) => box }) {
  const text = draftText({ name: "description", maxlength: 65536, "aria-label": "Description", placeholder: textHints[kind] + " Markdown, or MDX when it uses Cobranch’s components." });
  const subject = draftSubject({ name: "title", required: true, maxlength: 200, autofocus: "", "aria-label": "Subject line", placeholder: "Subject line", next: () => text.focus() });
  [subject.value, text.value] = [title, description];
  const written = draftWords(subject, markCode(mentionMenu(takes(text)))), preview = descriptionPreview(org, identifier), shown = draftWords();
  const show = (isPreview) => {
    written.hidden = isPreview;
    shown.hidden = !isPreview;
    if (!isPreview) return (subject.value.trim() ? text : subject).focus();
    shown.replaceChildren(draftSubjectShown(subject.value.trim() ? subjectLine(subject.value, "large") : noValue("No subject line yet")), preview.el);
    preview.show(text.value);
  };
  const views = segmentedControl("View", [{ value: "write", words: "Write" }, { value: "preview", words: "Preview" }], "write", (view) => show(view === "preview"), { size: "s", repeatable: true });
  shown.hidden = true;
  const focus = () => {
    if (written.hidden) views.querySelector('[value="write"]').click();
    else show(false);
  };
  return { el: h("div", {}, written, shown), views, subject, text, focus, isWritten: () => subject.value.trim() !== title.trim() || text.value.trim() !== description.trim(), requireSubject: () => {
    if (subject.value.trim()) return;
    focus();
    throw new Error("Write the subject line of the " + kind + ".");
  } };
}

// descriptionPreview is a draft of an issue's description as the issue's page will show it once saved: el, and
// show(draft), which has the API render draft, and shows the latest answer only. The issue is identifier, "new" for one not
// yet filed.
function descriptionPreview(org, identifier) {
  const el = h("div", { class: "issue-description" });
  let asked = 0;
  const show = (draft) => {
    const mine = ++asked;
    el.replaceChildren(h("p", { class: "caption" }, "Rendering…"));
    // An answer to an earlier draft draws nothing, so the browser doesn't render an MDX draft nobody will see.
    const latest = (draw) => (answer) => { if (mine === asked) el.replaceChildren(draw(answer)); };
    api("POST", "/orgs/" + org.slug + "/issues/preview", { description: draft }).then(
      latest((rendered) => descriptionView(org, { ...rendered, description: draft, identifier }, "Nothing to preview yet.")),
      latest((err) => notice("danger", "This draft can’t be previewed", err.message)));
  };
  return { el, show };
}

// whileStill has nothing in el, the dialog, take a press or a key while act runs, and gives the focus back to what had it
// if act fails.
export async function whileStill(el, act) {
  const parts = [el.querySelector(".dialog-header"), el.querySelector("form"), el.querySelector(".draft-agent")].filter(Boolean), focused = document.activeElement;
  parts.forEach((part) => { part.inert = true; });
  try {
    return await act();
  } catch (err) {
    parts.forEach((part) => { part.inert = false; });
    focused.focus();
    throw err;
  }
}

// editButton is build's button that edits the subject line and the description of page's issue, null for a viewer without
// issues.write.
export const editButton = (page, build) => (page.can("issues.write") ? build({ onclick: () => editIssue(page) }) : null);

// editIssue opens the dialog in which page's issue is written again (Figma "Editing it"). When someone changed the issue
// meanwhile, the dialog says so and keeps what was typed, which then takes the place of theirs, and the page under it shows
// theirs.
function editIssue({ org, issue, path, tag: shownTag, refresh, fail }) {
  const { kind, identifier, title, description } = issue, words = draftOf(org, { kind, identifier, title, description, takes: (text) => takeFiles(text, org, issue.number, fail) });
  let tag = shownTag;
  const save = () => api("PATCH", path, { title: words.subject.value.trim(), description: words.text.value }, { "Content-Type": "application/merge-patch+json", "If-Match": tag });
  const el = openDialog({ draft: true, title: "Edit " + identifier, tools: words.views, body: words.el, action: "Save",
    question: () => (words.isWritten() ? ["Discard your changes?", identifier + " stays as it is.", "Discard"] : null),
    submit: async () => {
      words.requireSubject();
      await whileStill(el, save).catch(async (err) => { throw err.status === 412 ? await overtaken() : err; });
      await refresh();
    } });
  const overtaken = async () => {
    tag = '"' + (await api("GET", path)).version + '"';
    refresh().catch(() => {}); // the warning says enough where theirs can't be read
    el.querySelector(".dialog-actions [type=submit]").replaceChildren("Save mine");
    return Object.assign(new Error("What you wrote is still here. Saving puts it in place of theirs, and Cancel shows theirs."), { title: "Someone changed it meanwhile", tone: "warning" });
  };
  el.querySelector("form").noValidate = true; // a missing subject line is said over the words
}
