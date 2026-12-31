// A chat with an agent over the page, as Figma's component Agent chat draws it (ui/agentchat.css): a function for each part,
// which lib/agentchat.js calls. What is said in it is lib/ui/conversation.js's.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { menuHeading, menuNote } from "./overlay.js";

// agentChat is an Agent chat, of parts: its header (agentChatHeader), then agentChatNotices, on how it stands, over
// agentChatMessages, which scroll, over agentChatFoot, which holds the Composer; or in their place agentChatChoices, or
// agentChatIntro alone.
export const agentChat = (...parts) => h("section", { class: "agent-chat", "aria-label": "Chat with an agent" }, parts);

// agentChatHeader says whom the chat is with, name, by face, its avatar of 32, and that nobody else reads it; the name is a
// button of attrs, which opens the agents to chat with. Without a name it is a title. tools are what else can be done.
export const agentChatHeader = ({ face, name, ...attrs }, tools) => h("header", { class: "agent-chat-header" }, name
  ? h("button", { class: "agent-chat-agent", type: "button", ...attrs }, face, h("span", { class: "agent-chat-agent-words" },
    h("span", { class: "agent-chat-name" }, h("span", {}, name), icon("chevron-down")), h("span", { class: "agent-chat-readers" }, icon("lock"), h("span", {}, "Only you and " + name))))
  : h("h2", { class: "agent-chat-title" }, "Chat with an agent"), h("div", { class: "agent-chat-tools" }, tools));

export const agentChatNotices = (...notices) => h("div", { class: "agent-chat-notices" }, notices);
export const agentChatMessages = (...parts) => h("div", { class: "agent-chat-messages" }, parts);
export const agentChatFoot = () => h("div", { class: "agent-chat-foot" });

// agentChatIntro stands where a chat has no message yet, or where there is no agent to chat with: face, an avatar of 40, over
// title and words.
export const agentChatIntro = (face, title, words) => h("div", { class: "agent-chat-intro" }, face, h("h3", { class: "agent-chat-intro-title" }, title), h("p", {}, words));

// agentChatChoices are the agents to chat with, each an agentChatChoice, over note, words on which they are.
export const agentChatChoices = (choices, note) => h("div", { class: "agent-chat-choices" }, h("div", { class: "agent-chat-choices-rows", role: "group", "aria-label": "Chat with" }, menuHeading("Chat with"), choices), menuNote(note));

// agentChatChoice is one of them, by face, its avatar of 28, and name, a button of attrs. showLastWords says under the name
// what was said last with that agent, words, and when, a time, if anything was.
export const agentChatChoice = (face, name, { isCurrent, ...attrs }) => h("button", { class: "agent-chat-choice", type: "button", "aria-current": isCurrent ? "true" : null, ...attrs }, face,
  h("span", { class: "agent-chat-choice-words" }, h("span", { class: "agent-chat-choice-name" }, name), h("span", { class: "agent-chat-choice-last" }, "\u00a0")));
export function showLastWords(choice, words, when = null) {
  choice.querySelector(".agent-chat-choice-last").textContent = words;
  if (when) choice.append(when);
}
