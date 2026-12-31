import { api, apiPage } from "./api.js";
import { readArtifact } from "./artifacts.js";
import { orgPages } from "./assets.js";
import { citationLink } from "./branchlinks.js";
import { markCode } from "./codemarks.js";
import { ask } from "./dialog.js";
import { diagramSource } from "./diagrams.js";
import { h, putChildren } from "./dom.js";
import { ago, commitLink, separated, shortSHA, shownTask, whenExactly } from "./format.js";
import { takeFiles } from "./issuefiles.js";
import { stateOf } from "./keepstate.js";
import { renderedFrame } from "./markdown.js";
import { opens, toggleOver } from "./menu.js";
import { mentionMenu } from "./mentionmenu.js";
import { planAnswers } from "./plan.js";
import { mention, principal, principalParts } from "./principal.js";
import { shownPrincipal } from "./principaldata.js";
import { othersOf, readerChoice } from "./readermenu.js";
import { allWords, narrowest, onlyWords } from "./readers.js";
import { replyTree } from "./replytree.js";
import { revealInPart } from "./scroll.js";
import { sendKeyGlyphs, sendKeyName } from "./shortcuts.js";
import { agents, base, isConsolePage, me } from "./state.js";
import { ghostButton, iconButton, link, primaryButton, secondaryButton, setIcon, showBusy, showReady } from "./ui/actions.js";
import { codeLines } from "./ui/code.js";
import { emptyState, failure, notice } from "./ui/containers.js";
import { answering, artifactCard, askedState as askedStateLink, askMenu, askMenuNobody, askMenuNote, askMenuRow, cardComposer, composer, composerAsk, composerNote, composerSend, composerText, conversationEmpty,
  conversationFrame, conversationMessages, conversationThreads, fitText, markLinked, message, messageAsked, messageAsks, messageBody, messageDeleted, messageForm, messageQuote, messageReaders, messageReply, showAsked, showAskedState,
  statusReply, thread, threadAnchor, threadEnd, threadFold, threadFoot, threadLines, threadMessages, threadPlace, threadPlaceGone, threadPlaceLines, threadReplies, threadReply, threadResolved } from "./ui/conversation.js";
import { textArea } from "./ui/forms.js";
import { menuDivider, menuHeading, menuItem, moreButton } from "./ui/overlay.js";
import { agentAvatar, unclaimedAvatar } from "./ui/people.js";
import { key, statusWord } from "./ui/status.js";

// lineLabel names lines of a file a thread is on: its path, then its line or its first and last.
export const lineLabel = (a) => a.path + ":" + a.startLine + (a.endLine > a.startLine ? "–" + a.endLine : "");
// linesAnchor is the anchor of a file's page that marks lines: #L3, or #L3-L5.
export const linesAnchor = (start, end) => "#L" + start + (end > start ? "-L" + end : "");
// linkedMessage is the ID of the message the page's address names (#message-<id>), as a message's link does, or "".
export const linkedMessage = () => location.hash.startsWith("#message-") ? location.hash.slice("#message-".length) : "";
// linkedThread is the ID of the thread that it names (#thread-<id>), or "".
export const linkedThread = () => location.hash.startsWith("#thread-") ? location.hash.slice("#thread-".length) : "";

// The elements a chat message's HTML keeps, of those the API's sanitizer lets through: messageNodes copies these
// alone, with the few attributes Markdown writes, into the page's own elements, so a message draws as written and
// runs nothing.
const messageTags = new Set(["P", "BR", "HR", "EM", "STRONG", "DEL", "S", "CODE", "PRE", "BLOCKQUOTE", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5",
  "H6", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "A", "IMG", "DETAILS", "SUMMARY", "INPUT", "SUP", "SUB", "SPAN", "DIV"]);

// diagramFrame is a message's mermaid block as a small rendered document of its own (lib/markdown.js), which draws
// the block as its diagram where the message had it: a message's elements are the page's, where a drawing, which
// comes from a document anyone wrote, must not be, so each diagram gets a frame that runs nothing.
function diagramFrame(source, onCanvas) {
  const code = document.createElement("code");
  code.className = "language-mermaid";
  code.textContent = source;
  return renderedFrame("<pre>" + code.outerHTML + "</pre>", { onCanvas });
}

