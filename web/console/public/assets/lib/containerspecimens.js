// The family Containers on /help/components (pages/help.js): each builder of lib/ui/containers.js in each state that the
// section Containers of Figma's Components page draws, under Figma's names and with its words, so that the two are held
// side by side. A state that a page needs and Figma lacks is drawn there first, then here.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { renderedFrame } from "./markdown.js";
import { section, states } from "./specimens.js";
import { aiButton, dangerButton, destructiveButton, ghostButton, iconButton, link, primaryButton, secondaryButton, segmentedControl, softButton, valueButton } from "./ui/actions.js";
import { appAndPerson, arrival, card, cardBody, cardFooter, cardFootnote, cardHeader, cardNote, cardPart, cardSection, coverCard, coverCards, emptyCard, emptyState, eventRow, eventsOf, eventSubject, fact, factsAcross, factsHeader,
  factsOf, figuresOf, hero, hint, inkTile, invitation, invitations, leadSentence, listOf, listRow, listTitle, mixedValue, notice, noticeWith, noValue, pageHeader, pageHero, panel, panelButtons, panelForm, panelNote, panelOr, panelSection,
  panelViewer, reportCard, rowAside, rowStanding, sectionHeader, settingsCard, sideAside, sideCard, sideFacts, sideLine, sideLines, sideNote, sideSection, standing, standings, statusSentence, waitingCard, waitingCards, wayIn, waysForward, waysIn, well } from "./ui/containers.js";
import { fileDocument } from "./ui/code.js";
import { cell, historyOf, historyStep, lineOfStops, numberCell, objectChange, objectChanges, shareMeter, table, tableBody, tableRow } from "./ui/data.js";
import { editableWord, formField, searchField, sentence, sentences, textField } from "./ui/forms.js";
import { agentAvatar, personAvatar, principal, principalFace } from "./ui/people.js";
import { codeChip, pill, statusDisc, statusIcon, statusWord } from "./ui/status.js";

// lines and titled are what a Notice of each tone says, in a line and under a title with what can be done about it.
const lines = { neutral: "Without “Label is security”, two issues match.", info: "The publication check is running. Make public waits for it to end clean.", success: "The key was rotated. Both secrets work until tomorrow.",
  warning: "The branch moved while you wrote. Read what changed before you save.", danger: "Cobranch couldn’t save it: the name is taken.", ai: "Cobranch wrote this overview from the code at 8d10c4e, 40 minutes ago." };
const titled = { neutral: ["Nothing is delivered yet", "Its first push to main starts the first delivery."], info: ["Maya Peretz asked to join Acme", "maya@example.com, 2 hours ago", "Review"],
  success: ["Key “ci-publisher” made. Copy its secret now", "Cobranch keeps only a hash of it, so nobody sees it again.", "I copied it"], warning: ["One webhook fails", "It answered 500 to the last three events.", "See them"],
  danger: ["/cobranch.yaml doesn’t parse at 9f3c2e1", "Its jobs run nothing at this head until it does."], ai: ["This plan waits for a yes", "The plan binds Builder. For another branch or repository it posts a new one.", "Approve"] };
const toneNames = { neutral: "Neutral", info: "Info", success: "Success", warning: "Warning", danger: "Danger", ai: "AI" };

// stands are what a Status sentence of each tone says: its icon, how the thing stands, why, and what to do about it.
const stands = () => [["success", "circle-check", "Ready to merge.", "Every check passed and Rosa approved it.", primaryButton("Merge", { size: "m" })], ["info", "list-ordered", "In the merge queue.", "Two branches are ahead of it."],
  ["warning", "triangle-alert", "Behind main.", "Nine commits landed since it started.", secondaryButton("Update", { size: "m" })], ["danger", "circle-x", "Can’t merge yet.", "Job test fails at this head, and Rosa asked for changes."],
  ["ai", "sparkles", "Builder works on it.", "It answers Rosa’s review, for 4 minutes so far."], ["neutral", "circle", "Merged.", "Noa merged it 2 hours ago, as 8d10c4e."]];

// deeds are what agents did today, each an Event on a line.
const deeds = () => [["Builder", "file-text", " wrote its plan for ", [h("code", {}, "KF-61"), " Rotate API keys"], { more: "Two issues: the key\u2019s table, then the Console.", aside: pill("waits for you", { tone: "warning" }), amount: "$0.42" }, "15:00"],
  ["Reviewer", "sparkles", " started ", "Review of #423", {}, "14:51"], ["Builder", "circle-check", " finished ", [h("code", {}, "KF-55"), " Show pushes live"], { amount: "$2.90" }, "14:28"]]
  .map(([name, glyph, did, about, more, at]) => eventRow({ face: agentAvatar(name, { size: 28, glyph }), name, when: said("2026-12-29T" + at + ":00Z", at), ...more }, did, eventSubject(about, { href: "#" })));
// changes are what happened across an organization's repositories today, each an Event on a line that names a branch.
const changes = () => [["success", "check", "Reviewer", " approved ", "feature/search", "website", "15:07"], ["merged", "git-merge", "Noa Levi", " merged ", "fix/hero-copy", "website", "14:20"], ["danger", "circle-x", "staging", " couldn\u2019t deliver ", "feature/push-worker", "storefront", "13:42"]]
  .map(([tone, glyph, name, did, branch, repository, at]) => eventRow({ face: statusDisc(tone, glyph, { size: 28 }), name, when: said("2026-12-29T" + at + ":00Z", at), aside: rowAside(h("a", { href: "#" }, repository), { code: true }) }, did, eventSubject(branch, { code: true, href: "#" })));
// mentions are messages that mention the viewer, each an Event on its page.
const mentions = () => [["Rosa Diaz", "KF-57", true, "Move the export behind a flag", "@Noa can the flag wait for the next release?", "18 min ago"], ["Dan Cohen", "delivery 214", false, "to production", "@Noa this one holds your fix.", "1 h ago"]]
  .map(([name, on, code, about, more, ago]) => eventRow({ face: personAvatar(name, { size: 32 }), name, more, when: said("2026-12-29T08:00:00Z", ago) }, " mentioned you on ", eventSubject(on, { code, href: "#" }), " ", about));
