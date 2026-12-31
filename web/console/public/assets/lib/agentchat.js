// The chat with an agent, over any page: the island's Chat, a phone's round button and ⌘J open it (Figma "Talking to an
// agent"). It is the viewer's own with that agent, which nobody else reads, and it knows nothing of the page under it: who
// asks names what they mean. It shows one chat at a time, the latest or a new one; the older ones are on the page that it
// has of its own (lib/agentchatpage.js), where this doesn't open.
//
// It stays open while its viewer moves between the pages of an organization, but on a phone, where it covers them. Closed
// while the agent works, it goes on following the task, and has the buttons say once the agent answered.

import { activeTask, agentPage, worksIn } from "./agent.js";
import { readAgents } from "./agents.js";
import { api, apiPage } from "./api.js";
import { agentSubject, conversationNotices, followChat, threadBoard } from "./chat.js";
import { h } from "./dom.js";
import { ago, whenExactly } from "./format.js";
import { closeMenu, closeMenuIn } from "./menu.js";
import { visiting } from "./organization.js";
import { shows } from "./scroll.js";
import { chatKey, chatKeyARIA, chatKeyName } from "./shortcuts.js";
import { me } from "./state.js";
import { threadWords } from "./threadwords.js";
import { iconButton } from "./ui/actions.js";
import { agentChat, agentChatChoice, agentChatChoices, agentChatFoot, agentChatHeader, agentChatIntro, agentChatMessages, agentChatNotices, showLastWords } from "./ui/agentchat.js";
import { notice } from "./ui/containers.js";
import { composerNote, fitText } from "./ui/conversation.js";
import { agentAvatar } from "./ui/people.js";
import { islandChat, phoneChat, showAnswered } from "./ui/shell.js";

// phone is a window that the chat covers (lib/shell.css).
const phone = matchMedia("(max-width: 767px)");

let page = null; // { org, can } of the page on screen, or null where its viewer has no chat
let opened = null; // { agents, talk, isChoosing, askedID } while it is open: the agents to chat with, what the viewer says to one, whether they choose another, and the ID of the one that they chose last
let openingCount = 0; // how many times it opened or closed, by which what was read for one that closed is dropped
let answeredID = null; // the ID of the agent that answered since the viewer last saw its chat
let ownPage = null; // { shows, focus }, the page of an agent's chats drawn last
const talks = new Map(); // what the viewer says to each agent that shows or still works, by its ID (talkWith)
const drafts = new Map(); // what they wrote to each and didn't send, by its ID, here or on its page (lib/chat.js threadBoard)
const toggles = []; // the buttons that open it

const el = h("div", { class: "app-agent-chat", hidden: true });

// agentChatElement is what holds the chat. islandChatButton is the island's Chat, and phoneChatButton a phone's round button.
export const agentChatElement = () => el;
export const islandChatButton = () => toggle(islandChat(chatKeyName(), opening()));
export const phoneChatButton = () => toggle(phoneChat(opening()));
const opening = () => ({ title: `Chat with an agent (${chatKeyName()})`, "aria-keyshortcuts": chatKeyARIA(), "aria-expanded": "false", onclick: () => (opened ? close() : open()) });
function toggle(button) {
  button.hidden = !page;
  toggles.push(button);
  return button;
}

// draftsOf keeps what the viewer wrote to the agent of ID id and didn't send, and agentsToAsk are org's agents that a viewer
// who acts with can may chat with: those that work anywhere in it.
export const draftsOf = (id) => drafts.get(id) ?? drafts.set(id, new Map()).get(id);
export const agentsToAsk = async (org, can) => (can("agents.assign") ? (await readAgents(org)).agents.filter((a) => worksIn(a)) : []);
// introOf stands where nothing was said to agent yet, on its own page or over another, and whyNot in the composer's place for
// a viewer who can't ask it.
export const introOf = (org, agent, isOwnPage = false) => agentChatIntro(agentAvatar(agent.name, { size: 40 }), "Ask " + agent.name + " anything",
  `Only you two read it. ${isOwnPage ? "Name" : "It isn’t about the page you are on, so name"} what you mean, like ${org.issueKey ? org.issueKey + "-42 or " : ""}#412.`);
