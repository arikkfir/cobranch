// Tests of the component builders as a whole (lib/ui/): each loads without the REST API's client, so a test draws it
// with the stand-in for the page's elements alone, and what a builder draws no page or module of lib/ writes by hand.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";

const assets = new URL("../public/assets/", import.meta.url);
const builders = readdirSync(new URL("lib/ui/", assets)).filter((f) => f.endsWith(".js")).map((f) => "lib/ui/" + f);

test("no builder loads the REST API's client", () => {
  // loadedBy are the modules module loads: those it imports, and those they do.
  const loadedBy = (module, seen = new Set()) => {
    if (seen.has(module)) return seen;
    seen.add(module);
    for (const [, path] of readFileSync(new URL(module, assets), "utf8").matchAll(/^import .*?"(\.[^"]+)";/gms)) loadedBy(new URL(path, new URL(module, assets)).href.slice(assets.href.length), seen);
    return seen;
  };
  for (const module of builders) assert.ok(!loadedBy(module).has("lib/api.js"), module);
});

// drawn are the classes that tell what a builder draws, by the builder a page calls instead of writing them, then the class
// of its whole where that is a common word too, which counts only as an element's class. A frame draws with React, in a
// worker that can't import these (frames/starlight.js).
const drawn = [
  ["pill", "pill-[a-z]+", "pill"], ["statusWord", "status-word(?:-[a-z]+)*"], ["statusIcon", "status-icon(?:-[a-z0-9]+)*"], ["statusDisc", "status-disc(?:-[a-z0-9]+)?"],
  ["codeChip", "code-chip"], ["key", "kbd"], ["personAvatar", "avatar-(?!stack)[a-z0-9-]+", "avatar"], ["avatarStack", "avatar-stack(?:-[0-9]+)?"], ["principal", "principal-(?:name|face)", "principal"],
  ["agentChips", "agent-chips"], ["agentChip", "agent-chip(?:-[a-z]+)?"], ["agentGlance", "agent-glance(?:-[a-z]+)?"], ["principalCard", "principal-card-[a-z]+"], ["noticeWith", "notice-(?:text|title|beneath)", "notice"], ["pageHeader", "page-header(?:-[a-z]+)?"], ["sectionHeader", "section-header(?:-[a-z]+)?"], ["panel", "panel-(?:text(?:-centred)?|title)", "panel"], ["panelForm", "panel-form"], ["panelSection", "panel-section(?:-[a-z]+)?"], ["panelButtons", "panel-buttons"], ["panelOr", "panel-or"],
  ["panelNote", "panel-note(?:-[a-z]+)?"], ["panelViewer", "panel-viewer(?:-name)?"], ["waysIn", "ways-in"], ["wayIn", "way-in(?:-[a-z]+)?"], ["inkTile", "ink-tile(?:-small)?"], ["appAndPerson", "app-and-person(?:-[a-z]+)?"], ["invitations", "invitations-[a-z]+", "invitations"], ["invitation", "invitation-[a-z]+", "invitation"],
  ["arrival", "arrival-[a-z]+", "arrival"],
  ["card", "(?!)", "card"], ["cardHeader", "card-(?:header|title|meta|actions|large)"], ["cardSection", "card-section(?:-title)?"], ["cardBody", "card-body"], ["cardFooter", "card-footer"], ["cardFootnote", "card-footnote"],
  ["listOf", "list-(?:flush|on-page|stacks|moving)", "list"], ["listTitle", "list-title(?:-count)?"], ["rowStanding", "row-standing"], ["waitingCard", "waiting-card(?:-[a-z]+)?"], ["waitingCards", "waiting-cards"], ["listRow", "list-row(?:-(?:line|menued|wrapped|icon|picture|text|title|code|name|number|meta|words|words-(?:led|noted)|dots|said|note(?:-danger)?|ends))?"], ["factsOf", "(?!)", "facts"], ["fact", "fact-(?:label|value|code|muted)", "fact"], ["mixedValue", "fact-mixed"], ["noValue", "fact-none"], ["sideFacts", "facts-side"], ["rowAside", "list-row-aside(?:-(?:code|word|state|times?))?"], ["sideHeader", "side-section-[a-z]+"], ["sideSection", "side-section"], ["sideLines", "side-lines"], ["sideLine", "side-line(?:-(?:words|by-agent|before|danger|key|name|more))?"], ["sideAside", "side-line-aside"], ["sideNote", "side-note"], ["eventsOf", "events-on-line", "events"], ["eventRow", "event-(?:words|name|time|more|aside|amount)", "event"], ["eventSubject", "event-subject(?:-code)?"], ["agentCard", "agent-card-(?!small)[a-z-]+", "agent-card"], ["smallAgentCard", "agent-card-small(?:-[a-z]+)?"],
  ["emptyState", "empty-state(?:-(?:text|title|description|action|centred))?"], ["waysForward", "ways-forward"], ["cardNote", "card-note"], ["hero", "hero-[a-z-]+", "hero"], ["pageHero", "page-hero(?:-[a-z]+)?"], ["cover", "cover-(?!card)[a-z-]+", "cover"], ["coverCard", "cover-card(?:-[a-z]+)?"], ["coverCards", "cover-cards"], ["statusSentence", "status-sentence(?:-[a-z]+)?"], ["leadSentence", "lead-sentence(?:-[a-z]+)?"], ["sideSection", "side-section(?:-[a-z]+)?"], ["sideLines", "side-lines"], ["sideLine", "side-line(?:-[a-z-]+)?"], ["standings", "(?!)", "standings"], ["standing", "standing-[a-z]+", "standing"], ["settingsCard", "settings-card(?:-[a-z]+)?"], ["cardPart", "card-part(?:-title)?"], ["reportCard", "report-card(?:-[a-z]+)?|facts-strip"], ["factsAcross", "facts-across"], ["figuresOf", "facts-figures"], ["sideCard", "side-card(?:-[a-z]+)?"], ["well", "well-code", "well"], ["hint", "(?!)", "hint"],
  ["fileCard", "file-card(?:-[a-z]+)*"], ["codeLines", "code-line(?:s|-[a-z]+)?"], ["blameCell", "blame-[a-z]+", "blame"], ["treeRow", "tree-row(?:-[a-z]+)?", "tree"],
  ["commitGraph", "commit-(?:graph|dot|lane-[a-z0-9-]*)"], ["commitDay", "commit-days?(?:-title)?"], ["commitRow", "commit-rows?(?:-[a-z]+)?"], ["mergeStop", "merge-stops?(?:-[a-z]+)?"], ["broughtCommit", "brought-(?:commits?(?:-[a-z]+)?|note(?:-failed)?)"],
  ["diffStat", "diff-stat(?:-[a-z]+)?"], ["changedFile", "changed-files?(?:-(?:path|check|binary|viewed))?"], ["diffCard", "diff-card(?:-(?:header|path|folded))?"], ["diffNote", "diff-note"], ["markInside", "diff-inside-unmarked"],
  ["diffSides", "diff-sides(?:-empty)?"], ["diffLine", "diff-(?:lines?(?:-[a-z]+)?|number|sign|text|change|no-newline|comment)"], ["diffSplitLine", "diff-(?:split-line|half(?:-[a-z]+)?)"],
  ["diffGap", "diff-gap(?:-[a-z]+)?"], ["diffThread", "diff-threads?(?:-[a-z-]+)?"],
  ["logLine", "log-(?:line|label|text|note|muted|bold|italic|underline)", "log"], ["logFold", "log-fold"], ["logCard", "log-card(?:-[a-z]+)?"], ["logFind", "log-find(?:-[a-z]+)?"], ["terminalCommand", "terminal-[a-z-]+", "terminal"],
  ["asMention", "mention-agent"], ["messageBody", "message-body(?:-[a-z]+)?"], ["message", "message-(?:on-line|nested|linked|words|header|author|agent|actions|tools|new)", "message"], ["messageReply", "message-reply"], ["messageQuote", "message-quote"], ["messageAsks", "message-asks"], ["showAskedState", "message-asks-state"], ["messageDeleted", "message-deleted"],
  ["messageForm", "message-form(?:-actions)?"], ["messageAsked", "message-asked"], ["messageTask", "message-task"], ["showMessageTask", "message-task-state"], ["artifactCard", "artifact-card(?:-[a-z]+)?"], ["answering", "answering-[a-z]+", "answering"], ["statusReply", "status-reply(?:-[a-z]+)?"],
  ["thread", "thread-(?:on-line|nested|chat)", "thread"], ["threadReplies", "thread-replies"], ["threadReply", "thread-reply"], ["threadMessages", "thread-messages"], ["threadEnd", "thread-end"], ["threadFoot", "thread-foot"],
  ["threadFold", "thread-fold(?:-[a-z]+)?"], ["composerText", "composer-text"], ["composer", "composer-(?:field|end)", "composer"], ["cardComposer", "composer-card(?:-(?:end|sends))?"], ["composerReaders", "composer-readers(?:-(?:more|only))?"], ["readerMenu", "reader-menu(?:-(?:heading|choice|names|chosen|note))?"], ["readerName", "reader-menu-name"], ["showWarning", "composer-warning"], ["composerCardNote", "composer-card-note(?:-in)?"], ["composerSend", "composer-send"], ["showAsked", "composer-asked(?:-(?:agent|card))?"],
  ["composerNote", "composer-note"], ["askMenu", "ask-menu"], ["askMenuRow", "ask-menu-(?:row|words)"], ["askMenuNote", "ask-menu-note"],
  ["agentChat", "(?!)", "agent-chat"], ["agentChatHeader", "agent-chat-(?:header|agent(?:-words)?|name|readers|title|tools)"], ["agentChatNotices", "agent-chat-notices"], ["agentChatMessages", "agent-chat-messages"], ["agentChatFoot", "agent-chat-foot"],
  ["agentChatIntro", "agent-chat-intro(?:-title)?"], ["agentChatChoices", "agent-chat-choices(?:-rows)?"], ["agentChatChoice", "agent-chat-choice(?:-[a-z]+)?"],
  ["conversationHeading", "conversation-heading"], ["conversationColumns", "conversation-columns(?:-(?:notices|thread))?"], ["threadList", "thread-list(?:-head)?"], ["threadCount", "thread-list-count"], ["threadRows", "thread-list-rows"],
  ["threadRow", "thread-row(?:-[a-z]+)?"], ["openThread", "open-thread(?:-body)?"], ["openThreadFoot", "open-thread-foot"], ["openThreadHeader", "open-thread-(?:header|title|people)"],
  ["activityColumn", "activity-column"], ["activityHeading", "activity-heading(?:-[a-z]+)?"], ["activityChips", "activity-chips"], ["showChips", "activity-chip(?:-words)?"], ["activityList", "activity-list"], ["activityEntries", "activity-entries"],
  ["activityEntry", "activity-entry"], ["activityNews", "activity-news"], ["activityPill", "activity-pill"], ["activityLine", "activity-line(?:-[a-z]+)?"], ["activityFold", "activity-fold"], ["activityEmpty", "activity-empty(?:-title)?"], ["filterMenu", "filter-menu(?:-[a-z]+)?"], ["filterRow", "filter-row(?:-[a-z]+)?"],
  ["menuItem", "menu-item(?:-[a-z]+)?"], ["menuHeading", "menu-heading"], ["menuDivider", "menu-divider"], ["menuNote", "menu-note"], ["menu", "(?!)", "menu"], ["popover", "(?!)", "popover"], ["tooltip", "(?!)", "tooltip"],
  ["island", "island-(?:start|home|name|places|end|divider|account|signed-out|organization)", "island"], ["islandChat", "island-chat(?:-words)?"], ["phoneChat", "phone-chat"], ["showAnswered", "chat-answered(?:-dot)?"], ["islandSearch", "island-search(?:-words)?"], ["islandDonate", "island-donate(?:-words)?"], ["islandMenu", "island-menu"], ["latestIssue", "island-menu-key"], ["latestRepository", "island-menu-(?:repository|code)"], ["latestAgent", "island-menu-agent"],
  ["organizationChoice", "island-menu-mark(?:-current)?"], ["menuSetting", "island-menu-setting"], ["crumbTrail", "crumbs-(?:step|code|copy)", "crumbs"], ["phoneHeader", "phone-header(?:-parent)?"], ["phoneBar", "phone-bar(?:-[a-z]+)?"], ["phoneActions", "phone-actions"],
  ["palette", "palette-(?:results|field|text|said)", "palette"], ["paletteRow", "palette-blocked"], ["paletteBranchRow", "palette-branch(?:-name)?"],
  ["dialog", "dialog-(?:wide|header|title|body|actions|actions-two|lead)", "dialog"], ["fullSizeDialog", "dialog-(?:full-size|drawing)"],
  ["lineOfStops", "line-(?:of-stops|stop)(?:-[a-z-]+)?"], ["columnsOfStops", "columns-of-stops(?:-one)?|stop-column(?:-[a-z]+)?"], ["objectChanges", "object-changes"], ["objectChange", "object-change(?:-[a-z]+)?"], ["rail", "rail-(?:stage|branch|main|card|reason|more|small)(?:-[a-z]+)?", "rail"], ["railRows", "rail-rows(?:-[a-z]+)?"], ["railRow", "rail-row(?:-[a-z]+)*"], ["linkCards", "link-cards?(?:-[a-z]+)?"],
  ["stopRows", "stop-rows(?:-[a-z-]+)?"], ["stopRow", "stop-row(?:-[a-z]+)*"], ["part", "part-(?:line|name|kind|why|amount|standing)", "part"], ["partsOf", "(?!)", "parts"], ["outcomes", "outcome(?:-[a-z]+)?", "outcomes"], ["historyStep", "history-step(?:-[a-z]+)?"], ["historyOf", "(?!)", "history"],
  ["numberedSteps", "(?!)", "steps"], ["meter", "meter(?:-(?:head|label|value|amount|track|bar|words))?"], ["shareMeter", "meter-share(?:-fill|-row)?"], ["amountMeter", "meter-led(?:-amount)?"], ["lowMeter", "meter-low"], ["rowOfCounts", "count-amount", "counts?"],
  ["figure", "figure-(?:label|line|value|note)", "figure"], ["statistic", "statistic-[a-z]+", "statistic"], ["statistics", "(?!)", "statistics"], ["lowBars", "bars-(?:low|total)"], ["bars", "bars-(?:days?|plot|part(?:-[a-z]+)?|axis|legend|key(?:-agent)?|lone(?:-value)?)", "bars"],
  ["table", "table-(?:fixed|on-page|sorted|sort|resize)|column-dragging", "table"], ["noteRow", "table-note(?:-failed)?"], ["timeCell", "cell-time"], ["tickCell", "cell-tick"], ["cellSays", "cell-says"], ["tableRow", "row-(?:selected|muted|dragging)|drop-line-(?:before|after)"], ["mutedCell", "cell-muted"], ["codeCell", "cell-mono"], ["numberCell", "cell-number"], ["amountCell", "cell-amount"], ["menuCell", "cell-menu"], ["actionsCell", "cell-actions"],
  ["cellNothing", "cell-unassigned"], ["cellLines", "cell-line(?:s|-more)?"], ["cellLed", "cell-led"], ["cellIssue", "cell-issue(?:-subject)?"], ["cellBranch", "cell-branch"], ["cellTags", "cell-tags"],
  ["groupRow", "table-group-(?:row(?:-in-tree|-level-2)?|label|count|toggle|note|hint)"],
  ["boardColumn", "board-column(?:-[a-z]+)?"], ["boardLane", "board-lane(?:-words|-toggle)?"], ["boardCell", "board-(?:cell(?:-taking)?|name|count)"], ["boardNote", "board-note(?:-[a-z]+)?"],
  ["issueCard", "issue-card(?:-(?:head|end|subject|marks|facts|foot|branches|picked|dragging))?"], ["cardFact", "issue-card-fact(?:-words)?"], ["cardBranch", "issue-card-branch"], ["cardMore", "issue-card-more"],
  ["documentFrame", "document-(?:frame|on-canvas|compact|change|old|new|table)", "document"], ["diagram", "diagram-(?:shrunk|error)", "diagram"],
].map(([builder, classes, whole]) => ({ builder, classes: new RegExp("[\"'`\\s](?:" + classes + ")[\\s\"'`]"), whole: whole && new RegExp("\\bclass(?:Name)?\\s*[:=][^,;}\\n]*[\"'`\\s]" + whole + "[\\s\"'`]") }));

test("each of them is a builder that a page can call", async () => {
  const exported = (await Promise.all(builders.map((module) => import(new URL(module, assets))))).flatMap(Object.keys);
  assert.deepEqual(drawn.map(({ builder }) => builder).filter((name) => !exported.includes(name)), []);
});

const modules = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".js") && !/^(frames|vendor|lib\/ui)\//.test(path));

test("only a builder writes the classes it draws", () => {
  for (const module of modules) {
    const source = readFileSync(new URL(module, assets), "utf8").replace(/^\s*\/\/.*$/gm, ""), strings = source.match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) || [];
    const byHand = drawn.filter(({ classes, whole }) => whole?.test(source) || strings.some((written) => classes.test(written))).map(({ builder }) => builder);
    assert.deepEqual(byHand, [], module + " writes by hand what these draw");
  }
});

test("only a builder writes a control", () => {
  // Nobody sees the file picker.
  const byHand = modules.filter((module) => /h\("(input|select|textarea)"/.test(readFileSync(new URL(module, assets), "utf8"))).sort();
  assert.deepEqual(byHand, ["lib/issuefiles.js"]);
});