// noa is a member's row, held as attrs say, passed a job's, a row of one line, and commit a commit's. facts are what a
// card says of a branch, and noFile what one says that holds no file yet. shot is a picture of a file.
const noa = (attrs) => listRow({ lead: personAvatar("Noa Levi", { size: 32 }), title: "Noa Levi", meta: "noa · here 12 minutes ago", ...attrs }, rowAside("Developer"), iconButton("ellipsis", "More for Noa Levi"));
const passed = (attrs) => listRow({ lead: statusIcon("success", "circle-check", "Successful"), title: "test", meta: "48 passed", line: true, ...attrs }, rowAside("1 min 12 s"));
const commit = () => listRow({ lead: personAvatar("Noa Levi", { size: 24 }), title: "Hand pushes to the push worker before returning", href: "#", meta: "Noa Levi committed 12 minutes ago" }, rowAside("9f3c2e1", { code: true }));
// related is a Side line of the issue of key, called name, after how it relates.
const related = (before, key, name, glyph, attrs) => sideLine(glyph, name, { before, key, href: "#", more: iconButton("x", "Remove the relation to " + key, { title: "Remove" }), ...attrs });
const facts = () => [fact("Reviews", "1 approval"), fact("Namespace", "storefront-main", { code: true }), fact("Assignee", principal(personAvatar("Noa Levi"), "Noa Levi", { href: "#" }))];
const noFile = () => cardNote("No file yet. Add a screenshot, a log or anything else, and say who may open it.");
const shot = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32"><path fill="#eaf1ff" d="M0 0h48v32H0z"/></svg>');
// asIs keeps a value of a Settings card's Sentences, which typedName types, for as long as the page is open.
const asIs = async () => {};
const typedName = (value) => formField("Its value", textField({ size: "l", value }));
// said is what happened at an Event's time.
const said = (at, words) => ({ at, words, exactly: words });

// way is the way of a change, which has come to its stop at index, its preview when none is given, as a Line of stops of size.
const way = (size, index = 2) => lineOfStops("The way of a change", ["Push", "Checks", "Preview", "Review", "Queue", "Live"].map((word, i) => ({ word, state: i < index ? "done" : i === index ? "now" : "next" })), { size });

// wayTo is that way to its stop at index, which is in state, with note under it, in a Waiting card.
const wayTo = (index, state, note) => lineOfStops("The way of a change", ["Push", "Checks", "Preview", "Review", "Queue", "Live"].map((word, i) => ({ word, state: i < index ? "done" : i === index ? state : "next", note: i === index ? note : null })), { size: "slim" });
// waiting are the things that wait for the viewer: a branch to merge, one to review, and an issue whose plan waits for a yes.
const inCode = (...words) => words.map((word) => h("code", {}, word));
const waiting = () => [waitingCard({ face: agentAvatar("Builder", { size: 36 }), name: "agent/kf-57-annotation-api", href: "#", about: inCode("#418", "cobranch"), needs: "Ready, and yours to merge.", tone: "success", more: "Every check passed, and Reviewer and Noa Levi approve.",
  stops: wayTo(4, "ready", "Ready to merge"), actions: [primaryButton("Merge", { size: "l", glyph: "git-merge" })] }),
waitingCard({ face: personAvatar("Noa Levi", { size: 36 }), name: "feature/org-invites", href: "#", about: inCode("#421", "cobranch"), needs: "It waits for your review.", tone: "warning", more: "2 commits, 86 lines changed in 5 files.",
  stops: wayTo(3, "needs-you", "Needs a review"), actions: [secondaryButton("Review", { size: "l", href: "#" })] }),
waitingCard({ face: agentAvatar("Builder", { size: 36 }), name: "KF-61", href: "#", about: ["Rotate API keys without a sign-out"], needs: "Builder\u2019s plan waits for your yes.", tone: "ai", more: "Nothing starts before it.",
  actions: [secondaryButton("Approve", { size: "l", glyph: "check" }), secondaryButton("Read the plan", { size: "l", href: "#" })] })];
// landing are rows of branches that move, and of one that merged.
const landing = () => [["info", "Processing", "loader-circle", "Checks running, 1 of 3", "eng-431-usage-export", "#423", "just now", 1], ["merged", "Merged", "git-merge", "Live in production since 14:20", "agent/kf-55-cli-login", "#415", "1 h ago", 6]]
  .map(([tone, word, glyph, says, title, number, at, index]) => listRow({ lead: statusDisc(tone, glyph), title, number, code: true, href: "#", mark: rowAside("cobranch", { code: true }), meta: rowStanding(tone, word, says), dots: way("mini", index) }, personAvatar("Noa Levi", { size: 24 }), rowAside(at, { width: "time" })));

// report is an artifact's row on its page, held as attrs say. covered is a Cover card of kind, whose words and tone what it
// is called and its Pill take.
const report = (attrs) => listRow({ lead: statusDisc("success", "activity"), title: "Load test report", href: "#", meta: ["Report by ", principal(null, "Researcher", { href: "#" }), " · version 2"], words: "500 pushes a minute for an hour, and where they waited", ...attrs },
  rowAside(statusWord("neutral", "building-2", "Organization", { size: "s" }), { width: "word" }), rowAside("2 hours ago", { width: "time" }));
// movingRows are what somebody has moving, a branch and an issue.
const movingRows = () => [listRow({ lead: statusDisc("info", "globe"), title: "feature/search", number: "#421", code: true, href: "#", meta: "storefront \u00b7 its preview is on its way", dots: way("mini") }, rowAside(statusWord("info", null, "Preview"), { width: "state" })),
  listRow({ lead: statusDisc("warning", "circle-dot"), title: "Find a thing by its name", number: "KF-63", href: "#", meta: "An issue of Noa\u2019s, in review" }, rowAside(statusWord("warning", null, "In review"), { width: "state" }))];
// ran is a run in a repository's Jobs, a row of a list that stacks.
const ran = (attrs) => listRow({ lead: statusDisc("success", "circle-check"), title: "ci/test", number: "#1481", code: true, href: "#", meta: [icon("git-branch"), " feature/search ", iconButton("copy", "Copy branch name"), " \u00b7 9f3c2e1"],
  face: principalFace(personAvatar("Noa Levi", { alone: true })), words: "312 tests passed", ...attrs }, rowAside(statusWord("success", null, "Passed"), { width: "word" }), rowAside([h("span", {}, "3m 38s"), h("span", {}, "waited 14s \u00b7 9 min ago")], { width: "times" }));