export const whyNot = (agent) => composerNote(agent.retiredAt ? agent.name + " is retired, and takes no more work." : agent.repositoryID ? agent.name + " works in " + agent.repositorySlug + " alone: ask it on a branch there." : "Asking an agent takes the Assign tasks permission.");
export const chatPage = (org, id) => agentPage(org, id) + "/conversation";

// setChatPage gives the chat org, the organization of the page on screen, where the viewer acts with can. A visitor has none,
// and neither has a page of no organization.
export function setChatPage(org, can) {
  const held = org && me && !visiting(org) ? { org, can } : null;
  if (held?.org.id !== page?.org.id) {
    close(false);
    talks.forEach((talk) => talk.stop());
    showAnswer(null);
  }
  page = held;
  for (const button of toggles) button.hidden = !page;
}
// setOwnPage says that a page shows all the chats with the agent of ID id: the chat closes, leaving its drafts to
// chatsPage, { shows, focus }, whose focus the buttons and the shortcut then call as long as it shows, by shows.
export function setOwnPage(id, chatsPage) {
  close(false);
  talks.get(id)?.stop();
  ownPage = chatsPage;
}

// chatWith opens the chat with the agent of ID id, and startChat a new one that starts with words.
export const chatWith = (id) => open({ agentID: id });
export const startChat = (words) => open({ words });

// isWritingInChat is whether the viewer writes in the chat, which stays as the page changes, and leaveChat closes it where it
// covers the page that they move to.
export const isWritingInChat = () => el.contains(document.activeElement) && document.activeElement.matches("textarea, input");
export const leaveChat = () => { if (phone.matches) close(false); };

// lastAgent is the ID of the agent that the viewer last chatted with in org, in this browser.
const lastAgentKey = (org) => "cobranch.chat." + org.slug;
const lastAgent = (org) => { try { return localStorage.getItem(lastAgentKey(org)); } catch { return null; } };
const keepLastAgent = (org, id) => { try { localStorage.setItem(lastAgentKey(org), id); } catch { /* a convenience: the first agent shows */ } };

// showAnswer has the buttons say that the agent of ID id answered, or with null that none did.
function showAnswer(id) {
  answeredID = id;
  for (const button of toggles) showAnswered(button, id !== null);
}

async function open({ agentID = null, words = "" } = {}) {
  if (ownPage?.shows()) return ownPage.focus();
  closeMenu();
  if (opened) close(false);
  const n = ++openingCount, { org, can } = page, from = document.activeElement;
  opened = { agents: [], talk: null, isChoosing: false };
  for (const button of toggles) button.setAttribute("aria-expanded", "true");
  el.setAttribute("aria-busy", "true"); // out of sight until it is read
  el.hidden = false;
  try {
    const agents = await agentsToAsk(org, can);
    if (n !== openingCount) return;
    opened.agents = agents;
    const find = (id) => agents.find((a) => a.id === id);
    if (answeredID && !find(answeredID)) showAnswer(null); // it was retired since
    const agent = agentID ? find(agentID) : find(answeredID) ?? find(lastAgent(org)) ?? agents[0];
    if (agent) await showTalk(agent, words);
    else draw(agentChatIntro(agentAvatar("", { size: 40, state: "free" }), "No agent to ask", agentID ? "This agent is retired, or you may not ask it." : org.name + " has no agent yet, or none that you may ask. Whoever manages agents can add one."));
  } catch (err) {
    if (n === openingCount) draw(agentChatNotices(notice("danger", null, "The chat couldn’t be read: " + err.message)));
  }
  if (n !== openingCount) return;
  el.removeAttribute("aria-busy");
  if (words || [from, document.body].includes(document.activeElement)) focusChat();
}

