// What a list says that a thread of messages is about, as the page of an agent's chats does (lib/agentchatpage.js) and the
// chat's list of agents (lib/agentchat.js).

import { plainSubject } from "./subjectline.js";

// linesOf are the lines of a message's Markdown that hold words, without the marks around them.
const linesOf = (body) => body.split("\n").filter((line) => !/^\s*(?:`{3,}|~{3,}|\|?\s*:?-{3,})/.test(line))
  .map((line) => plainSubject(line.replace(/^\s*(?:(?:>|#{1,6}|[-*+](?:\s+\[[ xX]\])?|\d+[.)])\s+)*/, "").replaceAll("![", "[")).trim()).filter(Boolean);

// threadWords is what a list says a thread of messages is about: its title, the first line written in it, without whom
// it was put to; and words, what was said last in it, or what else its only message says.
export function threadWords(messages) {
  const written = messages.filter((m) => !m.deletedAt).map((m) => linesOf(m.body)).filter((lines) => lines.length);
  if (!written.length) return { title: messages.length && messages.every((m) => m.deletedAt) ? "Deleted messages" : "No words", words: "" };
  const [title, ...rest] = written[0];
  return { title: title.replace(/^(?:@[A-Za-z0-9-]+[,:]?\s+)+/, ""), words: (written.length > 1 ? written.at(-1) : rest).join(" ") };
}
