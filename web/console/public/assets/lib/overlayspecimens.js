// The family Overlays on /help/components (pages/help.js): each builder of lib/ui/overlay.js in each state that the
// section Overlays of Figma's Components page draws, under Figma's names and with its words, so that the two are held
// side by side, then some to open. A state that a page needs and Figma lacks is drawn there first, then here.

import { repositories } from "./dataspecimens.js";
import { ask, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { icon } from "./icons.js";
import { grid, section, states } from "./specimens.js";
import { issueStatuses } from "./statusicons.js";
import { iconButton, primaryButton, secondaryButton, segmentedControl, showBusy, valueButton } from "./ui/actions.js";
import { card } from "./ui/containers.js";
import { checkbox, copyField, formField, groupField, option, optionsField, searchField, select, swatches, textArea, textField } from "./ui/forms.js";
import { choicesButton, choicesValue, dialog, dialogAdd, dialogAddName, dialogNote, dialogRow, dialogRows, draftAgentButton, draftFact, draftFacts, draftSubject, draftText, draftWords, fileItem, filesMenu, fullSizeDialog, menu, menuButton, menuDivider, menuGroup, menuItem, menuNote,
  moreButton, popover, popoverButton, searchMenu, showDraftFact, showSaving, tooltip } from "./ui/overlay.js";
import { agentAvatar, personAvatar, unclaimedAvatar } from "./ui/people.js";
import { pill, statusIcon } from "./ui/status.js";

const why = "Why it can’t be taken now";
const item = (attrs) => menuItem("Menu item", { glyph: "layers", tail: "4", ...attrs });
const held = (state) => ({ "data-held": state });

// statusRows are the rows of a menu of one choice, assigneeRows those that pick someone, labels the choices of one of
// several, and branchRows the rows of a menu of things to do.
const statusRows = () => menuGroup("Status", ["todo", "in_progress", "delivered"].map((id) => menuItem(issueStatuses[id].word, { lead: statusIcon(issueStatuses[id].tone, issueStatuses[id].icon), checked: id === "in_progress" })));
const assigneeRows = () => [["Nobody", unclaimedAvatar()], ["Noa Levi", personAvatar("Noa Levi")], ["Builder", agentAvatar("Builder")]].map(([name, lead]) => menuItem(name, { lead, checked: name === "Builder" }));
const labels = [["Bug", "danger", true], ["Docs", "info", "mixed"], ["Feature", "success", false]];
const branchRows = (attrs) => [menuItem("Copy branch name", { glyph: "git-branch", ...attrs }), menuItem("Copy link", { glyph: "link" }), menuDivider(), menuItem("Delete issue", { glyph: "trash-2", danger: true })];
const statusButton = () => menuButton(valueButton("In progress", { size: "m", menu: true }), statusRows, { name: "Status" });
const openedButton = () => {
  const button = statusButton();
  button.setAttribute("aria-expanded", "true");
  return button;
};
const savingButton = () => {
  const button = statusButton();
  showSaving(button, "In review", new Promise(() => {}));
  return button;
};

// grouping are the fields that a Popover holds, and address the value that one gives to copy.
const grouping = () => [formField("Group by", select([["status", "Status"]], { size: "s" })), formField("Then by", select([["", "Nothing"]], { size: "s" }))];
const address = () => groupField("Clone website", copyField("https://cobranch.example/acme/website.git", { size: "s" }), "Over HTTPS, sign in with a personal token as the password.");

// drawn is a Dialog as it opens, on the page itself, where nothing closes it, and invitation what most of them ask.
const drawn = (el) => {
  el.classList.add("specimens-dialog");
  el.setAttribute("open", "");
  el.addEventListener("submit", (e) => e.preventDefault());
  el.addEventListener("close", () => el.setAttribute("open", ""));
  el.querySelector("[autofocus]")?.removeAttribute("autofocus");
  return el;
};
const invitation = () => ({ title: "Invite people", action: "Invite", body: [formField("Email", textField({ size: "l", type: "email", value: "nia@cobranch.example" })), formField("Role", select([["member", "Member"], ["guest", "Guest"]], { size: "l" }))] });
const refused = () => {
  const { el, refusal } = dialog(invitation());
  refusal.fail(new Error("nia@cobranch.example is a member already."));
  return drawn(el);
};
const busy = () => {
  const { el, button } = dialog(invitation());
  showBusy(button);
  return drawn(el);
};
const permissions = ["See the organization", "Read the organization", "Manage settings", "Manage members", "Manage roles and who holds them", "Manage API keys, agents and models", "Manage secrets", "Manage webhooks"];
const role = () => ({ title: "New role", action: "Define", body: [formField("Name", textField({ size: "l", value: "Release manager" })), optionsField("Organization", permissions.map((words) => option(checkbox({ checked: true }), words)))] });
const long = () => {
  const { el } = dialog(role());
  el.classList.add("specimens-long");
  return drawn(el);
};
const unnamed = () => {
  const { el, button } = dialog({ title: "Delete website?", action: "Delete repository", danger: true, body: [h("p", {}, "Its code, branches, issues and runs go with it. This can’t be undone."), formField("Type website to confirm", textField({ size: "l" }))] });
  button.disabled = true;
  return drawn(el);
};
const month = () => ({ title: "This month in numbers", wide: true, body: [h("p", {}, "What ran in each repository since December 1."),
  card({ title: "By repository", meta: "this month" }, repositories("By repository"))] });
// draft is a Dialog of something written in it, as it opens or with words and values in it.
const draft = (isWritten) => {
  const factOf = (name, value) => {
    const el = draftFact();
    showDraftFact(el, name, value);
    return el;
  };
  const values = isWritten ? [["Status", { lead: statusIcon(issueStatuses.todo.tone, issueStatuses.todo.icon), shown: "Todo" }], ["Size", { shown: "Size S" }], ["Assignee", { lead: agentAvatar("Builder"), shown: "Builder" }], ["Labels", { lead: icon("tag"), shown: [pill("bug", { tone: "danger" })], says: "bug" }]]
    : [["Status", { lead: statusIcon(issueStatuses.backlog.tone, issueStatuses.backlog.icon), shown: "Backlog" }], ["Size", { shown: "No size", isSet: false }], ["Assignee", { lead: icon("user"), shown: "Nobody yet", isSet: false }], ["Labels", { lead: icon("tag"), shown: "Labels", isSet: false }]];
  const subject = draftSubject({ name: "title", placeholder: "Subject line", "aria-label": "Subject line", next() {} }), text = draftText({ name: "description", placeholder: "Why it matters and to whom, and what shows that it is done.", "aria-label": "Description" });
  if (isWritten) [subject.value, text.value] = ["An archived branch is found by its number", "A link to a branch that was archived answers `not found`. Anyone following an old link from an issue hits it."];
  return drawn(dialog({ draft: true, title: "A new issue in Acme", tools: segmentedControl("View", [{ value: "write", words: "Write" }, { value: "preview", words: "Preview" }], "write", () => {}, { size: "s" }),
    body: [draftWords(subject, text), draftFacts("Properties", values.map(([name, value]) => factOf(name, value)))], other: isWritten ? null : draftAgentButton("Create and give to an agent"), action: "Create issue" }).el);
};
// listing is a Dialog that lists things, for who may add one and change them, or not.
const listed = [["bug", "danger", "Something does what it should not", 2], ["docs", "info", "What a page says", 1], ["later", "neutral", "", 0]];
const listing = (isManager) => drawn(dialog({ title: "Labels of Acme", body: [h("p", {}, "Three labels, shared by every repository. Click one to see its issues."),
  dialogRows("Labels", listed.map(([name, tone, words, count]) => dialogRow({ tag: pill(name, { tone }), words, aside: plural(count, "issue"), href: "#", more: isManager ? moreButton("More for " + name, branchRows) : null })))],
foot: isManager ? dialogAdd({ name: dialogAddName({ placeholder: "New label", "aria-label": "Name of a new label" }) }, swatches("listing-color", [["blue", "Blue", "info"], ["red", "Red", "danger"]], "blue", { role: "radiogroup", "aria-label": "Its colour" }), primaryButton("Add label", { size: "l", type: "submit" })) : null }).el);
const rotation = () => h("p", { class: "specimens-drawing" }, "Key secret A → Rotate → Successor secret B, while A works for an hour");

// Some to open: what they do is only to wait, or to be refused once.
const waited = () => new Promise((resolve) => setTimeout(resolve, 1500));
const roles = () => ["Owner", "Member", "Release manager"].map((name, i) => ({ id: name, name, checked: i === 1 }));
const invites = () => {
  let tries = 0;
  openDialog({ ...invitation(), submit: () => waited().then(() => { if (!tries++) throw new Error("nia@cobranch.example is a member already."); }) });
};

// overlaySpecimens are the family's sections on the page.
export const overlaySpecimens = () => [
  section("Menus", "A Menu is rows to do, to go to or to choose from, under the button that opens it: 260 wide at least and 320 at most, where a longer row is cut and says the whole in its tooltip. A Menu item is an action, a way to another page, or a choice, which its mark says is made. An icon leads it, in the tone of the status it names, or the avatar of whom it names, and a label’s Pill stands for its words; its tail says a count, a state or a shortcut. What can’t be undone is in danger and stands last, and one that can’t be taken now stays, and says why. The one whose page shows has a ground of its own. A click opens a menu, and so do Enter, Space, a touch and the arrows, which then move in it, as Home and End do; Escape closes it, and hands the focus back. A choice of one closes it. Choices of several keep it open and are saved as it closes, but for Escape, which saves nothing. The list that Go to file opens holds paths, and is 480 wide. A menu of many choices, such as an organization’s labels, is found in: its Search field has the focus, and the arrow down goes on to its rows. While a choice saves by itself, its button says what the value will be, with a loader in the chevron’s place, and doesn’t open.",
    [["Menu item", "menuItem() showChecked() lockItem()"], ["Menu heading", "menuGroup() menuHeading()"], ["Menu divider", "menuDivider()"], ["Menu note", "menuNote()"], ["Menu", "menu() searchMenu() filesMenu() fileItem()"], ["Menu button", "menuButton() moreButton() choicesButton() choicesValue() showSaving()"]],
    () => [grid(["Menu item", "Default", "Hover", "Pressed", "Focus", "Disabled"], [["Default", {}, true], ["Checked", { checked: true }, true], ["Mixed", { checked: "mixed", several: true }, false], ["Danger", { danger: true }, false]].map(([name, attrs, isLocked]) =>
      [name, ...[{}, held("hover"), held("pressed"), held("focus")].map((state) => item({ ...attrs, ...state })), isLocked ? item({ ...attrs, why }) : null])),
    states(["Actions", menu("ACME-2", branchRows(held("hover")))],
      ["Code", menu("Files beside rotate.go", [menuItem("grace", { glyph: "folder", href: "#", code: true }), menuItem("rotate.go", { glyph: "file-code", href: "#", code: true, "aria-current": "true" }), menuItem("theme", { glyph: "folder-git-2", code: true, why: "A submodule, which another repository holds" })])],
      ["Ways", menu("Your account", [menuGroup("Olivia Owner · olivia", [menuItem("Account", { glyph: "user", href: "#" }), menuItem("Members", { glyph: "users", href: "#", tail: "3", "aria-current": "page" })]), menuDivider(), menuItem("Sign out", { glyph: "log-out" })])],
      ["One choice", menu("Status", statusRows())],
      ["Someone", menu("Assignee", assigneeRows())],
      ["Several choices", menu("Labels", labels.map(([name, tone, checked]) => menuItem(pill(name, { tone }), { checked, several: true })).concat(menuNote("A line marks what only some of the 3 issues have. They are saved as the menu closes.")))],
      ["Last choice", menu("Roles", [menuItem("Owner", { checked: true, several: true, why: "A member keeps at least one role" }), menuItem("Release manager", { checked: false, several: true })])],
      ["Found by name", searchMenu("Labels", searchField("Find a label", () => {}, { value: "doc" }), [menuItem(pill("docs"), { role: "checkbox", checked: true }), menuDivider(), menuItem("New label “doc”", { glyph: "plus" })])],
      ["Nothing", menu("Agents", menuNote("No agent works here yet."))],
      ["Found by name, of a field", searchMenu("Repository", searchField("Find a repository", () => {}), ["cobranch", "docs"].map((name) => menuItem(name, { code: true, checked: name === "docs" })), { isOfField: true })],
      ["Go to file", filesMenu([[["docs/brand.mdx", [5, 6, 7, 8, 9]], ["web/brand/tokens.css", [4, 5, 6, 7, 8]], ["docs/cobranch/designs/branch-numbers.mdx", [7, 8, 9, 10, 14]]]
        .map(([path, positions], i) => fileItem(path, positions, { "aria-selected": String(i === 0) })), menuDivider(), menuNote("3 of 214 files · ↑↓ move · ↵ open · esc close")])],
      ["Button, closed", statusButton()], ["Button, open", h("div", { class: "specimens-opened" }, openedButton(), menu("Status", statusRows()))], ["Button, saving", savingButton()]),
    h("div", { class: "specimens-row" }, menuButton(secondaryButton("Open a menu", { menu: true }), branchRows), menuButton(secondaryButton("Open it on a hover too", { menu: true }), branchRows, { hover: true }), moreButton("More for ACME-2", branchRows),
      choicesButton(secondaryButton("Labels", { menu: true }), roles(), () => {}, { name: "Labels" }), choicesValue({ choices: roles(), empty: "No role", save: waited, keepOne: true, why: "A member keeps at least one role", "aria-label": "Roles: change them" }))]),
  section("Popovers and tooltips", "A Popover is what a button opens for what isn’t a list of rows: a few fields that change the page as they change, or a value to copy. What comes first in it has the focus, and Escape or a press outside closes it. A Tooltip names an icon button, says what a number means, or gives whole what is cut: whatever has a title shows one, 4 below it, once a mouse rests there or the keyboard reaches it. It stays while the pointer is on either, but takes no press, which goes to what it covers. Escape puts it away, and that of a menu’s row stands beside the menu. What someone must know is never said there alone.",
    [["Popover", "popover() popoverButton() openPopover()"], ["Tooltip", "tooltip()"]],
    () => [states(["Popover, fields", popover("Group", grouping())], ["Popover, a value", popover("Clone website", address())],
      ["Tooltip, short", tooltip("Tooltip")], ["Tooltip, long", tooltip("What a number means, or why a thing stands as it does, on as many lines as it takes: at most 320 wide.")]),
    h("div", { class: "specimens-row" }, popoverButton(secondaryButton("Open a popover", { menu: true }), grouping, { name: "Group" }), iconButton("copy", "Copy the SHA", { type: "outlined", size: 32 }), h("span", { class: "specimens-head" }, "Rest on the button, or reach it with Tab"))]),
  section("Dialogs", "A Dialog is a question or a few fields over the page, on the scrim: 520 wide, or 720 with a table or a log. Its title says what it does, and its button says it again, Cancel first and the action last. Its first field has the focus, or Cancel. Escape, the x and a press on the scrim close it. A refusal says why at its head, and everything typed stays. While its action runs, its button is busy. What puts an agent to work is in its violet. What can’t be undone is in danger, and asks for a name typed where much would go. One that only answers has a single button. One that shows a secret once closes by its button alone. One that is taller than the window scrolls between its title and its buttons, and a drawing opened at its full size stands alone. A draft is one that is written in rather than filled in, such as a new issue: its title is a small line, its words have no box, a press on a button under them sets one thing about it, what isn’t set reads as less, and closing it asks before what was written goes. One that lists things is 640 wide: a press on a row goes to what it names, its rows scroll where they don’t all fit, and what adds one stands at its foot.",
    [["Dialog", "dialog() dialogNote() openDialog() showOnce() ask() fullSizeDialog()"], ["Draft", "draftWords() draftSubject() draftText() draftSubjectShown() draftFacts() draftFact() showDraftFact() draftAgentButton()"], ["Listing", "dialogRows() dialogRow() dialogAdd() dialogAddName()"]],
    () => [states(["Form", drawn(dialog(invitation()).el)], ["Form, refused", refused()], ["Form, busy", busy()], ["Form, long", long()],
      ["Question", drawn(dialog({ title: "Archive feature/search?", body: h("p", {}, "Its commits and its conversation stay, and it can be restored at any time."), action: "Archive" }).el)],
      ["Can’t be undone", drawn(dialog({ title: "Delete ACME-2?", body: h("p", {}, "It goes with its activity and comments. An issue that won’t be done is Canceled instead."), action: "Delete", danger: true }).el)],
      ["Puts an agent to work", drawn(dialog({ title: "Give Builder a task", body: formField("Title", textField({ size: "l", value: "Fix the flaky test in push" })), action: "Give the task", ai: true }).el)],
      ["Asks for a name", unnamed()],
      ["Answer", drawn(dialog({ title: "Release manager", body: h("p", {}, "It merges branches and delivers them, in every repository.") }).el)],
      ["Shown once", drawn(dialog({ title: "deploy-bot is ready", done: "I copied it", body: [h("p", {}, "Copy its secret now. Cobranch keeps only a hash of it, so nobody sees it again."), copyField("cbk_live_example", { name: "Secret" }),
        dialogNote("Role: Release manager. Ends Dec 28, 2027.")] }).el)],
      ["With another action", drawn(dialog({ title: "Edit the webhook", action: "Save", body: formField("Address", textField({ size: "l", type: "url", value: "https://hooks.example.com/cobranch" })), lead: secondaryButton("New signing secret", { size: "l" }) }).el)],
      ["With two actions", drawn(dialog({ title: "Answer or ask for changes", action: "Approve with answers", also: "Ask for changes", body: textArea({ rows: 3, placeholder: "Your answers, or what should change", "aria-label": "Your answers, or what should change" }) }).el)],
      ["Draft, just opened", draft(false)], ["Draft, written", draft(true)],
      ["Lists things", listing(true)], ["Lists things, to a reader", listing(false)],
      ["Wide", drawn(dialog(month()).el)], ["Full size", drawn(fullSizeDialog("Diagram at full size", rotation()))]),
    h("div", { class: "specimens-row" }, secondaryButton("Open a form", { onclick: invites }),
      secondaryButton("Open a question", { onclick: () => ask("Delete ACME-2?", "It goes with its activity and comments. An issue that won’t be done is Canceled instead.", "Delete", waited) }),
      secondaryButton("Open a long form", { onclick: () => openDialog({ ...role(), body: [role().body, role().body, role().body], submit: waited }) }))]),
];
