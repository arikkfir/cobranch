// The family Containers on /help/components (pages/help.js): each builder of lib/ui/containers.js in each state that the
// section Containers of Figma's Components page draws, under Figma's names and with its words, so that the two are held
// side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { logo } from "./brand.js";
import { icon } from "./icons.js";
import { states } from "./specimens.js";
import { iconButton, primaryButton, secondaryButton } from "./ui/actions.js";
import { card, cardBody, cardFooter, cardFootnote, cardHeader, cardNote, cardSection, notice, noticeWith, pageHeader, panel, panelSection, sectionHeader } from "./ui/containers.js";
import { agentAvatar, personAvatar } from "./ui/people.js";
import { pill, statusWord } from "./ui/status.js";

// lines and titled are what a Notice of each tone says, in a line and under a title with what can be done about it.
const lines = { neutral: "Without “Label is security”, two issues match.", info: "The publication check is running. Make public waits for it to end clean.", success: "The key was rotated. Both secrets work until tomorrow.",
  warning: "The branch moved while you wrote. Read what changed before you save.", danger: "Cobranch couldn’t save it: the name is taken.", ai: "Cobranch wrote this overview from the code at 8d10c4e, 40 minutes ago." };
const titled = { neutral: ["Nothing is delivered yet", "Its first push to main starts the first delivery."], info: ["Maya Peretz asked to join Acme", "maya@example.com, 2 hours ago", "Review"],
  success: ["Key “ci-publisher” made. Copy its secret now", "Cobranch keeps only a hash of it, so nobody sees it again.", "I copied it"], warning: ["One webhook fails", "It answered 500 to the last three events.", "See them"],
  danger: ["/cobranch.yaml doesn’t parse at 9f3c2e1", "Its jobs run nothing at this head until it does."], ai: ["This plan waits for a yes", "The plan binds Builder. For another branch or repository it posts a new one.", "Approve"] };
const toneNames = { neutral: "Neutral", info: "Info", success: "Success", warning: "Warning", danger: "Danger", ai: "AI" };

