import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { issueStatusGlyph, linkHow } from "./issues.js";
import { render } from "./router.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, segmentedControl, showBusy } from "./ui/actions.js";
import { listOf, listRow } from "./ui/containers.js";
import { formField, groupField, textField } from "./ui/forms.js";

// linkDialog (Branch · Link to an issue) lists the issues b works on, each with its verb, which picking the other one
// changes, and Unlink; and links b to another issue of the organization, by its key or number, as fixing it or as part
// of it. A link or a verb set here stands: b's name and description no longer change it.
export function linkDialog({ org, path, fail }, b) {
  const issuesPath = path + "/branches/" + encodeURIComponent(b.name) + "/issues/";
  const settle = (call) => call.then(() => { el.close(); render(); }, (err) => { el.close(); fail(err); });
  const unlink = (i) => (e) => { showBusy(e.currentTarget); settle(api("DELETE", issuesPath + i.number)); };
  const row = (i) => listRow({ lead: issueStatusGlyph(i.status), title: [i.identifier, " ", subjectLine(i.title)], meta: linkHow(i), wrapped: true }, verbChoice(i.verb, (verb) => settle(api("PUT", issuesPath + i.number, { verb }))), ghostButton("Unlink", { size: "xs", onclick: unlink(i) }));
  const now = b.issues && b.issues.length ? groupField("It works on", listOf(b.issues.map(row), { flush: true }), null, { class: "linked-issues" }) : null;
  const issue = textField({ name: "issue", required: true, placeholder: org.issueKey + "-42", pattern: "\\s*(?:[A-Za-z][A-Za-z0-9]*-)?\\d+\\s*", title: "Its key or its number, such as " + org.issueKey + "-42." });
  let verb = "fixes";
  const verbField = groupField("The branch", verbChoice(verb, (picked) => { verb = picked; }));
  const link = () => {
    const number = issue.validity.valid && /(\d+)\s*$/.exec(issue.value);
    if (!number) return Promise.reject(new Error("Name an issue by its key or number, such as " + org.issueKey + "-42."));
    return api("PUT", issuesPath + number[1], { verb }).then(render);
  };
  const another = h("div", { class: "link-another" }, formField("Issue", issue, "Its key or number. A branch links itself to each issue that its name or description names."), verbField);
  const el = openDialog({ title: "Link " + (b.number ? "#" + b.number : b.name) + " to an issue", action: "Link", body: [now, another], submit: link });
}

// verbChoice is a link's verb as a segmented control, Fixes or Part of, with current pressed; pressing the other one
// hands it to pick.
const verbChoice = (current, pick) => segmentedControl("The branch", [{ value: "fixes", words: "Fixes" }, { value: "part-of", words: "Part of" }], current, pick, { size: "s" });
