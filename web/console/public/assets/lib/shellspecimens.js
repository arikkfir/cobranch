// The family Getting around on /help/components (pages/help.js): each builder of lib/ui/shell.js in each state that the
// section Getting around of Figma's Components page draws, under Figma's names and with its words, so that the two are
// held side by side, then some to use. A state that the shell needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { section, states } from "./specimens.js";
import { issueStatuses } from "./statusicons.js";
import { aiButton, iconButton, secondaryButton, segmentedControl } from "./ui/actions.js";
import { choicesButton, menu, menuDivider, menuGroup, menuHeading, menuItem, menuNote } from "./ui/overlay.js";
import { crumbTrail, island, islandChat, islandDonate, islandMenu, islandSearch, latestAgent, latestIssue, latestRepository, latestRows, menuSetting, organizationChoice, phoneActions, phoneBar, phoneChat, phoneHeader, showAnswered } from "./ui/shell.js";
import { statusIcon, statusWord } from "./ui/status.js";

// latest is what a menu holds of its latest of kind: rows, filled, or what stands in their place while they are "loading",
// once they "failed" or where there is "nothing", which words say. readAgain is what Try again does.
const latest = (state = "filled", rows, kind, nothing, readAgain, heading) => latestRows(kind, state === "filled" ? rows() : [], { heading, state: state === "nothing" ? "read" : state, nothing, readAgain });
const lately = (...reading) => latest(...reading, "Lately");

// issueRows, repositoryRows, agentRows and artifactRows are the rows of the places' menus: filled, unless state says
// otherwise. first is what the first row, which leads to the place, takes.
const issue = (key, title, status) => latestIssue(key, title, { lead: statusIcon(issueStatuses[status].tone, issueStatuses[status].icon) });
const issueRows = (state, readAgain, first) => [
  menuGroup("Views", [menuItem("All issues", { glyph: "layers", tail: "24", ...first }), menuItem("Board", { glyph: "kanban" }), menuItem("My issues", { glyph: "user", tail: "4" }), menuItem("Epics", { glyph: "boxes" }), menuItem("Bugs this week", { glyph: "pin", tail: "3" })]),
  lately(state, () => [issue("ACME-61", "Rotate API keys", "in_progress"), issue("ACME-42", "Show pushes before the client returns", "in_progress"), issue("ACME-57", "Annotation API", "in_review")], "issues", "No issue yet.", readAgain),
  menuDivider(), menuItem("New issue", { glyph: "plus" })];
const visibilities = { public: ["globe", "Public"], internal: ["building-2", "Internal"], private: ["lock", "Private"] };
// repositories are each its name, its icon, who may read it and how it stands, a Status word's parts, or nothing for a quiet one.
const repositories = [["api", "folder-git-2", "public", ["danger", "octagon-alert", "1 blocked"]], ["docs", "book-open", "internal", ["info", "loader-circle", "main running"]], ["handbook", "file-text", "private", ["danger", "circle-x", "main failed"]],
  ["helm-charts", "boxes", "public"], ["terraform", "folder-git-2", "private", ["success", "circle-check", "main passing"]], ["website", "monitor", "public", ["success", "circle-check", "live 3 h ago"]]];
const repositoryRows = (state, readAgain, first, all = repositories) => [menuItem("All repositories", { glyph: "layout-dashboard", tail: state === "nothing" ? null : String(all.length), ...first }), menuDivider(),
  latest(state, () => all.map(([name, glyph, visibility, stands]) => latestRepository(name, { glyph, visibility: visibilities[visibility], tail: stands ? statusWord(...stands, { size: "s" }) : "quiet" })), "repositories", "No repository yet.", readAgain),
  menuDivider(), menuItem("New repository", { glyph: "plus" })];
const agentRows = (state, readAgain, first) => [menuItem("All agents", { glyph: "bot", tail: state === "nothing" ? null : "3", ...first }),
  lately(state, () => [latestAgent("Builder", { works: "fixing #412" }), latestAgent("Reviewer", { works: "reading #423" }), latestAgent("Researcher")], "agents", "No agent yet.", readAgain),
  state === "nothing" ? null : [menuDivider(), menuItem("What the agents did today", { glyph: "activity" }), menuItem("Spend this month", { glyph: "gauge", tail: "$41.20" })]];