// messageNodes are a chat message's rendered HTML as the page's elements: links to the Console's pages stay in the
// Console, other links open in a new tab, each with its title, and a link that cites a branch by its number shows the
// branch's status (lib/branchlinks.js). Only web addresses are followed or shown. A mention draws as the person or agent it names, and a mermaid block as
// its diagram, in a frame of its own. onCanvas says that the message stands on the canvas, not on the surface.
export function messageNodes(html, { onCanvas = false } = {}) {
  const copy = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const source = diagramSource(node);
    if (source !== null) return diagramFrame(source, onCanvas);
    if (node.tagName === "A" && node.classList.contains("mention")) return mention(node);
    const children = [...node.childNodes].map(copy);
    if (!messageTags.has(node.tagName)) return children;
    const el = document.createElement(node.tagName);
    const web = (name) => { try { const u = new URL(node.getAttribute(name) || "", location.href); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
    const tag = node.tagName, u = tag === "A" ? web("href") : tag === "IMG" ? web("src") : null;
    if (tag === "A" && u && isConsolePage(u)) {
      el.setAttribute("data-nav", "");
      el.setAttribute("href", u.pathname + u.search + u.hash);
    } else if (tag === "A" && u) Object.assign(el, { href: u.href, target: "_blank", rel: "noopener noreferrer" });
    else if (tag === "IMG") Object.assign(el, { src: u ? u.href : "", alt: node.getAttribute("alt") || "", loading: "lazy" });
    else if (tag === "INPUT" && node.getAttribute("type") !== "checkbox") return null;
    else if (tag === "INPUT") Object.assign(el, { type: "checkbox", checked: node.hasAttribute("checked"), disabled: true });
    else if (tag === "CODE" && /^language-[\w+#.-]+$/.test(node.className)) el.className = node.className;
    else if ((tag === "TD" || tag === "TH") && /^(left|right|center)$/.test(node.getAttribute("align") || "")) el.style.textAlign = node.getAttribute("align");
    if (tag === "A" && u && node.hasAttribute("title")) el.title = node.getAttribute("title");
    el.append(...children.flat(Infinity).filter(Boolean));
    return tag === "A" && u ? citationLink(el) : el;
  };
  return [...new DOMParser().parseFromString(html, "text/html").body.childNodes].map(copy).flat(Infinity).filter(Boolean);
}

// taskStates are a task's states as a Status word says them, on the row of the message that asked for it.
const taskStates = { queued: ["neutral", "clock", "Queued"], running: ["ai", "loader-circle", "Working"], waiting: ["warning", "circle-pause", "Waiting for an answer"],
  succeeded: ["success", "circle-check", "Done"], failed: ["danger", "circle-x", "Failed"], cancelled: ["neutral", "ban", "Cancelled"] };

// kinds and formats name an artifact's kind and the format its versions are written in, as its card shows them.
const kinds = { document: "Document", diagram: "Diagram", report: "Report", page: "Page" };
const formats = { "text/markdown": "Markdown", "image/svg+xml": "SVG", "text/html": "HTML" };
// audienceOf says who reads an artifact, beside its format on its card: only its owner, whose conversation's
// artifacts stay theirs until they share them; someone who shared it; or its repository's or organization's readers.
const audienceOf = (a) => a.audience === "organization" ? "everyone in the organization"
  : a.audience === "repository" ? "members of " + (a.repository ? a.repository.slug : "the repository")
    : me && a.owner && a.owner.id === me.id ? "only you" : "shared with you";

// readOnlyBranchChat is what an empty branch chat says to a viewer who may not post there, a visitor among them.
const readOnlyBranchChat = "Threads on the branch show here, for everyone who reads the repository.";

// A subject's readers are who reads what is written there, as the ask bar's mark says it: everyone who reads thing, such as
// "this branch", or the viewer alone; name tells the thing from the others of its kind. Its hint is what the bar says
// before anything is written, to a viewer who may ask an agent (lib/askbar.js). A narrow composer says firstWords alone.
const everyoneWhoReads = (thing, name) => ({ thing, name, words: "everyone who reads it", firstWords: "everyone" });
const onlyYou = (name = null) => ({ thing: null, name, words: name ? "only you" : "Only you" });
const changeHint = "Ask about this change: why, what else it touches, what it risks";

// branchSubject is a branch's conversation, as the host shows it on the branch's pages and those of its commits,
// files and runs (lib/conversationhost.js): its chat, shared with everyone who reads the repository, agents included, to which a
// viewer with messages.post posts, and which one with messages.moderate moderates. A branch that isn't live any more
// shows its chat as it was, to be read; the host asks whether it is only when it opens. headAuthorID is the principal
// who wrote the branch's head, who resolves the review comments on it too: a page that read the branch passes it, and
// the host learns it from the branch it asks for as it opens, with the number that its readers know the branch by.
export function branchSubject(org, repo, path, at, name, can, headAuthorID) {
  const inAPI = path + "/branches/" + encodeURIComponent(name), chat = inAPI + "/chat", key = "branch:" + org.slug + "/" + repo.slug + "/" + name;
  const s = { key, title: name, code: true, scope: "Everyone on the branch, agents included", chat, timeline: inAPI + "/timeline", at,
    post: can("messages.post"), moderate: can("messages.moderate"), headAuthorID, placeholder: "Message the branch",
    none: can("messages.post") ? "Start a thread here, or on lines of a file from its page on this branch." : readOnlyBranchChat,
    readers: everyoneWhoReads("this branch", branchNumbers.get(key) ?? name), hint: name === "main" ? "Ask about main, or give an agent work" : changeHint,
    gone: () => api("GET", inAPI).then((b) => {
      s.headAuthorID = headAuthorOf(b);
      if (name !== "main" && b.number) branchNumbers.set(key, s.readers.name = "#" + b.number);
      return false;
    }, (err) => err.status === 404 ? true : Promise.reject(err)) };
  return s;
}

// branchNumbers are the numbers of the branches read, by their subjects' keys, for the next subject of each.
const branchNumbers = new Map();

// goneAnswers are whether the subjects that have to ask are gone, as a branch's does, by their keys: { asker, isGone, read },
// the last subject that asked, what was answered last, undefined before the first answer, and the read that asks now.
const goneAnswers = new Map();
// askGone asks whether s is gone.
function askGone(s) {
  if (typeof s.gone !== "function") return !!s.gone;
  const answer = { asker: s, isGone: goneAnswers.get(s.key)?.isGone };
  goneAnswers.set(s.key, answer);
  const answered = (isGone) => Object.assign(answer, { isGone, read: null });
  return answer.read = s.gone().then((isGone) => answered(isGone).isGone, (err) => { answered(false); throw err; }); // the API says so to whoever writes there all the same
}
// goneOf is whether s is gone as far as anyone was told, the conversation or the ask bar, undefined where nobody was. Unless
// s asked already, it asks, and tells answered.
export function goneOf(s, answered) {
  if (typeof s.gone !== "function") return !!s.gone;
  if (goneAnswers.get(s.key)?.asker !== s) askGone(s);
  const { isGone, read } = goneAnswers.get(s.key);
  read?.then(answered, answered);
  return isGone;
}

// headAuthorOf is the principal who wrote a branch's head, undefined when its author is nobody Cobranch knows.
export const headAuthorOf = (b) => b.commit?.author?.principal?.id;

// archivedSubject is an archived branch's conversation, as the host shows it on the branch's page: the chat it had while
// it lived, which stays open to those who post and moderate, and where Ask brings in an agent, as on a live branch, which
// reads the branch at the head it was archived at and pushes nothing.
export const archivedSubject = (org, repo, path, at, b, can) => ({
  key: "archived:" + org.slug + "/" + repo.slug + "/" + b.id, title: b.name, code: true, scope: "Everyone on the branch, agents included",
  chat: path + "/archived-branches/" + b.id + "/chat", timeline: path + "/archived-branches/" + b.id + "/timeline", at, post: can("messages.post"), moderate: can("messages.moderate"),
  headAuthorID: headAuthorOf(b), placeholder: "Message the archived branch", readers: everyoneWhoReads("this branch", b.number ? "#" + b.number : b.name), hint: changeHint,
  none: can("messages.post") ? "Start a thread here: the branch is archived, and its conversation stays open." : readOnlyBranchChat,
});

// issueSubject is what is said about an issue, in its activity (lib/issueactivity.js), to everyone who may see the issue,
// agents included: a viewer with messages.post on it posts there, and one with messages.moderate moderates. A file pasted or
// dropped into the text of a comment goes on the issue (takeFiles). A plan the issue's agent posted there is answered under it
// (drive).
export const issueSubject = (org, number, identifier, can) => ({
  key: "issue:" + org.slug + "/" + number, title: identifier,
  chat: "/orgs/" + org.slug + "/issues/" + number + "/chat", drive: "/orgs/" + org.slug + "/issues/" + number + "/drive", post: can("messages.post"), moderate: can("messages.moderate"),
  takeFiles: (text, fail) => takeFiles(text, org, number, fail), placeholder: "Write a message",
  readers: everyoneWhoReads("this issue", identifier),
});

// deliverySubject is what is said about a delivery, in its activity (lib/deliveryactivity.js), to everyone who reads its
// repository, agents included. The activity says what its viewer may do there.
export const deliverySubject = (org, repo, path, number) => ({
  key: "delivery:" + org.slug + "/" + repo.slug + "/" + number, title: "Delivery " + number,
  chat: path + "/deliveries/" + number + "/chat", placeholder: "Write a message", readers: everyoneWhoReads("this delivery", "delivery " + number),
});

// pageHrefOf is the address of the Conversation page of the viewer's own conversation that the API has at path chat.
const pageHrefOf = (chat) => base + chat.replace(/^\/orgs\//, "").replace("/repos/", "/");

// askBarNotes say which pages' ask bar (lib/askbar.js) writes in the viewer's own conversation too, by what it is about.
export const askBarNotes = {
  organization: "On the organization’s pages, the ask bar writes here too, unless the page is about a repository or one of its artifacts, an agent or an issue. What you ask there starts a thread in this list.",
  repository: "On the pages of this repository and of its artifacts, the ask bar writes here too, unless the page is about a branch. What you ask there starts a thread in this list.",
  agent: "On this agent’s pages, the ask bar writes here too. What you ask there starts a thread in this list.",
};

// privateSubject is the viewer's own conversation about an organization or one of its repositories, which every page of
// it that names no other has: private to them, where a viewer who may ask the organization's agents (can's
// agents.assign) brings one in by its tag. Nobody else reads it (alone), so a message there that asks no agent gets no
// answer, which the conversation then says.
export const privateSubject = (key, title, code, chat, can) => ({
  key, title, code, chat, pageHref: pageHrefOf(chat), post: true, moderate: true, ask: can("agents.assign"), alone: true,
  scope: can("agents.assign") ? "Private to you · tag an agent to bring it in" : "Private to you", placeholder: "Message " + title,
  readers: onlyYou(code ? title : null), hint: code ? "Ask about this repository, or give an agent work" : "Ask, or give an agent work", askBarNote: code ? askBarNotes.repository : askBarNotes.organization,
  none: can("agents.assign") ? "Ask one of the organization's agents with Ask or @ to get an answer here; a message that asks none is a note only you read."
    : "Write a note or a question; only you read it.",
});

// agentSubject is the viewer's conversation with one of the organization's agents, on the agent's page: private to
// them, where every thread they start asks the agent, which takes agents.assign; the agent's task there sees its tasks
// and its queue. A viewer who may not ask it reads the conversation and replies in its threads.
export const agentSubject = (org, agent, can) => ({
  key: "agent:" + org.slug + "/" + agent.id, title: agent.name, scope: "Private to you · every message asks " + agent.name,
  chat: "/orgs/" + org.slug + "/agents/" + agent.id + "/conversation", pageHref: base + org.slug + "/agents/" + agent.id + "/conversation",
  post: true, moderate: true, ask: can("agents.assign"), asks: agent,
  placeholder: "Message " + agent.name, readers: { ...onlyYou(), words: "Only you and " + agent.name }, hint: "Talk to " + agent.name + ", or give it work", askBarNote: askBarNotes.agent,
  none: can("agents.assign") ? "Ask " + agent.name + " for work, or about its tasks and queue." : "Asking " + agent.name + " takes the Assign tasks permission.",
});

// shownLineCount is how many of the lines that a review comment is on an activity shows.
const shownLineCount = 10;

// writers are the forms that write what a Map of drafts keeps, by the Map and then by its keys (composerBox): the last drawn
// for each.
const writers = new WeakMap();
// joined are the texts that aren't empty, a blank line between them, and together the drafts there are, as one.
const joined = (...texts) => texts.filter(Boolean).join("\n\n");
const together = (...drafts) => ({ words: joined(...drafts.map((draft) => draft?.words)), agent: drafts.find((draft) => draft?.agent)?.agent, readers: drafts.reduce((readers, draft) => narrowest(readers, draft?.readers ?? null), null) });

// threadBoard draws the threads of subject s's conversation, for the host and for a diff's lines alike: place(t) draws
// a thread, or draws it again as it is now, and apply(u) one of the conversation's updates. o says what its viewer may
// do (post, moderate), what stops it (signal) and where a failure shows (fail(err, v), v the thread's view when one
// failed); o.attach(v, older) puts a new thread's element (v.el) where it shows, and o.drawn(v) hears of each thread
// drawn. o.atBottom and o.keepDown keep a list that scrolls at its newest messages. With o.inline, a diff's, a thread
// stands on the canvas and doesn't name its lines, since it shows there, its row says how it starts, o.folded(t)
// folds one that isn't resolved, and o.actions(v) adds to its actions. With o.draftReply, a thread's reply box also offers Add to review,
// which hands o.draftReply(v, body) what was written, to send with the viewer's review, rather than posting it.
// With o.single, a Conversation page's (lib/conversationpage.js), one thread shows at a time, whole though it is resolved,
// in a card that holds what the viewer may do with it: resolveButton(v, button, look) makes the button that resolves or
// reopens it, and replyBox(v) the composer that answers it. o.drawn(v) then hears of each message drawn too, which its
// row in the list of threads tells of.
// With o.nested, an activity's (lib/activity.js), each reply stands under the message it answers (lib/replytree.js), and any
// can be answered; a thread is a card of its own, and o.isNew(m) says of a reply that it came while the viewer read. One on
// lines of a file, a review comment, says over its messages which they are, with the lines themselves once showLines(id) asks
// for them, which s.linesAt(anchor, startLine, endLine) reads; it can be resolved, and folds into a line then. No other is.
// o.drafts is a Map that keeps what the viewer wrote and hasn't sent once signal stops the board, for the next that draws
// the conversation: { words, agent, readers }, agent the one it asks and readers those it names (lib/readermenu.js), by the ID of the thread it replies to, "" for one it starts.
export function threadBoard(s, o) {
  const chat = s.chat, { post, moderate, signal } = o;
  const fail = (err, v) => o.fail(err, v);
  const atBottom = o.atBottom || (() => false), keepDown = o.keepDown || (() => {});
  const onLine = !!o.inline, faceSize = onLine ? 24 : 28;
  const idOf = (id) => onLine ? null : id; // the host's elements alone carry the IDs its links name
  const drafts = o.drafts ?? new Map();
  const threadViews = new Map(); // each thread's view, by its ID: the thread as last read, its element, and its messages'
  const org = chat.split("/")[2];
  let roster = null; // the agents that work here, read once Ask first opens them or a status needs them
  let agentRoster = null; // the same, once read
  // The agents asked here are the organization's, and a repository's own in its branches' chats; never a retired one.
  const worksHere = (a) => !a.retiredAt && (!a.repositorySlug || chat.includes("/repos/" + a.repositorySlug + "/"));
  const agentsToAsk = () => roster || (roster = api("GET", "/orgs/" + org + "/agents").then((d) => (agentRoster = d.agents.filter(worksHere)),
    (err) => { roster = null; throw Object.assign(err, { message: "The agents couldn’t be read: " + err.message }); }));

  // holdEnd makes change, which draws what was read after the messages, and keeps the newest in view for a viewer who
  // reads them.
  const holdEnd = (change) => {
    const was = atBottom();
    change();
    keepDown(was);
  };

  // The tasks the conversation's messages asked for, by number: each task as last read, the states on its asked rows
  // that show its state, and the threads whose status follows it. A task that has yet to end is read again every few
  // seconds while its row shows, until it ends or the conversation stops.
  const askedTasks = new Map();
  const ended = (t) => t.state === "succeeded" || t.state === "failed" || t.state === "cancelled";
  const readTask = (n) => api("GET", "/orgs/" + org + "/tasks/" + n, undefined, {}, signal).then((answer) => {
    const t = shownTask(answer), e = askedTasks.get(n);
    const changed = !e.task || e.task.version !== t.version || e.task.state !== t.state;
    e.task = t;
    if (!changed) return;
    holdEnd(() => {
      e.askedStates.forEach((asked) => taskState(asked, t));
      e.threads.forEach(settle);
    });
  }, () => {});
  const follow = (n, v) => {
    let e = askedTasks.get(n);
    if (!e) {
      if (!askedTasks.size) readTasks();
      askedTasks.set(n, e = { task: null, askedStates: new Set(), threads: new Set() });
      readTask(n);
    }
    e.threads.add(v);
    return e;
  };
  // readTasks starts with the first task asked for: a conversation that asks none reads none.
  const readTasks = async () => {
    while (!signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      for (const [n, e] of askedTasks) {
        e.askedStates.forEach((asked) => { if (!asked.isConnected) e.askedStates.delete(asked); });
        if (e.task && !ended(e.task) && e.askedStates.size && !document.hidden) readTask(n);
      }
    }
  };

  // plans shows, under a message of an issue's agent, the plan it may hold: the viewer answers one when they may post here
  // and ask the organization's agents. It is null for a conversation about anything else.
  const plans = s.drive ? planAnswers(s.drive, { answers: s.directs ?? (post && s.ask), takeFiles: s.takeFiles, signal, fail, atBottom, keepDown, keepWords: (words, v) => keepReply(v, words),
    changed: () => threadViews.forEach((v) => {
      v.messages.forEach(offerChanges);
      settle(v);
    }) }) : null;

  const artifacts = new Map(); // the artifacts the thread's cards name, by ID, read once each

  // artifactOf is the card of artifact a, which a message brought: its kind, until the artifact itself answers its format
  // and who reads it. Anyone who reads the thread sees the card, but only those its grants let in read the artifact, so
  // for the others it goes on showing the kind alone, and opens nothing.
  const artifactOf = (a) => {
    const card = artifactCard(a.title, kinds[a.kind] || "Artifact");
    if (!artifacts.has(a.id)) artifacts.set(a.id, readArtifact(org, a.id).catch(() => null));
    artifacts.get(a.id).then((full) => {
      if (full) card.replaceWith(artifactCard(a.title, separated([formats[full.mediaType], audienceOf(full)].filter(Boolean)), orgPages.has("artifacts") ? base + org + "/artifacts/" + a.id : null));
    });
    return card;
  };

  // asker picks the agent that the message of form asks: ask opens the agents that work here in a menu over form, and
  // picking one of them in the @ menu asks it too (askMentioned). The agent picked shows over text until its × asks nobody
  // again; text's placeholder asks it, and send takes ask's place. Without ask, as in the ask bar, sending a message that
  // asks nobody yet opens the agents instead (choose), and calls next once one is picked, or the last row, which asks
  // nobody and whose words and note unasked says. No row has the focus until its viewer goes to one, so that Enter pressed
  // twice sends nothing, and whoever writes on goes on in text.
  const asker = (form, text, ask, send, unasked) => {
    const placeholder = text.placeholder;
    let picked = null;
    const pick = (a) => {
      picked = a;
      if (ask) {
        ask.hidden = !!a;
        send.hidden = !a;
      } else if (a || !unasked) send.removeAttribute("aria-haspopup");
      else send.setAttribute("aria-haspopup", "menu");
      text.placeholder = a ? "Ask " + a.name : placeholder;
      showAsked(form, a && a.name, () => { pick(null); text.focus(); });
    };
    pick(null);
    // rowsOf are the agents of list under title, each a row that picks its agent, then calls next.
    const rowsOf = (title, list, next) => [menuHeading(title), list.length ? list.map((a) => askMenuRow(agentAvatar(a.name, { size: 24 }), a.name, a.description, { onclick: () => {
      pick(a);
      text.focus();
      next?.();
    } })) : askMenuNote("The organization has no agents yet.")];
    if (ask) opens(ask, () => agentsToAsk().then((list) => askMenu("Ask an agent", rowsOf("Ask an agent", list))).catch(fail), { align: "above", box: form });
    const which = "Ask which agent?";
    const choose = (next) => {
      const words = text.value;
      const menuOf = (list) => askMenu(which, [rowsOf(which, list, next), menuDivider(), askMenuNobody(unasked.words, unasked.note, { onclick: next })], { isWide: true });
      toggleOver(send, () => {
        showBusy(send);
        return agentsToAsk().finally(() => showReady(send)).then((list) => (text.value === words ? menuOf(list) : null)).catch(fail);
      }, { align: "above", box: form, focusOn: "itself", heir: text, gap: 10 });
    };
    // askMentioned asks the agent a choice of the @ menu names, when it works here.
    const askMentioned = (c) => {
      if (c.kind === "agent") agentsToAsk().then((list) => { const a = list.find((x) => x.id === c.id); if (a) pick(a); }).catch(fail);
    };
    return { askMentioned, agent: () => picked, pick, choose };
  };
  // put puts el in the place of old, what it draws again, and keeps the focus on the control the viewer has it on.
  const put = (old, el) => {
    const focused = document.activeElement && stateOf([old], [el], document.activeElement).focused;
    old.replaceWith(el);
    focused?.focus({ preventScroll: true });
  };
  // refocus gives the focus to control, which follows the one the viewer used, now gone, unless they moved it since.
  const refocus = (control) => { if (!document.activeElement || document.activeElement === document.body) control?.focus({ preventScroll: true }); };
  // drawMessage draws one of a thread's messages, or draws it again as it is now, unless its author is editing it, and
  // placeMessage puts it where it stands in the thread too.
  const drawMessage = (v, m) => {
    const old = v.messages.get(m.id);
    if (old && old.m.version > m.version) return;
    if (old && old.editing) return void (old.pending = m);
    const entry = { m, ...messageView(v, m) };
    if (old) put(old.el, entry.el);
    else if (!o.nested) v.list.append(entry.el);
    v.messages.set(m.id, entry);
    offerChanges(entry);
    settle(v);
    if (o.single) o.drawn(v);
  };
  const placeMessage = (v, m) => {
    drawMessage(v, m);
    if (o.nested) arrange(v);
  };
  // standOf is what stands by the message of ID id in v's thread, nested, however often the message is drawn again: el, the
  // reply it is, replies, those under it, the composer that answers it (reply), if it is open, and the quote over it.
  const standOf = (v, id) => {
    if (!v.stands.has(id)) v.stands.set(id, { el: threadReply(), replies: threadReplies(), reply: null, quote: null, quoted: null });
    return v.stands.get(id);
  };
  // arrange puts the messages of v's thread where they stand, nested. What a long thread leaves out as it is first drawn
  // waits for its viewer to ask for it, or for a link to it; no message goes from view because another came.
  const arrange = (v) => {
    const messages = [...v.messages.values()].map(({ m }) => m), draws = !v.hiddenIDs;
    const { replies, hidden } = replyTree(messages, { keeps: (m) => (draws ? m.id === linkedMessage() || !!v.stands.get(m.id)?.reply : !v.hiddenIDs.has(m.id)) });
    v.hiddenIDs = new Set(hidden.map(({ id }) => id));
    const branchOf = ({ m, quoted, replies: under }) => {
      const stand = standOf(v, m.id);
      if (quoted !== stand.quoted) Object.assign(stand, { quoted, quote: quoted && quoteOf(quoted) });
      putChildren(stand.replies, under.map(branchOf));
      putChildren(stand.el, [stand.quote, v.messages.get(m.id).el, under.length ? stand.replies : null, stand.reply?.form].filter(Boolean));
      return stand.el;
    };
    putChildren(v.under, replies.map(branchOf));
    const earlier = hidden.length ? ghostButton("Show " + (hidden.length === 1 ? "1 earlier reply" : hidden.length + " earlier replies"), { size: "xs", onclick: () => {
      const [first] = v.hiddenIDs;
      showEarlier(v, v.hiddenIDs);
      refocus(v.messages.get(first).replyButton);
    } }) : null;
    putChildren(v.list, [v.messages.values().next().value?.el, earlier, replies.length ? v.under : null].filter(Boolean));
  };
  // showEarlier shows the messages of ids that v's thread, a long one, left out. Each is drawn again, since nothing followed
  // the task that it asked for meanwhile.
  const showEarlier = (v, ids) => {
    const shown = [...ids].filter((id) => v.hiddenIDs.has(id));
    shown.forEach((id) => drawMessage(v, v.messages.get(id).m));
    v.hiddenIDs = new Set([...v.hiddenIDs].filter((id) => !shown.includes(id)));
    if (shown.length) arrange(v);
  };
  // quoteOf quotes m over a reply that is too deep to stand under it.
  const quoteOf = (m) => messageQuote(m.author ? shownPrincipal(m.author).name : "Someone since gone", m.deletedAt ? "a deleted message" : m.body.split("\n").find((line) => line.trim()) ?? "",
    { href: "#message-" + m.id, onclick: (e) => {
      const el = [...threadViews.values()].map((v) => v.messages.get(m.id)?.el).find(Boolean);
      if (!el?.isConnected) return;
      e.preventDefault();
      revealInPart(el, "center");
    } });
  // offerChanges shows the buttons that edit and delete a message to a viewer who may, unless an issue's agent works from what it says.
  const offerChanges = ({ m, editButton, deleteButton }) => [editButton, deleteButton].forEach((b) => { if (b) b.hidden = Boolean(plans?.holds(m.id)); });
  // byAgent says whether an agent posted m.
  const byAgent = (m) => !!m.taskNumber || !!(m.author && agents.has(m.author.id));
  // timeOf is when something at was, as the conversation shows a time.
  const timeOf = (at) => h("time", { datetime: at, title: whenExactly(at) }, ago(at));
  // taskAt is the address of agent's task number, on its agent's page, or, for an agent since gone, the address that
  // finds its agent.
  const taskAt = (agent, number) => base + org + (agent ? "/agents/" + agent.id : "") + "/tasks/" + number;
  // ending is why the task a message asked for ended without its agent answering in the thread.
  const ending = (t) => {
    const who = t.agent ? principal(t.agent, { agent: true }) : "The agent";
    // A person's cancel records "Cancelled" as its reason, which says nothing the sentence doesn't.
    const why = t.reason && t.reason.toLowerCase() !== t.state ? ": " + t.reason.replace(/\.?$/, ".") : ".";
    const task = link("#" + t.number, taskAt(t.agent, t.number), { inSentence: true, "data-nav": "" });
    if (t.state === "failed") return [who, " couldn't answer: task ", task, " failed" + why];
    if (t.state === "cancelled") return [who, " won't answer: task ", task, " was cancelled", t.cancelledBy ? [" by ", principal(t.cancelledBy)] : null, why];
    return [who, " ended task ", task, " without answering here."];
  };
  // nobody is why a message the viewer wrote in their private conversation, asking no agent, gets no answer: they may
  // not ask one, the organization has none, or it asked none, with what to do; null while the organization's agents
  // are being read.
  const nobody = () => {
    if (!s.ask) return ["Nobody will answer this: only you read this conversation, and asking an agent takes the Assign tasks permission."];
    if (!agentRoster) return null;
    if (!agentRoster.length) return ["Nobody will answer this: the organization has no agents yet. ",
      orgPages.has("agents") ? link("Create one", base + org + "/agents", { inSentence: true, "data-nav": "" }) : "An admin creates one", " to ask it here."];
    return ["Nobody will answer this: it asks no agent. Pick one with Ask, or type @, to give it a task in this thread."];
  };
  // unanswered is why a comment on an issue does nothing for the plan that its agent waits with, and the way to answer it.
  const unanswered = (plan) => [principal(plan.agent, { agent: true }), " still waits: a comment doesn't answer its plan. ",
    link("Answer the plan", "#message-" + plan.messageID, { inSentence: true, onclick: (e) => { if (plans.open()) e.preventDefault(); } })];
  // nameOf is the name of p, a person or an agent, as one line of words says it.
  const nameOf = (p) => (me && p.id === me.id ? "you" : shownPrincipal(p).name);
  // statusOf is the status a thread's end shows, if any: that an agent works on its answer, why the task its last ask
  // started ended without answering, on an issue, that the viewer's comment answers no plan while one waits for them, or,
  // in a private conversation, why the viewer's last message gets no answer. A task that waits shows its state on the
  // asked row instead and reads what follows the ask, replies included; a thread an agent answered last shows nothing.
  const statusOf = (v) => {
    const ms = [...v.messages.values()].map((e) => e.m).filter((m) => !m.deletedAt);
    const last = ms[ms.length - 1];
    if (!last) return null;
    const at = ms.findLastIndex((m) => m.askedTaskNumber);
    if (at >= 0) {
      const e = askedTasks.get(ms[at].askedTaskNumber), t = e && e.task;
      if (t && t.state === "running" && t.agent) return o.nested ? null : answering(agentAvatar(nameOf(t.agent), { size: faceSize }), nameOf(t.agent) + " is answering" + (ms[at].author ? " " + nameOf(ms[at].author) : ""),
        o.single ? { href: taskAt(t.agent, t.number), "data-nav": "" } : null);
      if (!t || !ended(t)) return null;
      // A task that failed or was cancelled says so whatever its agent posted first; one that succeeded, only when its
      // agent posted nothing after the ask.
      if (t.state !== "succeeded" || !ms.slice(at + 1).some(byAgent)) return statusReply(t.state, ending(t), t.endedAt ? timeOf(t.endedAt) : null);
    }
    if (byAgent(last) || last.askedTaskNumber || !last.author || last.author.id !== me?.id) return null;
    const plan = plans?.waiting();
    if (plan && last.createdAt > plan.postedAt) return statusReply("unasked", unanswered(plan));
    if (!s.alone) return null;
    if (s.ask && !agentRoster) agentsToAsk().then(() => holdEnd(() => settle(v)), () => {});
    const why = nobody();
    return why ? statusReply("unasked", why) : null;
  };
  // wordsOf is what status, the end of a thread or what goes in it, says, without the time that its words end with.
  const wordsOf = (status) => {
    const words = status.textContent, time = status.querySelector("time");
    return time ? words.slice(0, -time.textContent.length) : words;
  };
  // settle draws the status at a thread's end again, as its messages and the tasks they asked for now stand. One that
  // says the same stays, though its time has passed, so that assistive technology doesn't read it out again.
  const settle = (v) => {
    const status = statusOf(v);
    if (status && wordsOf(status) === wordsOf(v.status)) return;
    v.status.replaceChildren(...(status ? [status] : []));
  };
  // taskState shows task t's state in askedState, under a message that asked for it.
  const taskState = (askedState, t) => {
    const [tone, glyph, word] = taskStates[t.state] || ["neutral", "circle-dashed", t.state];
    if (o.nested) return showAskedState(askedState, tone, word, t.reason);
    askedState.replaceChildren(statusWord(tone, glyph, word, { title: t.reason || null }));
    askedState.hidden = false;
  };
  // messageView is the element of m, one of the messages of v's thread, and the buttons that edit and delete it, if the viewer may.
  const messageView = (v, m) => {
    const mine = !!(me && m.author && m.author.id === me.id); // a signed-out visitor wrote nothing
    const agent = !!m.taskNumber || (m.author && agents.has(m.author.id));
    const target = chat + "/threads/" + v.t.id + "/messages/" + m.id;
    const content = m.deletedAt ? messageDeleted(["Deleted", m.deletedBy ? [" by ", principal(m.deletedBy)] : null, ", " + whenExactly(m.deletedAt) + "."])
      : m.html ? messageBody(messageNodes(m.html, { onCanvas: onLine }), { small: onLine }) : messageBody(m.body, { plain: true, small: onLine });
    const edit = () => {
      const entry = v.messages.get(m.id);
      entry.editing = true;
      const text = mentionMenu(textArea({ value: m.body, required: true, maxlength: 20000, "aria-label": "Message" }));
      s.takeFiles?.(text, (err) => fail(err, v));
      const save = primaryButton("Save", { size: "xs", type: "submit" });
      const done = (latest) => {
        entry.editing = false;
        entry.pending = null;
        if (latest) placeMessage(v, latest);
        else form.replaceWith(content);
        const now = v.messages.get(m.id);
        refocus(now.editButton ?? now.moreButton);
      };
      const form = messageForm(markCode(text), [ghostButton("Cancel", { size: "xs", onclick: () => done(entry.pending) }), save], (e) => {
        e.preventDefault();
        showBusy(save);
        api("PATCH", target, { body: text.value }, { "If-Match": `"${m.version}"` }).then(done).catch((err) => { showReady(save); fail(err, v); });
      });
      content.replaceWith(form);
      text.focus();
    };
    const remove = () => ask(mine ? "Delete your message?" : "Delete " + (m.author ? m.author.displayName + "'s" : "this") + " message?",
      "It shows as deleted to everyone who reads it. This can't be undone.", "Delete",
      () => api("DELETE", target, undefined, { "If-Match": `"${m.version}"` }).then(() => api("GET", target)).then((gone) => placeMessage(v, gone)));
    const act = (glyph, label, onclick) => iconButton(glyph, label, { size: 24, onclick });
    // copy(text, glyph, label) puts text on the clipboard, and its button says so for a moment: Copy the message's
    // Markdown, Copy link the link that opens it (its url).
    const copy = (text, glyph, label) => (e) => {
      const button = e.currentTarget;
      navigator.clipboard.writeText(text).then(() => {
        setIcon(button, "check", label, "Copied");
        setTimeout(() => setIcon(button, glyph, label), 1500);
      }, (err) => fail(err, v));
    };
    const edits = mine && post && !m.deletedAt, deletes = !m.deletedAt && ((mine && post) || moderate), address = m.url && new URL(m.url, location.href).href;
    const editButton = edits && !o.nested ? act("pencil", "Edit", edit) : null;
    const deleteButton = deletes && !o.nested ? act("x", "Delete", remove) : null;
    // Nested, a message that is a reply is answered on its own, and the rest is in a menu.
    const isFirst = !v.messages.size || v.messages.keys().next().value === m.id;
    const replyButton = o.nested && post && !isFirst && !m.deletedAt ? messageReply({ "aria-label": "Reply to " + (m.author ? shownPrincipal(m.author).name : "this"), onclick: () => replyingTo(v, m.id) }) : null;
    const copyOf = (words, glyph, text) => menuItem(words, { glyph, onclick: () => navigator.clipboard.writeText(text).catch((err) => fail(err, v)) });
    const nestedMoreButton = o.nested && !m.deletedAt ? moreButton("More on this message", () => [copyOf("Copy", "copy", m.body), address ? copyOf("Copy link", "link", address) : null,
      ...(plans?.holds(m.id) ? [] : [edits ? menuItem("Edit", { glyph: "pencil", onclick: edit }) : null, deletes ? menuItem("Delete", { glyph: "trash-2", danger: true, onclick: remove }) : null])].filter(Boolean), { size: 24 }) : null;
    const actions = o.nested ? [replyButton, nestedMoreButton].filter(Boolean) : m.deletedAt ? [] : [act("copy", "Copy", copy(m.body, "copy", "Copy")),
      address ? act("link", "Copy link", copy(address, "link", "Copy link")) : null,
      editButton, deleteButton].filter(Boolean);
    const gone = "Someone since gone", size = o.nested && !isFirst ? 24 : faceSize;
    const who = m.author ? principalParts(m.author, { agent, size }) : { avatar: agent ? agentAvatar(gone, { size }) : unclaimedAvatar("", { size }), name: gone };
    // A message that asked an agent names it, links the task it asked for, and shows the task's state as it changes.
    const taskHref = m.askedTaskNumber ? taskAt(m.askedAgent, m.askedTaskNumber) : null;
    const askedState = o.nested ? askedStateLink({ href: taskHref, "data-nav": "" }) : h("span", { hidden: true });
    if (m.askedTaskNumber && !m.deletedAt) {
      const e = follow(m.askedTaskNumber, v);
      e.askedStates.add(askedState);
      if (e.task) taskState(askedState, e.task);
    }
    const askedAgent = m.askedAgent ? principal(m.askedAgent, { agent: true }) : "an agent since gone";
    const readers = othersOf(m);
    // The lines a thread is on stand under the message that started it.
    const el = message({ ...who, nested: !!o.nested, isNew: !isFirst && !m.deletedAt && !!o.isNew?.(m), readers: readers && messageReaders(onlyWords(readers), allWords(readers)), label: m.author ? shownPrincipal(m.author).name : gone, when: timeOf(m.createdAt), edited: m.editedAt ? "Edited " + whenExactly(m.editedAt) : null, actions, onLine, id: idOf("message-" + m.id),
      agent: !agent ? null : m.taskNumber ? { href: taskAt(m.author, m.taskNumber), "data-nav": "", title: "An agent posted it, working task #" + m.taskNumber + "." } : {} },
    content, m.artifact && !m.deletedAt ? artifactOf(m.artifact) : null, isFirst && !o.nested ? v.anchor : null, m.taskNumber ? plans?.under(m, v) : null,
    !m.askedTaskNumber || (o.nested && m.deletedAt) ? null : o.nested ? messageAsks(askedAgent, askedState) : messageAsked(askedAgent, link("#" + m.askedTaskNumber, taskHref, { "data-nav": "" }), askedState));
    // The message a link names is marked, wherever it shows.
    markLinked(el, m.id === linkedMessage());
    return { el, editButton, deleteButton, replyButton, moreButton: nestedMoreButton };
  };
  // linesOf is the link to the lines thread t is on, by its file's name, with its whole path and commit under the pointer;
  // null for one on none, and in a diff, which shows them.
  const linesOf = ({ anchor: a }) => a && !onLine ? threadLines(lineLabel({ ...a, path: a.path.split("/").pop() }),
    { href: s.at.blob(a.sha, a.path) + linesAnchor(a.startLine, a.endLine), "data-nav": "", title: lineLabel(a) + " at " + shortSHA(a.sha) }) : null;
  // anchorOf goes under the message that started thread t, for one that isn't resolved: the lines it is on, whether a
  // review opened it, and whether the branch no longer shows them as they were (it moved on and they have no position
  // now, or one at the lines that took their place), which a line under it explains.
  const anchorOf = (t) => {
    const a = t.anchor, outdated = !!t.outdated && (!t.position || !!t.position.changed);
    if (o.nested) return a ? placeOf(t, outdated) : h("span", { hidden: true });
    if (onLine || t.resolvedAt || (!a && !t.reviewID && !outdated)) return h("span", { hidden: true });
    return threadAnchor({ lines: linesOf(t), inReview: !!t.reviewID, outdated,
      note: outdated && a ? ["The lines changed after ", commitLink(s.at, a.sha), "; this thread is about that version."] : null });
  };
  // placeOf says over thread t, nested, which lines it is on, at the commit it was written at, and shows them, or, where the
  // branch changed them since, leads to them (outdated). A viewer who can't read that commit gets their numbers alone.
  const placeOf = (t, outdated) => {
    const { sha, path, startLine, endLine } = t.anchor, isReadable = !!s.at.commit, attrs = isReadable ? { href: s.at.blob(sha, path) + linesAnchor(startLine, endLine), "data-nav": "" } : null;
    const lines = endLine > startLine ? "Lines " + startLine + " to " + endLine : "Line " + startLine;
    return threadPlace({ name: path, attrs: attrs && { ...attrs, title: path }, note: [lines + (t.reviewID ? ", reviewed at " : ", at "), h("code", {}, commitLink(s.at, sha, { inSentence: false }))], isOpen: !t.resolvedAt },
      outdated ? threadPlaceGone(attrs ? link("See them as they were", attrs.href, { "data-nav": "" }) : null) : isReadable && s.linesAt ? threadPlaceLines(numbered(t.anchor, [])) : null);
  };
  // numbered are the lines that anchor names, after the one before them, by their numbers, with texts, once they were read. A
  // comment on many shows the first of them, up to shownLineCount.
  const numbered = (anchor, texts) => {
    const [first, last] = linesShown(anchor);
    return codeLines(Array.from({ length: last - first + 1 }, (_, n) => texts[n] ?? ""), null, { firstNumber: first, commented: [anchor.startLine, anchor.endLine] }).el;
  };
  const linesShown = ({ startLine, endLine }) => [Math.max(1, startLine - 1), Math.min(endLine, startLine + shownLineCount - 1)];
  // showLines reads the lines that the thread of id, nested, is on, once: as it shows them first.
  const showLines = (id) => {
    const v = threadViews.get(id), { anchor } = v.t;
    v.isShown = true;
    const box = v.list.hidden ? null : v.anchor.querySelector(".thread-place-lines");
    if (!box || box === v.linesBox) return;
    v.linesBox = box;
    if (v.texts) return box.replaceChildren(numbered(anchor, v.texts));
    s.linesAt(anchor, ...linesShown(anchor)).then((texts) => {
      if (!texts) return v.linesBox.remove();
      v.texts = texts;
      v.linesBox.replaceChildren(numbered(anchor, texts));
    }, () => v.linesBox.remove());
  };
  // foldedRow stands for a folded thread's messages, which Show opens: who resolved it and when, or why else it is
  // folded (o.folded), and how many it has, over the lines it is on and whether a review opened it; a diff's also says who
  // started it and how it starts.
  const foldedRow = (v) => {
    const t = v.t, first = [...v.messages.values()][0];
    if (o.nested) return threadResolved({ by: t.resolvedBy && principalParts(t.resolvedBy).name, place: lineLabel({ ...t.anchor, path: t.anchor.path.split("/").pop(), endLine: t.anchor.startLine }), when: timeOf(t.resolvedAt),
      open: !!v.open, toggle: () => { v.open = !v.open; fold(v); } });
    const why = [...(t.resolvedAt ? [["Resolved", t.resolvedBy ? [" by ", principal(t.resolvedBy)] : null], ago(t.resolvedAt)] : []), o.folded && o.folded(t)];
    const starts = onLine && first && !first.m.deletedAt ? [first.m.author ? first.m.author.displayName + ": " : null, first.m.body.split("\n")[0]] : null;
    return threadFold({ resolved: !!t.resolvedAt, words: separated([...why, v.messages.size === 1 ? "1 message" : v.messages.size + " messages", starts].filter(Boolean)),
      anchor: onLine || (!t.anchor && !t.reviewID) ? null : threadAnchor({ lines: linesOf(t), inReview: !!t.reviewID }),
      open: !!v.open, toggle: () => { v.open = !v.open; fold(v); } });
  };
  // fold shows a resolved thread, and one o.folded names, as its row until the viewer opens it, and any other whole.
  const fold = (v) => {
    const folds = o.nested ? !!v.t.anchor && !!v.t.resolvedAt : !o.single && (!!v.t.resolvedAt || !!(o.folded && o.folded(v.t))), folded = folds && !v.open;
    const row = folds ? foldedRow(v) : h("span", { hidden: true });
    put(v.row, row);
    v.row = row;
    v.list.hidden = folded;
    v.status.hidden = folded;
    v.foot.hidden = folded || (o.nested && !!v.reply);
    if (o.nested) v.anchor.hidden = folded || !v.t.anchor;
    if (v.isShown) showLines(v.t.id);
    if (!v.reply) return;
    v.reply.form.hidden = folded;
    if (!folded) fitText(v.reply.text); // one kept (drafts) had no height while it was folded away
  };
  // resolveButton is the button that resolves a thread or reopens it, a Button that button builds, for its starter, a
  // moderator, or the author of the branch's head when it is a review's comment, which holds their merge; null for anyone
  // else.
  const resolveButton = (v, button = ghostButton, look = { size: "xs" }) => {
    const t = v.t;
    if (!moderate && !(post && me && ((t.startedBy && t.startedBy.id === me.id) || (t.reviewID && s.headAuthorID === me.id)))) return null;
    const toggle = (e) => {
      const pressed = e.currentTarget;
      showBusy(pressed);
      api("PATCH", chat + "/threads/" + t.id, { resolved: !t.resolvedAt }, { "If-Match": `"${t.version}"` })
        .then((updatedThread) => { place(updatedThread); refocus(v.row.querySelector("button") || v.resolveButton); })
        .catch((err) => { showReady(pressed); fail(err, v); });
    };
    return v.resolveButton = button(t.resolvedAt ? "Reopen" : "Resolve", { ...look, onclick: toggle });
  };
  // foot is a thread's actions: replying, for a viewer who may post, and resolving or reopening it.
  const foot = (v) => {
    const resolve = o.single || (o.nested && !v.t.anchor) ? null : resolveButton(v), more = o.actions ? o.actions(v) : null;
    v.replyButton = post && !o.single ? ghostButton("Reply", { size: "xs", onclick: () => replying(v) }) : null;
    return v.replyButton || resolve || more ? threadFoot(v.replyButton, resolve, more) : null;
  };
  // replying opens a thread's reply under its actions, which Escape closes, with Add to review with o.draftReply. In the
  // thread of a plan that waits for the viewer, the form of their answer to it is the reply.
  const replying = (v) => {
    if (plans?.open(v.t.id)) return;
    if (!v.reply) openReply(v);
    v.reply.text.focus();
  };
  // keepReply puts words in v's reply, after those that its viewer wrote, for them to finish.
  const keepReply = (v, words) => {
    if (!writers.get(drafts)?.get(v.t.id)?.isWriting()) openReply(v);
    writers.get(drafts).get(v.t.id).fill(words);
  };
  // replyingTo opens the composer that answers the message of ID id, a reply of v's thread, nested, under that message.
  const replyingTo = (v, id) => {
    if (!standOf(v, id).reply) openReplyTo(v, id);
    arrange(v);
    standOf(v, id).reply.text.focus();
  };
  const openReplyTo = (v, id) => {
    const stand = standOf(v, id), { author } = v.messages.get(id).m;
    const close = () => { stand.reply.form.remove(); stand.reply = null; refocus(v.messages.get(id).replyButton); };
    stand.reply = replyBox(v, { cancel: close, sent: close, answeredMessageID: id, placeholder: author ? "Reply to " + shownPrincipal(author).name : "Reply" });
  };
  const openReply = (v) => {
    const close = () => { v.reply.form.remove(); v.reply = null; showFoot(v); refocus(v.replyButton); };
    const addToReview = o.draftReply && ((text) => secondaryButton("Add to review", { size: "xs", title: "Send it with your review, its comments and verdict", onclick: () => { if (text.value.trim()) { o.draftReply(v, text.value); close(); } } }));
    v.reply = replyBox(v, { cancel: close, extra: addToReview, sent: close });
    v.el.append(v.reply.form);
    showFoot(v);
  };
  // showFoot hides the foot of v's thread, nested, while the composer that answers the thread stands in its place.
  const showFoot = (v) => { if (o.nested) v.foot.hidden = !!v.reply; };
  // replyBox is the composer that answers a thread, or the one of its messages that answeredMessageID names, by what
  // composerBox takes; sent runs once a reply was sent. Where replies don't stand under what they answer, one after a message for
  // some alone answers that one, so that it is for no more than they are.
  const replyBox = (v, { sent = () => {}, answeredMessageID: answeredID, ...options } = {}) => composerBox("Reply", "Reply", { asks: s.ask, threadID: answeredID ?? v.t.id,
    answered: answeredID ? v.messages.get(answeredID).m : v.messages.values().next().value?.m, isForAll: !!(v.t.anchor || v.t.reviewID), ...options }, (body, asked) => {
    const was = atBottom(), last = [...v.messages.values()].at(-1)?.m, answeredMessageID = answeredID ?? (!o.nested && last?.readers ? last.id : undefined);
    return api("POST", chat + "/threads/" + v.t.id + "/messages", { body, answeredMessageID, ...asked }).then((m) => {
      sent();
      placeMessage(v, m);
      keepDown(was || o.single);
      // A reply changes its thread's version, which Resolve sends; the chat's updates bring it if this read fails.
      return api("GET", chat + "/threads/" + v.t.id).then(place, () => {});
    });
  }, (err) => fail(err, v));
  // composerBox is a form that writes one message, called label, with the button that sends it, called sends, and, when
  // asks, Ask, whose agent the message asks; extra answers what goes before them, given the form's text. submit(body,
  // asked) sends it, with what the API is told of the agent asked. Its text and ask let a page start one, and fill puts
  // words in it, after those that its viewer wrote, for them to finish. It starts with the draft of its thread, or of the
  // message it answers (threadID, none for a new thread), which it takes from drafts, and leaves its own there when the board
  // stops, unless cancel closed it. unasked has a message that asks no agent ask which first (asker), sendSize is the size of
  // the button that sends, and onSent hears what submit answered, once the form is empty again. Nested, it is for the readers of
  // answered, the message it answers, for everyone, or for those its writer names (lib/readermenu.js), who stay named for the
  // next one: it would tell everyone what was meant for them.
  //
  // The words stay as they are while they are sent, and are no draft meanwhile. Where the board stopped by the time they
  // couldn't be, the form that writes there now takes them back (writers), or else the drafts do. failed hears why, and
  // whether they are in the form it is of.
  const composerBox = (sends, label, { asks, cancel, extra, placeholder = label, threadID = "", unasked = null, sendSize, onSent, answered, isForAll }, submit, failed = fail) => {
    const text = composerText(label, placeholder, { name: "body", required: true, maxlength: 20000 });
    const send = composerSend(sends, sendSize, o.nested ? " (" + sendKeyName() + "), in Markdown" : undefined), ask = asks && !unasked && !o.nested ? composerAsk() : null;
    let busy = false;
    const written = () => ({ words: text.value, agent: picker?.agent(), readers: choice?.named() ?? null });
    const write = ({ words, agent = null, readers }) => { text.value = words; fitText(text); picker?.pick(agent); if (readers !== undefined) choice?.take(readers); else choice?.warn(); };
    const isOpen = () => !cancel || !!form.parentElement; // which cancel takes one that closes out of, and sending a reply
    const writer = { isWriting: () => !busy && !signal.aborted && isOpen(), takeBack: (sent, err) => { write(together(sent, written())); failed(err, true); } };
    // leave leaves those drafts, as one, for the next form that writes there.
    const leave = (...left) => {
      const draft = together(...left);
      if (draft.words || draft.agent || draft.readers) drafts.set(threadID, draft);
    };
    const deliver = () => {
      const sent = written(), pressed = ask && !ask.hidden ? ask : send;
      busy = text.readOnly = true;
      showBusy(pressed);
      submit(sent.words, { ...(sent.agent ? { askedAgentID: sent.agent.id } : {}), ...(sent.readers ? { readerIDs: sent.readers.map(({ id }) => id) } : {}) }).finally(() => { busy = text.readOnly = false; showReady(pressed); }).then((answered) => {
        write({ words: "" });
        onSent?.(answered);
      }, (err) => {
        if (writer.isWriting()) return failed(err, true);
        const now = writers.get(drafts)?.get(threadID);
        if (now?.isWriting()) return now.takeBack(sent, err);
        leave(sent, drafts.get(threadID));
        failed(err, false);
      });
    };
    // Nested, the @ that starts a mention has a button of its own, and the composer says who reads what it sends, and lets its
    // writer choose.
    const choice = o.nested ? readerChoice(s, org, { answered, isForAll, text, asked: () => picker?.agent()?.id, form: () => form }) : null;
    const mentionButton = o.nested ? iconButton("at-sign", "Mention someone", { onclick: () => {
      const { value, selectionStart: at, selectionEnd: end } = text, lead = !at || /\s/.test(value[at - 1]) ? "@" : " @";
      text.value = value.slice(0, at) + lead + value.slice(end);
      text.focus();
      text.setSelectionRange(at + lead.length, at + lead.length);
      text.dispatchEvent(new Event("input", { bubbles: true }));
    } }) : null;
    const form = (o.nested ? cardComposer : composer)(text, { field: markCode(text), marks: o.nested ? [choice.el, mentionButton] : undefined,
      end: [extra && extra(text), ask, o.nested ? key(sendKeyGlyphs()) : null, send].filter(Boolean), cancel, onsubmit: (e) => {
      e.preventDefault();
      if (busy || !text.value.trim()) return;
      if (choice?.isMissing()) return choice.open();
      if (unasked && !picker.agent()) picker.choose(deliver);
      else deliver();
    } });
    const picker = asks ? asker(form, text, ask, send, unasked) : null;
    mentionMenu(text, { anchor: form, under: Boolean(o.nested), picked: picker && picker.askMentioned });
    s.takeFiles?.(text, failed);
    const draft = drafts.get(threadID);
    if (draft) {
      drafts.delete(threadID);
      text.value = draft.words;
      requestAnimationFrame(() => fitText(text));
      if (draft.agent) picker?.pick(draft.agent);
      if (draft.readers) choice?.take(draft.readers);
    }
    if (!signal.aborted) writers.set(drafts, (writers.get(drafts) ?? new Map()).set(threadID, writer));
    signal.addEventListener("abort", () => {
      if (isOpen() && !busy) leave(drafts.get(threadID), written());
      const own = writers.get(drafts);
      if (own?.get(threadID) === writer) own.delete(threadID); // or it, and what it draws, would stay as long as the drafts do
    });
    // fill writes words but once, as a page's button pressed twice has it.
    const fill = (words) => {
      if (!text.value.endsWith(words)) text.value = joined(text.value.trimEnd(), words);
      text.dispatchEvent(new Event("input"));
      text.focus();
      text.setSelectionRange(text.value.length, text.value.length);
    };
    writer.fill = fill;
    return { form, text, ask, fill };
  };
  // place draws a thread, or draws it again as it is now, with the messages it comes with: one of an older page at the
  // top, and a new one at the bottom, by the composer.
  const place = (t, older) => {
    let v = threadViews.get(t.id);
    if (!v) {
      v = { t, list: threadMessages(), under: threadReplies(), status: threadEnd(), messages: new Map(), stands: new Map(), hiddenIDs: null, reply: null, open: false, row: h("span", { hidden: true }), anchor: anchorOf(t) };
      v.foot = foot(v) || h("span", { hidden: true });
      v.el = thread({ label: t.anchor ? "Thread on " + lineLabel(t.anchor) : "Thread", onLine, nested: !!o.nested, id: idOf("thread-" + t.id) }, v.row, o.nested ? v.anchor : null, v.list, v.status, v.foot);
      threadViews.set(t.id, v);
      if (post && !o.single && drafts.has(t.id)) openReply(v);
      o.attach(v, older);
    } else if (t.version >= v.t.version) {
      v.t = t;
      const again = anchorOf(t);
      put(v.anchor, again);
      v.anchor = again;
      const after = foot(v) || h("span", { hidden: true });
      put(v.foot, after);
      v.foot = after;
      showFoot(v);
    }
    (t.messages || []).forEach((m) => drawMessage(v, m));
    if (o.nested) {
      if (post) for (const id of v.messages.keys()) if (drafts.has(id) && !standOf(v, id).reply) openReplyTo(v, id);
      arrange(v);
    }
    if (location.hash === "#thread-" + t.id || v.messages.has(linkedMessage())) v.open = true;
    fold(v);
    if (o.drawn) o.drawn(v);
  };
  // An update to a thread of a page not read yet shows when that page is.
  const apply = (u) => {
    if (!threadViews.has(u.thread.id) && u.kind !== "thread.started") return;
    const was = atBottom();
    place(u.thread);
    if (u.message) placeMessage(threadViews.get(u.thread.id), u.message);
    fold(threadViews.get(u.thread.id));
    keepDown(was);
  };
  // newThreadBox is the composer that starts a thread, which goes to started; null for a viewer who may start none, as in
  // an agent's conversation, where every thread asks the agent, one who may not ask it.
  const newThreadBox = (started) => !post || (s.asks && !s.ask) ? null
    : composerBox("Send", "New thread", { asks: s.ask && !s.asks, placeholder: (s.placeholder || "Message, in Markdown") + (o.nested ? ", or @mention someone" : s.ask && !s.asks ? ", or @mention an agent" : "") },
      (body, asked) => api("POST", chat + "/threads", { body, ...asked }).then(started));
  // linked is the view of the thread that the page's address names, by its ID or by one of its messages', among those read.
  // It marks that message, and no other: the address may name another than when the conversation was drawn.
  const linked = () => {
    const threadID = linkedThread(), messageID = linkedMessage();
    let named = threadViews.get(threadID);
    for (const v of threadViews.values()) {
      for (const [id, { el }] of v.messages) markLinked(el, id === messageID);
      if (v.messages.has(messageID)) named = v;
    }
    if (o.nested && named) showEarlier(named, [messageID]);
    return named ?? null;
  };
  return { views: threadViews, place, showLines, apply, fold, composerBox, newThreadBox, replyBox, resolveButton, linked };
}

// threadPages is a conversation's threads as the API answers them, a page at a time, the newest first: first is the page
// read already, show shows one, and hears whether it is the last, more is the button that reads the next, hidden once
// there is none, and fail says why one couldn't be read. find reads on until found answers something, for the thread that
// an address names, and answers it, or null once there is no page left.
export function threadPages(first, { show, more, fail }) {
  let next = null;
  const showPage = (p) => {
    show(p.data.threads, !p.next);
    next = p.next;
    more.hidden = !next;
  };
  const readNext = () => {
    showBusy(more);
    return apiPage(next).then(showPage).finally(() => showReady(more));
  };
  more.onclick = () => readNext().catch(fail);
  showPage(first);
  return { find: async (found) => {
    while (!found() && next) await readNext();
    return found();
  } };
}

// conversationNotices are the notices over a conversation on how it stands: that something failed (fail), that it isn't
// followed for now (live), and that it doesn't have the message that the address names (missing).
export function conversationNotices() {
  const { el: error, fail } = failure();
  const live = notice("warning", null, "Reconnecting…"), missing = notice("info", null, "This message isn't in this conversation, or you can't see it.");
  live.hidden = missing.hidden = true;
  return { error, fail, live, missing };
}

// startWith puts words in box, the composer that starts a thread, after what the viewer wrote there, for them to finish and
// send, and with asks opens the agents to ask, as a page's "Ask an agent for one" does (lib/conversationhost.js compose).
export function startWith({ fill, ask }, words, asks) {
  fill(words);
  if (asks && ask && !ask.hidden) ask.click();
}

// conversation draws a subject's conversation for the host (lib/conversationhost.js), which it follows live until signal stops it:
// its threads, oldest at the top, each perhaps on lines of a file at a commit, with their messages in Markdown, to
// which a viewer who may post (s.post) replies, and which one who moderates (s.moderate) resolves and deletes; below
// them the composer, which starts a thread. It reads the conversation's updates as they come, each read waiting up to
// 15 seconds for one; a conversation that stays as it was (s.gone) shows to be read, and nothing follows it. A viewer
// who may ask the organization's agents (s.ask) picks one with Ask, in the composer and in a reply, and the message
// then gives the agent a task in its thread; in an agent's conversation (s.asks) every thread asks the agent. What they
// wrote and didn't send goes in drafts (threadBoard).
export async function conversation(s, signal, drafts) {
  const chat = s.chat;
  const [page, gone] = await Promise.all([apiPage(chat).catch((err) => err.status === 404 ? null : Promise.reject(err)),
    askGone(s)]);
  if (!page) return conversationGone();
  if (signal.aborted) return null; // which leaves the drafts to the next
  const post = s.post && !gone, moderate = s.moderate && !gone;
  const { error, fail, live, missing } = conversationNotices();
  const list = conversationThreads();
  const empty = conversationEmpty(gone ? goneState(s) : noConversation(s));
  const more = ghostButton("Older threads", { size: "xs", hidden: true });
  const messages = conversationMessages(more, empty, list);
  // atBottom says whether the viewer reads the newest messages, which the list then keeps in view as more come.
  const atBottom = () => messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24;
  const keepDown = (was) => { if (was) messages.scrollTop = messages.scrollHeight; };
  const { views: threadViews, place, apply, fold, newThreadBox, linked } = threadBoard(s, { post, moderate, signal, fail, atBottom, keepDown, drafts,
    attach: (v, older) => { if (older) list.prepend(v.el); else list.append(v.el); empty.hidden = true; } });
  const pages = threadPages(page, { more, fail, show: (threads) => {
    const height = messages.scrollHeight;
    threads.forEach((t) => place(t, true));
    messages.scrollTop += messages.scrollHeight - height;
  } });
  empty.hidden = threadViews.size > 0;
  // reveal opens the thread the page's address names, by its ID (#thread-) or one of its messages' (#message-), and
  // scrolls to it, or to the message (to its beginning when it is taller than the list, as a plan may be), reading older pages until it shows, as a link to it does (lib/conversationhost.js
  // openLinked); a thread the conversation doesn't have leaves it where it was, and a message it doesn't have, which
  // may be one the viewer can't see, says so.
  const reveal = async () => {
    const isNamed = linkedThread() || linkedMessage();
    let v;
    try {
      v = isNamed ? await pages.find(linked) : linked();
    } catch (err) {
      return fail(err);
    }
    missing.hidden = !!v || !linkedMessage();
    if (!v) return;
    v.open = true;
    fold(v);
    const named = v.messages.get(linkedMessage())?.el;
    if (named) revealInPart(named, named.offsetHeight > messages.clientHeight ? "start" : "center");
    else revealInPart(v.el, "start");
  };

  // A visitor reads the conversation and writes nothing: in the composer's place it says who writes (s.note).
  const box = newThreadBox((t) => { place(t); keepDown(true); });
  const foot = gone ? composer(composerText("New thread", "Read-only: the branch was archived", { disabled: true }), { "aria-disabled": "true" }) : box ? box.form : s.note ? composerNote(s.note) : null;
  const el = conversationFrame([error, missing, gone && threadViews.size ? goneNotice(s) : null, gone ? null : live], messages, foot);
  el.reveal = reveal;
  if (box) el.compose = (words, asks) => startWith(box, words, asks);
  // isWriting is whether the viewer writes in the composer, and write has them write on there: as the conversation and the
  // ask bar take each other's place, they go on with what they write.
  if (box) Object.assign(el, { isWriting: () => document.activeElement === box.text, write: () => box.text.focus() });
  if (!gone) followChat(chat, page.data.updatesCursor, apply, live, signal);
  // The newest messages show first, or the thread or message a link names.
  setTimeout(() => {
    messages.scrollTop = messages.scrollHeight;
    reveal();
  }, 0);
  return el;
}

// noConversation is what shows while a subject's conversation has no threads yet: B's Empty state, naming the
// subject, with what would start one; and what shows as another thread starts, in one that hasThreads.
export const noConversation = (s, hasThreads = false) => emptyState("sparkles",
  hasThreads ? "Start another thread" : s.title ? ["There's no conversation " + (s.asks ? "with " : "about "), h(s.code ? "code" : "span", {}, s.title), " yet"] : "There's no conversation here yet",
  s.none);

// conversationGone is what shows of a conversation that the API doesn't answer: its subject went, or its viewer
// can't see it any more; noSubject is it without the list that would hold it.
export const conversationGone = () => conversationMessages(conversationEmpty(noSubject()));
export const noSubject = () => emptyState("message-square", "This conversation is gone", "What it was about was deleted, or you can't see it any more.");

// goneState is what shows of an archived branch's conversation that had no threads, on the pages that name the
// branch by its name; goneNotice tops one that had: the branch isn't live, and its conversation shows as it was, to be
// read. The archived branch's own page carries it on.
const goneState = (s) => emptyState("circle-x", "This branch was archived",
  [h("code", {}, s.title), " was archived. Its conversation carries on from its page, under the archived branches."]);
const goneNotice = (s) => notice("info", null,
  [h("code", {}, s.title), " was archived. Its conversation shows here as it was, and carries on from its page, under the archived branches."]);

// followChat applies a chat's updates after cursor after as they come (followUpdates).
export const followChat = (chat, after, apply, live, signal) => followUpdates(chat + "/updates", after, ({ updates }) => updates.forEach(apply), live, signal);

// followUpdates applies what changed after cursor after in what the API follows at path, a chat or an activity, as it comes,
// until signal stops it (the host stops it when it closes, shows another conversation or a card replaces the shell) or what it
// follows is gone; its notice, live, says when it doesn't follow, and it tries again, waiting longer each time, when a read
// fails.
export async function followUpdates(path, after, apply, live, signal, gone = "This conversation is gone.") {
  let delay = 1000;
  while (!signal.aborted) {
    try {
      const d = await api("GET", path + "?" + new URLSearchParams({ updatesCursor: after, waitSeconds: 15 }), undefined, {}, signal);
      if (signal.aborted) return;
      apply(d);
      after = d.updatesCursor;
      delay = 1000;
      live.hidden = true;
    } catch (err) {
      if (signal.aborted) return;
      live.hidden = false;
      if (err.status === 404) return void (live.querySelector("p").textContent = gone);
      live.querySelector("p").textContent = "Reconnecting\u2026";
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 60000);
    }
  }
}