// focusChat puts the focus in the composer, or on a phone, where the keyboard would cover what was said, on the chat.
function focusChat() {
  const text = el.querySelector(".composer-text");
  if (text && !phone.matches) return text.focus();
  const section = el.firstElementChild;
  section.tabIndex = -1; // for code alone, as a page's heading is (lib/layout.js focusPage)
  section.focus({ preventScroll: true });
}

// close closes the chat, and answers whether it was open. The focus goes from it to the button that shows, unless isBack says
// that it goes elsewhere.
function close(isBack = true) {
  if (!opened) return false;
  const hadFocus = el.contains(document.activeElement), { talk } = opened;
  closeMenuIn(el);
  openingCount++;
  opened = null;
  el.hidden = true;
  el.replaceChildren();
  for (const button of toggles) button.setAttribute("aria-expanded", "false");
  if (talk) letGo(talk);
  if (hadFocus && isBack) toggles.find(shows)?.focus({ preventScroll: true });
  return true;
}
// closeAgentChat takes one step back from it: from the choice of another agent to the chat, and from the chat to the page. It
// answers whether there was one.
export function closeAgentChat() {
  if (!opened?.isChoosing) return close();
  choose(false);
  return true;
}
el.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.target.closest(".message-form")) return;
  e.preventDefault();
  closeAgentChat();
});
addEventListener("keydown", (e) => {
  if (e.repeat || !chatKey(e) || !page || !el.isConnected || document.querySelector("dialog[open]")) return;
  e.preventDefault();
  opened ? close() : open();
});

// letGo stops following a talk that shows no more, once its agent has nothing left to do in it.
function letGo(talk) {
  if (!talk.isWorking()) talk.stop();
}

// showTalk shows what the viewer says to agent, the latest of it, or, with words, a new chat that starts with them.
async function showTalk(agent, words = "") {
  const { org, can } = page, asking = opened, before = opened.talk;
  asking.askedID = agent.id;
  const latest = talks.has(agent.id) ? null : (await apiPage(agentSubject(org, agent, can).chat + "?limit=1")).data;
  if (opened !== asking || asking.askedID !== agent.id) return; // closed since, or another was chosen
  const talk = talks.get(agent.id) ?? talkWith(org, agent, can, latest);
  Object.assign(opened, { talk, isChoosing: false });
  if (before && before !== talk) letGo(before);
  keepLastAgent(org, agent.id);
  if (answeredID === agent.id) showAnswer(null);
  if (words) talk.startWith(words);
  draw();
}

// draw draws the chat: the agents to choose from, what is said to the one chosen, or instead, parts that say why there is
// neither.
function draw(...instead) {
  const { agents, talk, isChoosing } = opened, closeButton = iconButton("x", "Close", { size: 32, onclick: () => close() });
  if (!talk) return el.replaceChildren(agentChat(agentChatHeader({}, closeButton), ...instead));
  const { org } = page, { agent } = talk;
  const header = agentChatHeader({ face: agentAvatar(agent.name, { size: 32 }), name: agent.name, title: "Chat with another agent", "aria-expanded": String(isChoosing), onclick: () => choose(!opened.isChoosing) },
    [iconButton("plus", "New chat", { size: 32, onclick: () => { talk.startWith(""); choose(false); focusChat(); } }), talk.pageLink, closeButton]);
  el.replaceChildren(agentChat(header, ...(isChoosing ? [choicesOf(org, agents, agent)] : talk.parts)));
  if (!isChoosing) talk.shown();
}

// choose shows the agents to chat with, or goes back to the chat.
function choose(isChoosing) {
  if (opened.isChoosing === isChoosing) return;
  opened.isChoosing = isChoosing;
  draw();
  el.querySelector(isChoosing ? "[aria-current]" : ".agent-chat-agent")?.focus({ preventScroll: true });
}