const artifactRows = (state, readAgain, first) => [menuItem("All artifacts", { glyph: "file", tail: state === "nothing" ? null : "12", ...first }),
  lately(state, () => [["Release notes for 2.4", "2 h ago"], ["How a delivery works", "yesterday"], ["Onboarding guide", "3 d ago"]].map(([title, tail]) => menuItem(title, { glyph: "file", tail })), "artifacts", "No artifact yet. Agents make them as they work.", readAgain)];

// organizationRows and accountRows are those of the menus at the island's ends. On a phone the organization's holds
// Artifacts, for which the bar has no room. newOrganization is its last row, and the one row for someone in none.
const newOrganization = () => menuItem("Create or join an organization", { glyph: "plus" });
const organizationRows = (isPhone) => [organizationChoice("Acme", { current: true }), organizationChoice("Globex Labs"), menuDivider(), isPhone === true ? menuItem("Artifacts", { glyph: "file" }) : null, menuItem("The month in numbers", { glyph: "activity" }),
  menuItem("Activity", { glyph: "history" }), menuItem("Settings", { glyph: "settings" }), menuItem("Members", { glyph: "users", tail: "6" }), menuDivider(), newOrganization()];
const themes = [["light", "sun", "Light"], ["dark", "moon", "Dark"], ["system", "monitor", "System"]].map(([value, glyph, name]) => ({ value, glyph, title: name, "aria-label": name }));
const accountRows = () => [menuHeading("Olivia Owner · olivia@example.com"), menuItem("Account", { glyph: "user" }), menuItem("Connected apps", { glyph: "plug" }), menuItem("SSH keys", { glyph: "key-round" }), menuItem("Preferences", { glyph: "settings" }),
  menuDivider(), menuSetting("Theme", segmentedControl("Theme, a specimen", themes, "system", () => {}, { size: "s" })), menuDivider(), menuItem("Your page", { glyph: "user", tail: "@olivia" }), menuItem("Sign out", { glyph: "log-out" }), menuDivider(), menuNote("Cobranch is a Kfirs project")];

// The island's parts: who sees it, and its places, whose menus hold what they do when filled.
const organization = { name: "Acme", rows: organizationRows };
const viewer = { name: "Olivia Owner", rows: accountRows };
const places = [{ name: "Today", glyph: "house" }, { name: "Issues", glyph: "circle-dot", rows: () => issueRows() }, { name: "Repositories", glyph: "folder-git-2", rows: () => repositoryRows() }, { name: "Agents", glyph: "bot", rows: () => agentRows() },
  { name: "Artifacts", glyph: "file", rows: () => artifactRows() }].map((place) => ({ ...place, href: "#" + place.name.toLowerCase() }));
const without = (name) => places.filter((place) => place.name !== name);
const outside = { search: null, chat: null, places: [{ name: "In the open", href: "#open" }, { name: "Documentation", href: "#documentation" }], currentHref: "#open" };
const answered = (button) => { showAnswered(button, true); return button; };
const chat = (attrs) => islandChat("⌘J", { "aria-expanded": "false", ...attrs });
const search = (attrs) => islandSearch("⌘K", attrs), phoneSearch = () => iconButton("search", "Search", { size: 36 });

const donationLinks = [["GitHub Sponsors", "Monthly or one-time"], ["Ko-fi", "Buy a coffee"], ["PayPal", "Send any amount"]].map(([name, note]) => ({ name, note, url: "https://example.com" }));

// pathCrumbs are the steps to a file, which open what lies beside each.
const besides = { website: ["api", "website"], web: ["docs", "web"], "app.js": ["app.css", "app.js", "index.html"] };
const pathCrumbs = () => crumbTrail(Object.entries(besides).map(([label, names]) => ({ label, href: "#", code: true,
  beside: { name: (label === "website" ? "Repositories" : "Files") + " beside " + label, rows: () => names.map((name) => menuItem(name, { code: true, href: "#", "aria-current": name === label ? "true" : null })) } })));