const failedPreview = () => listRow({ lead: statusDisc("danger", "circle-x"), title: "Preview of #419", href: "#", meta: [icon("git-branch"), " feature/keys \u00b7 a7c4d02"],
  words: link(["pr-419.example.com ", icon("external-link")], "#"), note: { words: "Deployment api exceeded its progress deadline. Tries again in 4 minutes", tone: "danger" } },
rowAside(statusWord("danger", null, "Failed"), { width: "word" }), rowAside([h("span", {}, "10m 00s"), h("span", {}, "#815 \u00b7 12 min ago")], { width: "times" }));
const covered = (kind, word, tone, title, text, attrs) => coverCard({ kind, title, href: kind === "listed" ? null : "#", text, marks: [pill(word, { tone }), h("code", {}, "storefront")],
  end: kind === "listed" ? statusWord("neutral", "lock", "Listed", { size: "s" }) : statusWord("neutral", "building-2", "Organization", { size: "s" }), foot: [personAvatar("Noa Levi", { size: 20 }), "Noa Levi"], when: "v3 · 2 h ago", ...attrs });

// containerSpecimens are the family's sections on the page.
export const containerSpecimens = () => [
  section("Cards", "Card is the surface that most of a page is: its shadow alone sets it off, and it holds one table, one list, one form or a few words. Its header says what it holds, and what can be done with all of it at the end; its footer is a form's actions, primary last, or a word on what the card holds. A card that holds several things names each with a Section line, a notice at its head is as wide as it, and in place of what it doesn't hold yet it says so. A card in a card is a part of it, under a line. The cards of a document that stands in a card are sunken in it.",
    [["Card", "card() cardBody() cardNote()"], ["Card header", "cardHeader() cardSection()"], ["Card footer", "cardFooter() cardFootnote()"]],
    () => states(["Title", card({}, cardHeader({ title: "Merge queue" }))], ["Title and note", card({}, cardHeader({ title: "Commits", meta: "4 ahead of main" }))],
      ["Title and action", card({}, cardHeader({ title: "Relations", meta: "2 issues", actions: secondaryButton("Add", { glyph: "plus" }) }))],
      ["Led", card({}, cardHeader({ lead: agentAvatar("Builder", { size: 24, state: "working" }), title: "Builder", meta: "works on it now", actions: secondaryButton("Pause") }))],
      ["Marked", card({}, cardHeader({ title: "Kubernetes", mark: statusWord("success", "circle-check", "Healthy", { size: "s" }), meta: "reported 2 minutes ago" }))],
      ["Section", card({}, cardSection("Objects", "12 in the release"))],
      ["Footer", card({}, cardFooter(secondaryButton("Cancel"), primaryButton("Save")))], ["Footer, a note", card({}, cardFootnote("Each repository checks its own history, under its Publication setting."))],
      ["Words, with a footer", card({ title: "Clone", meta: "over HTTPS" },
        cardBody(h("p", { class: "muted-paragraph" }, "Git asks for a user name and a password. The password is a personal token of yours, or a credential this page makes for an hour.")),
        cardFooter(secondaryButton("Cancel"), primaryButton("Save")))],
      ["Large", card({ large: true, title: "Where it went", meta: "Click a column to sort by it" }, cardBody("One of the few cards that a page of figures is made of."), cardFootnote("Its foot says what is worth knowing of them."))],
      ["Large, a table", card({ large: true, title: "By agent" }, table("By agent", ["Agent", { name: "Tasks", number: true }], tableBody([["Builder", "24"], ["Reviewer", "15"]].map(([name, tasks]) => tableRow([cell(name), numberCell(tasks)])))), cardFootnote("A task ends at its agent’s cap."))],
      ["A notice at its head", card({}, notice("danger", "/cobranch.yaml doesn’t parse at 9f3c2e1", "Its jobs run nothing at this head until it does."),
        factsOf(facts()))],
      ["Rows", card({ title: "Members", meta: "3 people", actions: secondaryButton("Add", { glyph: "plus" }) }, listOf([noa(),
        listRow({ lead: personAvatar("Rosa Diaz", { size: 32 }), title: "Rosa Diaz", meta: "rosa · here yesterday" }, rowAside("Admin"), iconButton("ellipsis", "More for Rosa Diaz")), passed()]))],
      ["A form", card({ title: "Profile", onsubmit: (e) => e.preventDefault() }, cardBody([formField("Name", textField({ size: "l", value: "Noa Levi" }), "As everyone here reads it."),
        formField("Username", textField({ size: "l", value: "noa" }), "People and agents name you by it.")]), cardFooter(secondaryButton("Cancel"), primaryButton("Save", { type: "submit" })))],
      ["Nothing yet", card({ title: "Files" }, noFile())],
      ["Cards in a card", card({ title: "ACME-42" }, factsOf(facts()), card({ title: "Files" }, noFile()), card({ title: "Relations", meta: "1 issue", actions: secondaryButton("Add", { glyph: "plus" }) }, listOf(commit())))],
      ["A document’s cards", card({}, fileDocument(renderedFrame("<h2>Where to clone from</h2>" + card({ title: "Clone", meta: "over HTTPS" },
        cardBody("Git asks for a user name and a password. The password is a personal token of yours, or a credential this page makes for an hour.")).outerHTML)))])),
  section("Settings cards", "One part of the settings: its title over a line on what it is about, with what can be done here at the end of the header. It holds what the part is set to as Sentences, or how it stands as a Status sentence, over rows of what it knows. It may be those rows alone, with a Search field in the header once they are too many to read at a glance. A page about one thing, such as an environment, is one of these, whose Card parts each say one thing of it. Its foot says what else there is to know, and may end in an action.",
    [["Settings card", "settingsCard()"], ["Card part", "cardPart()"], ["Facts side by side", "factsAcross()"]],
    () => states(["Sentences", settingsCard({ title: "General", about: "What the organization is called, and who finds it.", foot: "Deleting the organization removes its repositories, issues and artifacts for good. It asks for its name first.", footAction: destructiveButton("Delete organization") },
      sentences(sentence("It is called ", editableWord("Name", "Acme", { save: asIs, field: typedName }), ", and its address is ", editableWord("Address", "cobranch.example/acme", { code: true, save: asIs, field: typedName }), "."),
        sentence("It is ", editableWord("Visibility", "private", { opens() {} }), ": only its members see that it exists.")))],
      ["Rows under a state", settingsCard({ title: "Going public", about: "Before the organization opens to everyone, Cobranch reads what it would publish for secrets. You decide each finding.", actions: [ghostButton("Preview as a visitor", { size: "m", glyph: "eye" }), secondaryButton("Check again", { size: "m" })],
        foot: "Each repository checks its own history, under its Publication." }, statusSentence("warning", "circle-alert", "1 finding to decide.", "Checked 2 hours ago, by you. Mark it fixed, or dismiss it."),
      listOf([listRow({ glyph: "triangle-alert", title: "npm token", meta: "ACME-38, a comment in its chat · Pattern npm-token", wrapped: true }, secondaryButton("Decide", { menu: true })),
        listRow({ glyph: "circle-check", title: "Its history", meta: "1,204 files, 312 commit messages and 4 annotated tags", wrapped: true }, statusWord("success", "circle-check", "Clean"))], { flush: true }))],
      ["Rows alone", settingsCard({ title: "Members", about: "People, and what they may do.", actions: [searchField("Filter people", () => {}), primaryButton("Invite someone", { size: "l", glyph: "plus" })] },
        listOf([listRow({ lead: personAvatar("Noa Levi", { size: 32 }), title: "Noa Levi", meta: "noa · joined Dec 2026", wrapped: true }, valueButton("Member, Release manager", { size: "xs", menu: true }), iconButton("ellipsis", "More for Noa Levi", { "aria-haspopup": "menu" })),
          listRow({ lead: personAvatar("Dana Mor", { size: 32 }), title: "Dana Mor", meta: "dana · joined Nov 2026", wrapped: true }, rowAside("Guest"))], { flush: true }))],
      ["Parts", settingsCard({ title: "production", about: "Delivers main.", actions: [ghostButton("Pause", { size: "l", glyph: "pause" }), secondaryButton("Deliver again", { size: "l", glyph: "refresh-cw" })] },
        cardPart("What it ran before", historyOf("Deliveries", [historyStep({ state: "holds", title: "Show pushes as they land", href: "#", code: h("code", {}, "8d10c4e"), words: "14 minutes ago · #215 · push", took: "22 s" })]), ghostButton("Older deliveries")),
        cardPart("What waits", cardNote("Nothing.")),
        cardPart("Where it runs", factsAcross(fact("Namespace", "storefront-production", { code: true }), fact("Address", h("a", { href: "#" }, "storefront.example.com"), { code: true }), fact("Branch", "main", { code: true }))))])),
  section("Report cards", "How one part of a thing went, such as a root of a delivery: what became of it, in a sentence that its name opens, over a line about it, with its state across from them. Under that are the facts of its kind in a strip, and what it changed.",
    [["Report card", "reportCard()"]],
    () => states(["Changes", reportCard({ glyph: "layers", name: "infra", says: "changed two resources and added one.", about: "The plan’s values are never shown.", mark: pill("Applied", { tone: "success" }), facts: [fact("Depends on", "network", { code: true })] },
      objectChanges("What infra holds", [objectChange({ tone: "success", glyph: "plus", name: "google_storage_bucket.docs", word: "Added" }), objectChange({ tone: "warning", glyph: "pencil", name: "google_cloud_run_service.api", detail: "template", word: "Changed" })]), ghostButton("Show 12 without a change", { size: "s" }))],
    ["Facts alone", reportCard({ glyph: "box", name: "storefront", says: "is at revision 12, deployed.", mark: pill("Deployed", { tone: "success" }), facts: [fact("Release", "storefront", { code: true }), fact("Chart", "storefront 1.4.0", { code: true })] })],
    ["Not started", reportCard({ glyph: "boxes", name: "storefront", says: "waits for infra.", mark: pill("Waiting", { tone: "neutral" }) })])),
  section("Lists", "List holds rows, each one thing: its title over what more there is to say, and at its end how it stands and what can be done. Pointing at a row tints it, and the one that a pane or a form shows is picked; no line divides them. A row about a thing leads with its icon in a square, or with a picture of the file. A row of one line says the rest beside its title. What is longer than its line is cut, and shows whole under the pointer; a setting's words, and those a page says nowhere else, wrap. An Event is what someone did, and when. On a line, a day of what agents did runs from face to face: each names what it was about, says more under it where there is more to say, and ends with what it needs and what it cost. Where a day is of many people and many repositories, the icon of what happened stands in the face’s place, and each ends with its repository. On its page, what others said to the viewer stands on the page’s own ground, with their words under it.",
    [["List row", "listOf() listRow() rowAside()"], ["Event", "eventsOf() eventRow() eventSubject()"]],
    () => states(["Default", card({}, listOf(noa()))], ["Hover", card({}, listOf(noa({ "data-held": "hover" })))], ["Selected", card({}, listOf(noa({ selected: true })))], ["Focus", card({}, listOf(noa({ href: "#", whole: true, "data-held": "focus" })))],
      ["A branch", card({}, listOf(listRow({ glyph: "git-branch", title: "feature/search", href: "#", code: true, mark: iconButton("copy", "Copy branch name"), meta: ["#412 · ", principal(null, "Noa Levi", { href: "#" }), " wants to merge 4 commits into main"] },
        pill("Ready", { tone: "success" }), principalFace(personAvatar("Noa Levi")))))],
      ["A file", card({}, listOf(listRow({ picture: shot, title: "checkout.png", href: "#", code: true, meta: "240 KB · added by Noa Levi 2 hours ago" }, ghostButton("Open"), iconButton("ellipsis", "More for checkout.png"))))],
      ["A setting", card({}, listOf(listRow({ title: "Delete this repository", wrapped: true, meta: "Its branches, runs, issues’ links and settings go for good, and its address is free for another. It asks for the name first." }, destructiveButton("Delete"))))],
      ["One line", card({}, listOf(passed()))], ["One line, hover", card({}, listOf(passed({ "data-held": "hover" })))],
      ["A commit", card({}, listOf(commit()))],
      ["A requirement, whose words wrap", card({}, listOf(listRow({ lead: statusIcon("danger", "list-x"), line: true, wrapped: true,
        title: "Left the merge queue: feature/search and main both change docs/brand.mdx and css/site.css: merge main into feature/search, resolve them, and push it again" }, rowAside("2 hours ago"))))],
      ["Whose menu stands in the place of its time while it is pointed at", card({}, listOf([passed(), passed({ title: "lint", menu: iconButton("ellipsis", "More for lint", { size: 24 }) })]))],
      ["Outside a card", listOf(listRow({ title: "Acme", meta: "as Member, until Jan 1", wrapped: true }, secondaryButton("Accept")), { flush: true })],
      ["Events", card({ title: "Activity" }, eventsOf([
        eventRow({ face: personAvatar("Noa Levi"), name: "Noa Levi", when: said("2026-12-29T08:00:00Z", "2 hours ago") }, " pushed 1 commit to feature/search, and asked for a review of it"),
        eventRow({ face: agentAvatar("Reviewer"), name: "Reviewer", when: said("2026-12-29T08:00:00Z", "2 hours ago") }, " approved 9f3c2e1"),
        eventRow({ name: "Noa Levi", when: said("2026-12-29T08:00:00Z", "2 hours ago") }, " moved it to In review")]))],
      ["Events on a line", eventsOf(deeds(), { onLine: true })], ["Events of several repositories, on a line", eventsOf(changes(), { onLine: true })],
      ["Events on their page", eventsOf(mentions(), { onPage: true })])),
  section("Lists on a page", "A list that is what its page holds stands on the page's own ground, under a Lead sentence. Its row says what the thing is, who made it, a line on what is in it and how it stands, and rises off the page under the pointer. A press anywhere on it opens the thing, but on another link that it holds. The line in its middle may be a Line of stops, which takes no more room than its dots. On a phone it goes, and a line parts the rows. A list whose rows say there what no other place does stacks instead, wherever it is narrow: each part of a row takes a line of its own, with how the thing stands across from its title. Its words may have a note under them, such as why the thing failed.",
    [["List row on its page", "listOf(rows, { onPage: true }) listRow({ words })"], ["One that stacks", "listOf(rows, { onPage: true, stacks: true }) listRow({ number, face, words, note })"]],
    () => states(["Default", listOf([report(), report({ title: "The merge queue, step by step", words: null })], { onPage: true })], ["Hover", listOf(report({ "data-held": "hover" }), { onPage: true })],
      ["Dots in its middle", listOf(movingRows(), { onPage: true })], ["One that stacks", listOf([ran(), ran({ "data-held": "hover" }), failedPreview()], { onPage: true, stacks: true })])),
  section("What waits for you", "Waiting card is a thing that waits for the viewer: whose it is, which one, and why it waits, with how far it got under that. What settles it stands at its end, done at once where one press is enough, and one that leads to where it is done otherwise. On a phone why it waits comes first, in its colour, the line is dots, and the buttons take the card\u2019s width. A List title stands over cards or rows on the page\u2019s own ground, and says how many there are. A row of what moves without the viewer keeps its dots on a phone, where who is behind it leads it.",
    [["Waiting card", "waitingCards() waitingCard()"], ["List title", "listTitle()"], ["List row of what moves", "listOf(rows, { onPage: true, moving: true }) rowStanding()"]],
    () => states(["List title", listTitle("Needs you", 3)], ["Waiting cards", waitingCards("What needs you", waiting())], ["What moves", listOf(landing(), { onPage: true, moving: true })])),
  section("Covers", "Cover card is a thing that people open to read, under a cover that tells its kind at a glance: a sheet drawn as one of that kind looks. It says what it is, where it belongs and who may read it, then its title, a line on what is in it, who made it and when. It rises under the pointer, and a press anywhere on it opens the thing, but on another link that it holds. One that its viewer can't open has a lock for a cover, and opens nothing.",
    [["Cover", "cover()"], ["Cover card", "coverCard() coverCards()"]],
    () => states(["Each kind", coverCards([covered("document", "Document", "info", "Push worker design", "How a push waits for the worker"), covered("diagram", "Diagram", "warning", "From a push to production", "Every stop of a branch, and who waits at it"),
      covered("report", "Report", "success", "Load test report", "500 pushes a minute for an hour"), covered("page", "Page", "neutral", "The merge queue, step by step", "What the queue does with a branch"),
      covered("file", "File", "neutral", "Load test, 500 pushes a minute", "The raw figures of an hour"), covered("listed", "Document", "info", "Salaries, 2027", "You may see that it exists, not open it.")])],
      ["Hover", coverCards([covered("document", "Document", "info", "Push worker design", "How a push waits for the worker", { "data-held": "hover" })])])),
  section("Beside a page", "Side section is something to know that stands beside what a page holds, on the page's own ground: who sees an artifact, what it belongs with, or the branches and the files of an issue in its side panel. Beside its small title may stand a count, and an action at the end. It holds a list, whose rows are closer than a card's, Events, or Side lines, or a line of words where there is none. A Side line is an icon and a few words, or a thing's key and its name, which open it; ahead of them may stand how it relates to the thing beside it, in red where that is in the way, and at its end how it stands, or what copies it. Its menu shows once the line is pointed at or the keyboard is there. Its icon is in an agent's violet where an agent made what the line names.",
    [["Side section", "sideSection() sideHeader()"], ["Side line", "sideLines() sideLine() sideNote() sideAside()"], ["Standing", "standings() standing()"]],
    () => states(["A list", sideSection({ title: "Who sees it", action: ghostButton("Change", { size: "xs" }) }, listOf([listRow({ lead: statusDisc("neutral", "building-2"), title: "Everyone in Acme" }, rowAside("Can view")), listRow({ lead: personAvatar("Noa Levi", { size: 32 }), title: "Noa Levi" }, rowAside("Editor"))], { flush: true }))],
      ["Lines", sideSection({ title: "It belongs with" }, sideLines([sideLine("git-branch", h("code", {}, "feature/push-worker"), { byAgent: true, end: iconButton("copy", "Copy branch name") }), sideLine("folder-git-2", h("code", {}, "storefront"))]))],
      ["A count and an action", sideSection({ title: "Fixed by", meta: "1 branch", action: ghostButton("Link one", { size: "xs", glyph: "plus" }) }, sideLines([sideLine("git-branch", h("code", {}, "acme-7-push-worker"), { href: "#", end: pill("Ready", { tone: "success" }) })]))],
      ["Things by their keys", sideSection({ title: "Relations", meta: "2 issues" }, sideLines([related("Blocked by", "ACME-5", "Move the key secret", "octagon-alert", { danger: true }), related("Related to", "ACME-9", "Say when a push waits for a person", "circle")]))],
      ["Hover", sideLines([related("Blocks", "ACME-9", "Say when a push waits for a person", "circle", { "data-held": "hover" })])],
      ["Few words at the end", sideSection({ title: "Files", meta: "1 file" }, sideLines([sideLine("paperclip", h("code", {}, "crash.log"), { href: "#", end: sideAside("2.0 KiB", icon("users", "Everyone who reads this issue opens it")) })]))],
      ["Standings", h("div", { class: "specimens-aside" }, sideSection({ title: "Now" }, standings(standing("rocket", "main is live", "8d10c4e runs in production since 14:20", { tone: "success", href: "#" }),
        standing("git-branch", "12 branches", "2 need you, and 1 is in the queue", { noteTone: "warning", href: "#" }), standing("circle-dot", "6 issues open", "1 is blocked", { href: "#" }))))],
      ["Standings, one failed", h("div", { class: "specimens-aside" }, sideSection({ title: "Now" }, standings(standing("circle-x", "main is not live", "The delivery of 8d10c4e failed 12 minutes ago", { tone: "danger", href: "#" }),
        standing("git-branch", "Only main", "No branch is open", { href: "#" }), standing("circle-dot", "No issues open", null, { href: "#" }))))],
      ["A Standing that leads nowhere", h("div", { class: "specimens-aside" }, sideSection({ title: "Now" }, standings(standing("rocket", "main is on its way", "8d10c4e goes to production", { tone: "info" }))))],
      ["None yet", sideSection({ title: "Fixed by" }, sideNote("No branch yet. Push one whose name holds acme-7."))])),
  section("Facts", "Fact is one property of a card's thing: its name, then its value, which wraps beside it. The names share a column, as wide as the widest. A value is words, code, whoever it is, or the button that changes it, Mixed where several things differ, and in grey what the thing lacks. In a panel or a side column they stand on its own ground, closer to each other. Side card holds a few of them beside what its page is about, or figures, which stand under one another at its end.",
    [["Fact", "factsOf() sideFacts() fact() mixedValue() noValue()"], ["Side card", "sideCard() figuresOf()"]],
    () => states(["Default", card({}, factsOf(facts(),
      fact("Priority", valueButton("High", { size: "xs", menu: true, "aria-label": "Priority: change it" })), fact("Status", mixedValue())))],
      ["In a panel", sideFacts(fact("Status", valueButton([statusIcon("info", "eye", null, { size: 14 }), "In review"], { size: "xs", "aria-label": "Status: change it" })), fact("Size", noValue("No size")), fact("Priority", mixedValue()), fact("Namespace", "storefront-main", { code: true }), fact("Opened", "Dec 29 by Noa Levi", { muted: true }))],
      ["Side card", h("div", { class: "specimens-aside" }, sideCard("Task #231", null, factsOf(fact("Agent", principal(agentAvatar("Builder"), "Builder")), fact("Branch", [icon("git-branch"), link(h("code", {}, "#424"), "#"), iconButton("copy", "Copy branch name")]), fact("Started", "6 minutes ago"))))],
      ["Side card, of figures", h("div", { class: "specimens-aside" }, sideCard("Spend", [h("strong", {}, "$0.74"), " of $8.00"], shareMeter("Spent of its cap", 0.09, null, { tone: "ai", fill: true }), figuresOf(fact("Input tokens", "412,806"), fact("Tool calls", "7"))))])),
  section("Hints", "Words on the page itself that help whoever looks for what isn’t there, such as which condition of a filter to take away. What is wrong, or waits, is a notice instead.",
    [["Hint", "hint()"]],
    () => states(["Hint", hint("lightbulb", "Without ", h("strong", {}, "Status is Blocked"), ", four issues match.")])),
  section("Wells", "Well is a sunken part of a card or a notice: a few words that read apart from the rest, or lines as they are written. A code chip in it is on the surface, which sets it apart there too. In a notice, whose ground is tinted already, the well is on the surface instead.",
    [["Well", "well()"]],
    () => states(["Words", card({}, cardBody(well(["Merged by itself once ", codeChip("main"), " is delivered"])))],
      ["Code", card({}, cardBody(well("git clone https://git.cobranch.example/acme/website.git\ncd website", { code: true })))],
      ["Code in a notice", noticeWith({ tone: "danger", title: "/cobranch.yaml doesn’t parse at 9f3c2e1", beneath: well("line 12: jobs.test.steps is a list, and got a map", { code: true }) })])),
  section("Notices", "What a page, a card or a form says about itself, in the tone of what it says: an icon, one line or a title over its words, and what can be done about it at the end. Danger is an alert, and the others are read out when there is time. AI is an agent's own note, or Cobranch's where a model wrote for it, and leads with the agent's face where one speaks. A dismissible one ends in an x.",
    [["Notice", "notice() noticeWith() failure()"]],
    () => states(...Object.entries(lines).map(([tone, words]) => [toneNames[tone], notice(tone, null, words)]),
      ...Object.entries(titled).map(([tone, [title, words, action]]) => [toneNames[tone] + ", titled", notice(tone, title, words, action ? secondaryButton(action) : null)]),
      ["Dismissible", notice("danger", "Your theme wasn’t saved", "It stays as you set it here; choose it again to retry.", iconButton("x", "Dismiss"))],
      ["Led by a person", noticeWith({ tone: "info", lead: personAvatar("Maya Peretz", { size: 32 }), title: "Maya Peretz asked to join Acme", text: "maya@example.com, 2 hours ago" }, secondaryButton("Decline"), secondaryButton("Accept"))],
      ["Led by an agent", noticeWith({ tone: "ai", lead: agentAvatar("Builder", { size: 32 }), title: "Builder’s plan waits for a yes",
        text: "Move the search’s index into a table of its own, in two branches. The plan binds Builder: for more, it posts a new one.", beneath: [primaryButton("Approve"), secondaryButton("Answer or ask for changes")] })])),
  section("Empty states", "What a list, a page or a pane shows with nothing in it: what is missing, what would fill it, and the action that does. It stands in a card, from the left as everything else reads, or in the middle of a wide card that it has to itself, such as a transcript’s, and its disc is neutral unless it is good news or a failure. A large one stands in the middle of the page itself, in place of all that the page would show. Ways forward are the few things a first visit can do, a card each, one of them primary.",
    [["Empty state", "emptyState() emptyCard()"], ["Ways forward", "waysForward()"]],
    () => states(["Nothing yet", emptyCard("circle-dot", "No issues yet", "An issue says what will be true once it is done. Branches link to it, and their merge closes it.", primaryButton("New issue", { size: "m" }))],
      ["All clear", card({}, emptyState("circle-check", "You’re all caught up", "Reviews, plans and findings that wait for you show here.", null, { tone: "success" }))],
      ["A failure", card({},
        emptyState("triangle-alert", "This page can’t be shown", "Cobranch didn’t answer. What you wrote is still here.", secondaryButton("Try again", { size: "m" }), { tone: "danger" }))],
      ["Centred", card({}, emptyState("clock", "Nothing yet", "Each step shows here as it works.", null, { centred: true }))],
      ["Large, for all that a page would show", emptyState("user", ["No one goes by ", h("code", {}, "@nobody"), " here."], "Either the name is free, or it belongs to someone you share no organization with.", null, { large: true })],
      ["Under a header", card({ title: "Queue" }, emptyState("clock", "No tasks queued", "Tasks wait here until Builder starts them."))],
      ["Ways forward", waysForward(emptyState("plus", "Create a repository", "Start empty, or with a README that says what it is for.", primaryButton("New repository", { size: "m" }), { tone: "info" }),
      emptyState("bot", "Bring an agent in", "It clones, writes and opens branches like anyone else here.", secondaryButton("New agent", { size: "m" }), { tone: "ai" }),
      emptyState("users", "Invite people", "By email. They join as soon as they sign in.", secondaryButton("Invite", { size: "m" })))])),
  section("Status sentences", "The state of the thing a page or a card is about, said as a sentence: how it stands, in its tone, then why, and at its end the one thing to do about it. The disc says nothing by itself, so the words carry the state.",
    [["Status sentence", "statusSentence()"]],
    () => states(...stands().map(([tone, ...stand]) => [toneNames[tone], statusSentence(tone, ...stand)]),
      ["Status over rows", card({}, statusSentence("warning", "triangle-alert", "Behind main.", "Nine commits landed since it started.", secondaryButton("Update", { size: "m" })),
        listOf([passed(), listRow({ lead: statusIcon("neutral", "clock", "Waiting"), title: "One approval of two", line: true })]))])),
  section("Lead sentences", "How what a page lists stands, under its title, and on a phone the page's largest text. It says how much there is, then, muted, the parts that matter. A part with a dotted line under it is a link: it narrows the list to what it stands for, or opens the one thing it names. What waits for a person is in the warning's ink.",
    [["Lead sentence", "leadSentence() showLead()"]],
    () => states(["With parts", leadSentence("11 issues are open.", [{ words: "Three are being built", key: "in_progress", href: "#" }, ", ", { words: "two wait in review", key: "in_review", href: "#" }, ", ", { words: "KF-42", key: "blocked", href: "#", code: true },
      " is blocked, and ", { words: "two wait for a person", key: "needs_you", href: "#", waits: true }, "."])],
      ["All of it in one part", leadSentence("Two issues are open.", [{ words: "Both wait for a person", waits: true }, "."])],
      ["With a state in its tone", leadSentence(["main is ", { words: "live", tone: "success" }, "."], ["b82f0e6 runs in production since 14:20."], { tag: "h2" })],
      ["With a file\u2019s path", leadSentence("Three agents work for this repository alone.", ["They change only when main\u2019s ", h("code", {}, "/cobranch.yaml"), " does."])],
      ["Alone, a section's title", leadSentence("No issue is open.", [], { tag: "h2" })])),
  section("Headers", "Page header is the one title of a page, with a line on what the page holds or where it stands, and what can be done here, primary last. The avatar of whom the page is about leads it, a line that is too long for its room is cut and shows whole under the pointer, a branch's name is in code type, Large is for a place that holds pages of its own, such as a repository, whose name leads them all and gives way on a phone to a sentence on how it stands, and a task's page tells under a larger title where it came from and how long it worked. The page of one thing to read, such as an artifact, has its facts under a larger title instead: what it is, which on a phone stands over the title, then who wrote it and when. Its buttons are of size m, or l under a task's larger title. A Hero whose page lists things may end in the button that makes one more. Section header is the same for a group of cards. Panel is the whole of a page without a shell around it, under the logo, and its buttons are of size l, as wide as it.",
    [["Hero", "hero() pageHero()"], ["Page header", "pageHeader() factsHeader() pageTitle()"], ["Section header", "sectionHeader() sectionTitle()"]],
    () => states(["Hero", hero("Two branches wait for your review.", "Everything else moves by itself.", { over: "Good morning, Noa · Friday, 26 June" })],
      ["Hero, which greets", hero("Three things need you.", "Two agents are at work, and main is live.", { greeting: "Good afternoon, Arik", waits: true })],
      ["Hero, the rest waits", hero("Production runs 8d10c4e.", "Its next delivery waits for a yes.", { over: "storefront · main", waits: true, actions: [primaryButton("Review the plan", { size: "m" }), secondaryButton("Open the delivery", { size: "m" })] })],
      ["Hero, a control at its end", hero("December so far: 42 tasks and $41.20.", "Spend is 12% under November at this day.", { end: segmentedControl("Period", [{ value: "", words: "This month" }, { value: "last-month", words: "Last month" }], "", () => {}) })],
      ["Hero, on somebody", hero("Builder is working on KF-65.", null, { size: "m", lead: agentAvatar("Builder", { size: 64, state: "working" }), under: "Works issues to Delivered. It holds four issues.", end: aiButton("Give it work", { size: "l", glyph: "sparkles" }) })],
      ["Hero, a person", hero("Noa Levi", h("code", {}, "@noa"), { lead: personAvatar("Noa Levi", { size: 88 }), under: "A Developer in Acme.", underWaits: "One branch of Noa\u2019s waits for your review." })],
      ["Hero, M", hero("rotate.go changed 2 hours ago.", "Noa Levi: keep the old key alive until its grace ends.", { size: "m" })],
      ["Hero, M, toned", hero("ci/test failed after 2 min 14 s.", "1 of 49 tests failed.", { size: "m", leadTone: "danger", end: primaryButton("Run it again", { size: "l", glyph: "refresh-cw" }) })],
      ["Hero, medium, for one thing among others", hero([h("code", {}, "production"), " runs ", h("code", {}, "8d10c4e"), "."], "It is healthy.", { size: "m", under: "Two other environments are live, and one is being delivered.", tone: "success" })],
      ["Hero, all that a page says", pageHero("Cobranch doesn’t answer.", "It has tried for 40 seconds, and tries again by itself.", primaryButton("Try now", { size: "l", glyph: "refresh-cw" }), "Next try in 8 seconds")],
      ["Hero, with what makes one more", hero("Twenty-one artifacts by people and agents.", "Six are new this week.", { end: primaryButton("Add an artifact", { size: "m", glyph: "plus" }) })],
      ["Title", pageHeader({ title: "Artifacts" })],
      ["Said, with actions", pageHeader({ title: "Agents", description: "Actors like people: each has its own name, its own access and its own work.", actions: [secondaryButton("Quotas", { size: "m" }), primaryButton("New agent", { size: "m" })] })],
      ["Led by an actor", pageHeader({ lead: agentAvatar("Builder", { size: 40, state: "working" }), title: "Builder", mark: [pill("Agent", { tone: "ai" }), statusWord("ai", "loader-circle", "Working", { size: "s" })], cut: true,
        description: "Anthropic · Claude Opus · added by Maya Peretz · Writes the change that each issue asks for, on a branch of its own", actions: [secondaryButton("Edit", { size: "m" }), primaryButton("Assign an issue", { size: "m" })] })],
      ["A branch", pageHeader({ glyph: "git-branch", title: "feature/push-worker", code: true, mark: [iconButton("copy", "Copy branch name"), pill("Ready to merge", { tone: "success" })],
        description: "#412 · into main · 4 commits · updated 2 minutes ago by Noa Levi", actions: [secondaryButton("Environment", { size: "m" }), primaryButton("Merge", { size: "m" })] })],
      ["Large, a branch, whose marks stand over it on a phone", pageHeader({ large: true, marksOver: true, title: "feature/push-worker", mark: [h("code", {}, "#412"), iconButton("copy", "Copy branch name"), pill("Ready to merge", { tone: "success" })] })],
      ["Large, a repository", pageHeader({ large: true, title: "website", code: true, mark: pill("Private", { glyph: "lock" }), description: "The shop's pages, and the service that serves them.",
        standing: [h("strong", { class: "tone-success" }, "main is live"), ". 8d10c4e runs in production since 14:20."], actions: [secondaryButton("Clone", { size: "m", menu: true }), iconButton("settings", "Settings", { size: 36 })] })],
      ["A task, told", pageHeader({ title: "Speed up checkout", mark: pill("Working", { tone: "ai" }), story: ["Its second task on ", link(h("code", {}, "KF-65"), "#", { inSentence: true }), ", which Noa Levi assigned. It has worked for 6 minutes."],
        actions: [secondaryButton("Open branch", { size: "l", glyph: "git-branch" }), dangerButton("End this task", { size: "l" })] })],
      ["An artifact", factsHeader({ title: "Push worker design", marks: [pill("Document", { tone: "info" }), softButton("Version 3 of 3", { size: "xs", menu: true })], facts: [[principal(agentAvatar("Builder"), "Builder"), " wrote it on Jun 24"], "Noa Levi changed it 40 minutes ago"],
        actions: [secondaryButton("Edit", { size: "m", glyph: "pencil" }), primaryButton("Share", { size: "m", glyph: "users" })] })],
      ["Section", sectionHeader("Deleted branches")],
      ["Section, with an action", sectionHeader("Webhooks", "Cobranch tells these addresses when something happens here.", secondaryButton("New webhook"))],
      ["Panel", panel({ title: "This page didn’t load", text: "The server ran into a problem. Try again in a moment." }, panelButtons(secondaryButton("Try again", { size: "l" })))])),
  section("Arrivals", "Arrival is the page of whoever comes in: signing in, the first organization, and letting an app in. What Cobranch is for stands beside its Panel, and where there is no room for both, the mark alone over it; on a phone the Panel is the page itself. The Panel has no logo then, or, for an app, the App and person. What it asks is one form, or several things under titles, with “or” between two of which its viewer does one, and its foot says who is signed in. A Way in is a link through an identity provider, by its first letter, or as a demo user, by their avatar. Invitations say who asks for the viewer, each over its two answers.",
    [["Arrival", "arrival()"], ["Panel", "panel() panelForm() panelSection() panelButtons() panelOr() panelNote() panelViewer()"], ["Way in", "waysIn() wayIn()"], ["Ink tile", "inkTile()"], ["App and person", "appAndPerson()"], ["Invitation", "invitations() invitation()"]],
    () => [states(["Way in", waysIn([wayIn({ lead: "GitHub", name: "Continue with GitHub", href: "#" })])], ["Way in, pointed at", waysIn([wayIn({ lead: "GitHub", name: "Continue with GitHub", href: "#", "data-held": "hover" })])],
      ["Way in, focused", waysIn([wayIn({ lead: "GitHub", name: "Continue with GitHub", href: "#", "data-held": "focus" })])], ["Way in, last time’s", waysIn([wayIn({ lead: "Google", name: "Continue with Google", end: pill("last time", { tone: "success" }), href: "#" })])],
      ["Way in, a demo user", waysIn([wayIn({ lead: personAvatar("Noa Levi", { size: 24 }), name: "Noa Levi", end: h("code", {}, "noa"), href: "#" })])], ["Ink tile", h("div", { class: "specimens-row" }, inkTile({ glyph: "square-terminal" }), inkTile({ name: "Acme" }), inkTile({ name: "Acme", small: true }))],
      ["App and person", appAndPerson(personAvatar("Noa Levi", { size: 40 }))], ["Panel, under them", panel({ lead: appAndPerson(personAvatar("Noa Levi", { size: 40 })), centred: true, title: "Claude Code wants to act as you", text: "If you allow it, Claude Code uses Cobranch as you." },
        well(factsOf(fact("App", "Claude Code"), fact("From", "claude.ai"))), panelButtons(primaryButton("Allow", { size: "l" }), secondaryButton("Not now", { size: "l" })), panelNote("You can end its access at any time in your account.", { centred: true }))]),
    h("div", { class: "specimens-scrolled specimens-arrival" }, arrival({ lead: "One place for the code,", rest: "the issues and the agents.", line: way("small") },
      panel({ lead: null, title: "Where will you work?", text: "An organization holds repositories, issues and agents." },
        invitations("Two organizations invited you", [invitation("Acme", "As Developer, to noa@example.com, until January 5", primaryButton("Join"), secondaryButton("Decline")), invitation("Orchard", "As Viewer, to noa@example.com, until January 9", secondaryButton("Join"), secondaryButton("Decline"))]),
        panelNote(["You asked to join ", h("strong", {}, "Umbrella"), ". Its managers answer."], { waits: true }), panelOr(),
        panelForm({ onsubmit: (e) => e.preventDefault() }, panelSection("Start one of your own", { meta: "You created 1 of 3" }, formField("Name", textField({ size: "l" })), panelButtons(secondaryButton("Start it", { size: "l" }), secondaryButton("Ask to join another", { size: "l" })))),
        panelNote("Step 2 of 2."), panelViewer(personAvatar("Noa Levi"), "Noa Levi", ghostButton("Your settings"), ghostButton("Sign out"))), ["Cobranch is a Kfirs project", "·", "© 2026 Arik Kfir"]))]),
];
