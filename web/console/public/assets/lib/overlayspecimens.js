// The family Overlays on /help/components (pages/help.js): each builder of lib/ui/overlay.js in each state that the
// section Overlays of Figma's Components page draws, under Figma's names and with its words, so that the two are held
// side by side, then some to open. A state that a page needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { states } from "./specimens.js";
import { secondaryButton, valueButton } from "./ui/actions.js";
import { copyField, formField, groupField, select } from "./ui/forms.js";
import { choicesButton, choicesValue, menu, menuButton, menuDivider, menuGroup, menuItem, menuNote, moreButton, popover, popoverButton, showSaving } from "./ui/overlay.js";
import { key } from "./ui/status.js";

const why = "Why it can’t be taken now";
const item = (attrs) => menuItem("Menu item", { glyph: "layers", tail: "4", ...attrs });
const held = (state) => ({ "data-held": state });

// statusRows are the rows of a menu of one choice, and branchRows those of a menu of things to do.
const statusRows = () => menuGroup("Status", [["circle", "Todo"], ["circle-dot", "In progress"], ["circle-check", "Delivered"]].map(([glyph, words]) => menuItem(words, { glyph, checked: words === "In progress" })));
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

// Some to open: what they do is only to wait.
const waited = () => new Promise((resolve) => setTimeout(resolve, 1500));
const roles = () => ["Owner", "Member", "Release manager"].map((name, i) => ({ id: name, name, checked: i === 1 }));

// overlaySpecimens are the family's sections on the page, each as section(title, says, names, ...specimens) lays one out,
// with grid for a component's states side by side.
export const overlaySpecimens = (section, grid) => [
  section("Menus", "A Menu is rows to do, to go to or to choose from, under the button that opens it: 260 wide at least and 320 at most, where a longer row is cut and says the whole in its tooltip. A Menu item is an action, a way to another page, or a choice, which its mark says is made; its tail says a count, a state or a shortcut. What can’t be undone is in danger and stands last, and one that can’t be taken now stays, and says why. A click opens a menu, and so do Enter, Space, a touch and the arrows, which then move in it, as Home and End do; Escape closes it, and hands the focus back. A choice of one closes it. Choices of several keep it open and are saved as it closes, but for Escape, which saves nothing. While a choice saves by itself, its button says what the value will be, with a loader in the chevron’s place, and doesn’t open.",
    [["Menu item", "menuItem() showChecked() lockItem()"], ["Menu heading", "menuGroup() menuHeading()"], ["Menu divider", "menuDivider()"], ["Menu note", "menuNote()"], ["Menu", "menu()"], ["Menu button", "menuButton() moreButton() choicesButton() choicesValue() showSaving()"]],
    grid(["Menu item", "Default", "Hover", "Pressed", "Focus", "Disabled"], [["Default", {}], ["Checked", { checked: true }], ["Mixed", { checked: "mixed", several: true }], ["Danger", { danger: true }]].map(([name, attrs]) =>
      [name, ...[{}, held("hover"), held("pressed"), held("focus"), { why }].map((state) => item({ ...attrs, ...state }))])),
    states(["Actions", menu("ACME-2", branchRows(held("hover")))],
      ["Ways", menu("Your account", [menuGroup("Olivia Owner · olivia", [menuItem("Account", { glyph: "user", href: "#" }), menuItem("Members", { glyph: "users", href: "#", tail: "3" })]), menuDivider(), menuItem("Sign out", { glyph: "log-out" })])],
      ["One choice", menu("Status", statusRows())],
      ["Several choices", menu("Labels", [["Bug", true], ["Docs", "mixed"], ["Feature", false]].map(([words, checked]) => menuItem(words, { checked, several: true })).concat(menuNote("A line marks what only some of the 3 issues have. They are saved as the menu closes.")))],
      ["Last choice", menu("Roles", [menuItem("Owner", { checked: true, several: true, why: "A member keeps at least one role" }), menuItem("Release manager", { checked: false, several: true })])],
      ["Nothing", menu("Agents", menuNote("No agent works here yet."))],
      ["Picked by the keys", menu("Files", [menuItem("docs/brand.mdx", { role: "option", "aria-selected": "true", tail: key("↵ open") }), menuItem("docs/build.md", { role: "option", "aria-selected": "false" })], { role: "listbox" })],
      ["Button, closed", statusButton()], ["Button, open", h("div", { class: "specimens-opened" }, openedButton(), menu("Status", statusRows()))], ["Button, saving", savingButton()]),
    h("div", { class: "specimens-row" }, menuButton(secondaryButton("Open a menu", { menu: true }), branchRows), menuButton(secondaryButton("Open it on a hover too", { menu: true }), branchRows, { hover: true }), moreButton("More for ACME-2", branchRows),
      choicesButton(secondaryButton("Labels", { menu: true }), roles(), () => {}, { name: "Labels" }), choicesValue({ choices: roles(), empty: "No role", save: waited, keepOne: true, why: "A member keeps at least one role", "aria-label": "Roles: change them" }))),
  section("Popovers", "A Popover is what a button opens for what isn’t a list of rows: a few fields that change the page as they change, or a value to copy. Its first field has the focus, and Escape or a press outside closes it.",
    [["Popover", "popover() popoverButton() openPopover()"]],
    states(["Popover, fields", popover("Group", grouping())], ["Popover, a value", popover("Clone website", address())]),
    h("div", { class: "specimens-row" }, popoverButton(secondaryButton("Open a popover", { menu: true }), grouping, { name: "Group" }))),
];