// containerSpecimens are the family's sections on the page, each as section(title, says, names, ...specimens) lays one out.
export const containerSpecimens = (section) => [
  section("Cards", "Card is the surface that most of a page is: its shadow alone sets it off, and it holds one table, one list, one form or a few words. Its header says what it holds, and what can be done with all of it at the end; its footer is a form's actions, primary last, or a word on what the card holds. A card that holds several things names each with a Section line, a notice at its head is as wide as it, and in place of what it doesn't hold yet it says so.",
    [["Card", "card() cardBody() cardNote()"], ["Card header", "cardHeader() cardSection()"], ["Card footer", "cardFooter() cardFootnote()"]],
    states(["Title", card({}, cardHeader({ title: "Merge queue" }))], ["Title and note", card({}, cardHeader({ title: "Commits", meta: "4 ahead of main" }))],
      ["Title and action", card({}, cardHeader({ title: "Relations", meta: "2 issues", actions: secondaryButton("Add", { glyph: "plus" }) }))],
      ["Led", card({}, cardHeader({ lead: agentAvatar("Builder", { size: 24 }), title: "Builder", meta: "works on it now", actions: secondaryButton("Pause") }))],
      ["Marked", card({}, cardHeader({ title: "Kubernetes", mark: statusWord("success", "circle-check", "Healthy", { size: "s" }), meta: "reported 2 minutes ago" }))],
      ["Section", card({}, cardSection("Objects", "12 in the release"))],
      ["Footer", card({}, cardFooter(secondaryButton("Cancel"), primaryButton("Save")))], ["Footer, a note", card({}, cardFootnote("Each repository checks its own history, under its Publication setting."))],
      ["Words, with a footer", card({ title: "Clone", meta: "over HTTPS" },
        cardBody("Git asks for a user name and a password. The password is a personal token of yours, or a credential this page makes for an hour."),
        cardFooter(secondaryButton("Cancel"), primaryButton("Save")))],
      ["A notice at its head", card({}, notice("danger", "/cobranch.yaml doesn’t parse at 9f3c2e1", "Its jobs run nothing at this head until it does."),
        cardBody("The jobs it declares, and what they run."))],
      ["Nothing yet", card({ title: "Files" }, cardNote("No file yet. Add a screenshot, a log or anything else, and say who may open it."))])),
  section("Notices", "What a page, a card or a form says about itself, in the tone of what it says: an icon, one line or a title over its words, and what can be done about it at the end. Danger is an alert, and the others are read out when there is time. AI is an agent's own note, or Cobranch's where a model wrote for it, and leads with the agent's face where one speaks. A dismissible one ends in an x.",
    [["Notice", "notice() noticeWith() failure()"]],
    states(...Object.entries(lines).map(([tone, words]) => [toneNames[tone], notice(tone, null, words)]),
      ...Object.entries(titled).map(([tone, [title, words, action]]) => [toneNames[tone] + ", titled", notice(tone, title, words, action ? secondaryButton(action) : null)]),
      ["Dismissible", notice("danger", "Your theme wasn't saved", "It stays as you set it here; choose it again to retry.", iconButton("x", "Dismiss"))],
      ["Led by a person", noticeWith({ tone: "info", lead: personAvatar("Maya Peretz", { size: 32 }), title: "Maya Peretz asked to join Acme", text: "maya@example.com, 2 hours ago" }, secondaryButton("Decline"), secondaryButton("Accept"))],
      ["Led by an agent", noticeWith({ tone: "ai", lead: agentAvatar("Builder", { size: 32 }), title: "Builder’s plan waits for a yes",
        text: "Move the search’s index into a table of its own, in two branches. The plan binds Builder: for more, it posts a new one.", beneath: [primaryButton("Approve"), secondaryButton("Ask for changes")] })])),
  section("Headers", "Page header is the one title of a page, with a line on what the page holds or where it stands, and what can be done here, primary last. The avatar of whom the page is about leads it, a line that is too long for its room is cut, and a branch's name is in code type. Section header is the same for a group of cards. Panel is the whole of a page without a shell around it.",
    [["Page header", "pageHeader() pageTitle()"], ["Section header", "sectionHeader() sectionTitle()"], ["Panel", "panel() panelSection()"]],
    states(["Title", pageHeader({ title: "Artifacts" })],
      ["Said, with actions", pageHeader({ title: "Agents", description: "Actors like people: each has its own name, its own access and its own work.", actions: [secondaryButton("Quotas"), primaryButton("New agent")] })],
      ["Led by an actor", pageHeader({ lead: agentAvatar("Builder", { size: 40, state: "working" }), title: "Builder", mark: [pill("Agent", { tone: "ai" }), statusWord("ai", "loader-circle", "Working", { size: "s" })], cut: true,
        description: "Anthropic · Claude Opus · added by Maya Peretz · Writes the change that each issue asks for, on a branch of its own", actions: [secondaryButton("Edit"), primaryButton("Assign an issue")] })],
      ["A branch", pageHeader({ before: icon("git-branch"), title: "feature/push-worker", code: true, mark: [iconButton("copy", "Copy branch name"), pill("Ready to merge", { tone: "success" })],
        description: "#412 · into main · 4 commits · updated 2 minutes ago by Noa Levi", actions: [secondaryButton("Environment"), primaryButton("Merge")] })],
      ["Section", sectionHeader("Deleted branches")],
      ["Section, with an action", sectionHeader("Webhooks", "Cobranch tells these addresses when something happens here.", secondaryButton("New webhook"))],
      ["Panel", panel({ lead: logo(), title: "Sign in to Cobranch", text: "With the account your organization knows you by." }, primaryButton("Continue with GitHub", { size: "m" }), secondaryButton("Use an e-mail address", { size: "m" }))],
      ["Panel, asking several things", panel({ lead: logo(), title: "Welcome, Maya Peretz", text: "You belong to no organization yet." }, panelSection("Create an organization", primaryButton("Create", { size: "m" })),
        panelSection("Ask to join", secondaryButton("Ask to join", { size: "m" })))])),
];