// boxed holds specimens in a box of class name, whose links lead nowhere.
const boxed = (name, ...specimens) => h("div", { class: name, onclick: (e) => {
  if (!e.target.closest("a")) return;
  e.preventDefault();
  e.stopPropagation();
} }, specimens);
// over lays shell, the island or a phone's bars, over a box of class name in the window's place, with page under it.
const over = (shell, { class: name = "", page = null } = {}) => h("div", { class: "specimens-scrolled" }, boxed("specimens-shell " + name, shell, page));

// around is the island as held holds it, where the rest is as usual, and with state, one that place, by its href, holds.
function around(held, { place, state, ...box } = {}) {
  const { el } = island({ homeHref: "#", chat: chat(), search: search(), organization, places, currentHref: "#today", viewer, ...held });
  const link = place && el.querySelector(`[href="${place}"]`);
  if (state) link.dataset.held = state;
  else link?.setAttribute("aria-expanded", "true");
  return over(el, box);
}
// named is the island's organization alone in a state.
const named = (state) => {
  const { el } = island({ homeHref: "#", organization, places: [], viewer });
  const button = el.querySelector('[aria-haspopup="menu"]');
  if (state === "open") button.setAttribute("aria-expanded", "true");
  else if (state) button.dataset.held = state;
  return button;
};
const header = (held) => over(phoneHeader({ homeHref: "#", search: phoneSearch(), organization: { name: "Acme", rows: () => organizationRows(true) }, viewer, ...held }).el, { class: "specimens-phone specimens-phone-top" });
const visitor = { organization: { name: "Acme" }, viewer: { signInHref: "#sign-in" } };
const phonePlaces = without("Artifacts");
// bar is the Phone bar at currentHref, and with place, by its href, its menu open.
function bar(currentHref, place) {
  const { el } = phoneBar({ places: phonePlaces, currentHref });
  if (place) el.querySelector(`[href="${place}"]`).setAttribute("aria-expanded", "true");
  return over(h("div", { class: "app-phone-foot" }, el), { class: "specimens-phone specimens-phone-foot" });
}

// actions are the Phone actions that words name, the first what a page is there for.
function actions(...words) {
  const { el, show } = phoneActions();
  show(words.map((name, i) => (i ? secondaryButton : aiButton)(name, { size: "l" })));
  return over(h("div", { class: "app-phone-foot" }, el), { class: "specimens-phone specimens-phone-foot" });
}

// page is what scrolls under the shell: enough lines for it to, and labels to pick, whose menu a place's never closes.
const labels = () => choicesButton(secondaryButton("Labels", { menu: true }), ["Bug", "Chore", "Feature"].map((name) => ({ id: name, name })), () => {});
const page = () => h("div", { class: "specimens-under", tabindex: "0" }, labels(), Array.from({ length: 24 }, (_, i) => h("p", {}, `Line ${i + 1} of the page, which scrolls under what the shell covers of the window.`)));

// inUse is a shell to use, an island or a phone's bar: a click on a place, or on its menu's first row, makes it the current
// one. The repositories take a moment to read each time, and are more than the menu can show; the agents fail the first time
// they are read; and there is no artifact.
function inUse(build, shown) {
  let currentHref = "#today", failures = 1;
  const states = { Repositories: "loading", Agents: "loading" };
  const many = [1, 2, 3].flatMap((n) => repositories.map(([name, ...rest]) => [n > 1 ? name + "-" + n : name, ...rest]));
  // reads has the menu of the place name drawn again once what it reads has come, or failed to.
  const reads = (name, redraw) => {
    if (states[name] === "loading") setTimeout(() => { states[name] = name === "Agents" && failures-- > 0 ? "failed" : "filled"; redraw(); }, 1200);
    return states[name];
  };
  const visit = (href) => { currentHref = href; standing.show(held()); };
  const first = (href) => ({ onclick: () => visit(href) });
  const rows = {
    Issues: () => issueRows("filled", null, first("#issues")),
    Repositories: (redraw) => repositoryRows(reads("Repositories", redraw), null, first("#repositories"), many),
    Agents: (redraw) => agentRows(reads("Agents", redraw), () => { states.Agents = "loading"; redraw(); }, first("#agents")),
    Artifacts: () => artifactRows("nothing", null, first("#artifacts")),
  };
  const held = () => ({ organization, viewer, currentHref, places: shown.map((place) => ({ ...place, rows: rows[place.name], onClose: () => { states.Repositories = "loading"; } })) });
  const standing = build(held());
  standing.el.addEventListener("click", (e) => {
    const place = e.target.closest("nav a");
    if (place && !e.defaultPrevented) visit(place.getAttribute("href"));
  });
  return standing.el;
}
const phoneInUse = () => [phoneHeader({ homeHref: "#", search: phoneSearch(), organization: { name: "Acme", rows: () => organizationRows(true) }, viewer }).el, h("div", { class: "app-phone-foot" }, inUse(phoneBar, phonePlaces))];