// choicesOf are agents, of whom current's chat shows, each with what was said last with it, once that is read.
function choicesOf(org, agents, current) {
  const choices = agents.map((agent) => {
    const choice = agentChatChoice(agentAvatar(agent.name, { size: 28 }), agent.name, { isCurrent: agent.id === current.id, onclick: () => {
      const said = opened;
      showTalk(agent).then(() => { if (opened === said) focusChat(); }, (err) => { if (opened === said) showLastWords(choice, "It couldn’t be read: " + err.message); });
    } });
    api("GET", agentSubject(org, agent, page.can).chat + "?limit=1").then(({ threads: [latest] }) => {
      if (!latest) return showLastWords(choice, "Not talked to yet");
      const { title, words } = threadWords(latest.messages), at = latest.messages.at(-1)?.createdAt ?? latest.createdAt;
      showLastWords(choice, words || title, h("time", { datetime: at, title: whenExactly(at) }, ago(at)));
    }, () => {});
    return choice;
  });
  return agentChatChoices(choices, "Every agent of " + org.name + " that you may ask.");
}

// talkWith is what the viewer says to agent, one of org's, and what it answers, from latest on, the page of the chat that
// holds its latest thread, followed until stop: parts, what
// shows of it, shown, which hears that they do, and startWith, which starts a new chat with words in its composer.
function talkWith(org, agent, can, latest) {
  const stopped = new AbortController(), { signal } = stopped, s = agentSubject(org, agent, can);
  const { error, fail, live } = conversationNotices(), foot = agentChatFoot(), intro = introOf(org, agent), messages = agentChatMessages(intro);
  const atEnd = () => messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24, toEnd = () => { messages.scrollTop = messages.scrollHeight; };
  const pageLink = iconButton("maximize-2", "All your chats with " + agent.name, { size: 32, href: chatPage(org, agent.id), "data-nav": "" });
  const isShown = () => opened?.talk === talk;
  const board = threadBoard(s, { post: s.post, moderate: s.moderate, signal, fail, drafts: draftsOf(agent.id), atBottom: atEnd, keepDown: (was) => { if (was) toEnd(); },
    attach: (v) => { v.el.hidden = true; messages.append(v.el); },
    chat: { faceSize: 24, onTask: (t, isNews) => {
      if (isShown()) return;
      if (isNews && (t.state === "waiting" || !activeTask(t))) showAnswer(agent.id);
      letGo(talk);
    }, onSettled: () => { if (!isShown()) letGo(talk); } } });
  const showThread = (shownView) => {
    for (const v of board.views.values()) v.el.hidden = v !== shownView;
    intro.hidden = !!shownView;
    const box = shownView ? board.writerOf(shownView) : newBox;
    if (box.form !== foot.firstElementChild) foot.replaceChildren(box.form);
    pageLink.setAttribute("href", chatPage(org, agent.id) + "#thread-" + (shownView?.t.id ?? "new"));
    if (shownView) board.show(shownView);
    fitText(box.text);
    toEnd();
  };
  const newBox = board.newThreadBox((t) => {
    const hadFocus = foot.contains(document.activeElement);
    board.place(t);
    showThread(board.views.get(t.id));
    if (hadFocus) focusChat();
  });
  const talk = { agent, parts: [agentChatNotices(error, live), messages, foot], pageLink, isWorking: board.isWorking,
    shown: () => { fitText(foot.querySelector("textarea")); toEnd(); },
    startWith: (words) => { showThread(null); if (words) newBox.fill(words); },
    stop: () => { stopped.abort(); if (talks.get(agent.id) === talk) talks.delete(agent.id); } };
  talks.set(agent.id, talk);
  latest.threads.forEach((t) => board.place(t));
  showThread([...board.views.values()][0] ?? null);
  followChat(s.chat, latest.updatesCursor, board.apply, live, signal);
  return talk;
}