const longName = "Acme International Holdings and Sons";
const copyButton = (label) => iconButton("copy", label, { size: 24 });
const menusOf = (...menus) => h("div", { class: "specimens-row specimens-menus" }, menus);
const everyState = (name, rows) => [name, menusOf(...["filled", "loading", "failed", "nothing"].map((state) => islandMenu(name, rows(state, () => {}))))];

// shellSpecimens are the family's sections on the page.
export const shellSpecimens = () => [
  section("Island", "The way around, over every page. Each name on it is a link to its place, and opens its latest under it: on a hover after a moment, with the down arrow, and with a finger’s first tap, whose menu’s first row leads there. The mark leads home, and the organization’s name opens its menu, or, for someone in none, Cobranch the way to create or join one. A hover takes neither the focus nor the place of what the page has open. Text on its glass is fg/default or fg/muted, which read over anything. Chat opens a chat with an agent, over any page, and has a dot once one answered there. As the window narrows the organization’s name is cut, and the places never are; under 768 the phone’s header and bar take the island’s place. Donate stands there where the installation has ways to donate, and is off by default.",
    [["Island", "island() islandChat() islandSearch() islandDonate()"], ["Island organization", "island({ organization })"]],
    () => [states(["At rest", around()], ["Chat, open", around({ chat: chat({ "aria-expanded": "true" }) })], ["Chat, an agent answered", around({ chat: answered(chat()) })], ["Without Chat", around({ chat: null })],
      ["A long name", around({ organization: { name: longName, rows: organizationRows } })], ["Without Agents", around({ places: without("Agents") })], ["A place, hovered", around({}, { place: "#issues", state: "hover" })],
      ["A place, pressed", around({}, { place: "#issues", state: "pressed" })], ["A place, focused", around({}, { place: "#issues", state: "focus" })], ["A place, its menu open", around({}, { place: "#issues" })],
      ["The current place, its menu open", around({ currentHref: "#issues" }, { place: "#issues" })], ["With ways to donate", around({ donate: islandDonate(donationLinks) })], ["No place", around({ currentHref: null })],
      ["A visitor", around({ chat: null, organization: { name: "Acme" }, places: [{ name: "Repositories", href: "#repositories" }], currentHref: "#repositories", viewer: { signInHref: "#sign-in" } }, { class: "specimens-visited" })],
      ["Signed out", around({ ...outside, organization: { name: "Cobranch" }, viewer: { signInHref: "#sign-in" } }, { class: "specimens-visited" })], ["In no organization", around({ ...outside, organization: { name: "Cobranch", rows: newOrganization } })],
      ["1024 wide", around({ organization: { name: longName, rows: organizationRows } }, { class: "specimens-1024" })], ["768 wide", around({ organization: { name: longName, rows: organizationRows } }, { class: "specimens-768" })],
      ["768 wide, with ways to donate", around({ organization: { name: longName, rows: organizationRows }, donate: islandDonate(donationLinks) }, { class: "specimens-768" })],
      ["Island organization", h("div", { class: "specimens-row" }, [null, "hover", "pressed", "focus", "open"].map(named))], ["Island search", h("div", { class: "specimens-row" }, [null, "hover", "pressed", "focus"].map((state) => search({ "data-held": state })))]),
    over(inUse((held) => island({ homeHref: "#", chat: chat(), search: search(), ...held }), places), { page: page() })]),
  section("Island menu", "What a name on the island opens: a Menu, 12 under it. A place’s is centred on its name, 320 wide in every state, so that it stays where it is as it fills, and at most 480 high, where it scrolls. Its first row leads to the place. It shows its latest at once where it knows them, and says so while they load, when they fail and when there are none. The organization’s starts at its name, and the account’s ends at the avatar.",
    [["Island menu", "islandMenu() latestIssue() latestRepository() latestAgent() latestRows() organizationChoice() menuSetting()"]],
    () => states(["Organization", menusOf(menu("Acme", organizationRows()), menu("Acme, on a phone", organizationRows(true)), menu("Cobranch", newOrganization()))], everyState("Issues", issueRows), everyState("Repositories", repositoryRows), everyState("Agents", agentRows), everyState("Artifacts", artifactRows), ["Account", menusOf(menu("Your account", accountRows()))],
      ["Donate", menusOf(menu("Donate", donationLinks.map(({ name, note, url }) => menuItem(name, { tail: note, href: url }))))])),
  section("Crumbs", "Where the page stands, at its head under the island: each step a link to its page, and the last the page itself, in code type where its name is code. What a person copies often has its button after it. One line, where the last step is cut and its Tooltip gives it whole. A step of a path opens a Menu of what lies beside it, under the pointer too.",
    [["Crumbs", "crumbTrail()"]],
    () => states(["A path", boxed("specimens-crumbs", pathCrumbs())], ...[["Words", [{ label: "Settings", href: "#" }, { label: "Members" }]], ["Code", [{ label: "website", href: "#", code: true }, { label: "web/console/index.html", code: true }]], ["Code to copy", [{ label: "Issues", href: "#" }, { label: "ACME-42", code: true, copyButton: copyButton("Copy the issue’s key") }]], ["A name of two, each to copy", [{ label: "Branches", href: "#" }, { label: "#412 feature/push-worker", href: "#", code: true, parts: [{ label: "#412", copyButton: copyButton("Copy the branch’s reference") }, { label: "feature/push-worker", copyButton: copyButton("Copy the branch’s name") }] }, { label: "Review" }]],
      ["Cut", [{ label: "Artifacts", href: "#" }, { label: "How a delivery reaches production, from the push that starts it to the last environment" }]]].map(([name, steps]) => [name, boxed("specimens-crumbs", crumbTrail([{ label: "Acme", href: "#" }, ...steps]))]))),
  section("Phone header, phone bar and phone actions", "The island on a phone: its ends at the top, and its places over the window’s foot, an icon each, and the current one its name too. Inside a place the header has the way back, the name of what the page is in and what else can be done there. A first tap on a place opens its menu, over the bar, and the next leads there; Today has no menu. A page that is there to do something has that at its foot, in the bar’s place. The round button beside the bar opens the chat with an agent.",
    [["Phone header", "phoneHeader()"], ["Phone bar", "phoneBar()"], ["Phone actions", "phoneActions()"], ["Phone chat", "phoneChat()"]],
    () => states(["At a place", header()], ["Inside one", header({ parent: { name: "Issues", child: "ACME-61", href: "#issues" }, more: () => menuItem("Copy link", { glyph: "link" }) })], ["A long name", header({ organization: { name: longName, rows: organizationRows } })], ["In no organization", header({ organization: { name: "Cobranch", rows: newOrganization } })],
      ["A visitor", header(visitor)], ["A visitor, inside one", header({ ...visitor, parent: { name: "website", href: "#repositories" } })],
      ...phonePlaces.map(({ name, href }) => ["Bar, " + name, bar(href)]), ["Bar, no place", bar(null)], ["Bar, a place’s menu open", bar("#today", "#issues")], ["Actions", actions("Give it to an agent", "Edit")], ["One action", actions("Answer")],
      ["Phone chat", h("div", { class: "specimens-row" }, [phoneChat(), phoneChat({ "data-held": "focus" }), answered(phoneChat())])],
      ["To use", over(phoneInUse(), { class: "specimens-phone", page: page() })])),
];
