// The choice of who reads the message that a composer of an activity writes (lib/chat.js composerBox): everyone who reads
// what the activity is about, or those its writer names, alone. A reply starts with the readers of the message it answers,
// and can only have fewer. Nobody changes it once it is posted (docs/cobranch/designs/activity.mdx, "Who reads a message").

import { h } from "./dom.js";
import { andList, capitalized } from "./format.js";
import { peopleOf } from "./mentionmenu.js";
import { mentionChoices } from "./mentiondata.js";
import { opens } from "./menu.js";
import { allWords, letWords, onlyWords, readerOf, wontRead, wontReadWords } from "./readers.js";
import { agents, me } from "./state.js";
import { secondaryButton } from "./ui/actions.js";
import { askMenuRow, composerReaders, readerMenu, readerName, showComposerReaders, showWarning } from "./ui/conversation.js";
import { textField } from "./ui/forms.js";
import { agentAvatar, personAvatar } from "./ui/people.js";

let menuCount = 0; // so that each menu names its choices apart

const isMe = ({ id }) => id === me?.id;
const faceOf = (reader, size) => (reader.kind === "agent" ? agentAvatar : personAvatar)(reader.name, { size });
// othersOf are the readers of m but the viewer, or null for a message for everyone.
export const othersOf = (m) => m?.readers?.map((p) => readerOf(p, agents.get(p.id))).filter((reader) => !isMe(reader)) ?? null;

// readerChoice is the choice for a message about subject s, whose readers say who everyone is, of the organization org, by
// its slug. answered is the message it answers, if any, and isForAll says that it is for everyone and stays so, as an answer
// to a review comment is. text is what is written, asked answers the ID of the agent it asks, and form() the composer.
//
// el is the mark that says who reads it, a button where there is a choice. named answers those named, null for none named,
// and take has it name others. isMissing says that nobody is named yet, and open opens the menu for the first name. warn says
// whom the text names who won't read it.
export function readerChoice(s, org, { answered = null, isForAll = false, text, asked, form }) {
  const inherited = isForAll ? null : othersOf(answered), { name } = s.readers;
  const isChoice = !isForAll && (!inherited || inherited.length > 1);
  let named = null, field = null;
  const el = composerReaders(name, s.readers.words, s.readers.firstWords, { isButton: isChoice });
  const others = () => named ?? inherited; // null for everyone
  const show = () => {
    const readers = others();
    if (!readers) showComposerReaders(el, s.readers.name, s.readers.words, s.readers.firstWords);
    else showComposerReaders(el, null, readers.length ? onlyWords(readers) : "Only those you name", undefined, { isOnly: true, title: readers.length ? allWords(readers) : null });
  };
  // members are the people, once they are read, and the agents of the organization, and known those whom the menu offers: the
  // readers that a reply can only have fewer of, or members, of whom the API refuses one who doesn't read the subject.
  const members = () => [...[...agents.values()].filter((a) => !a.retiredAt).map((a) => readerOf({ ...a, kind: "agent" })), ...(peopleOf(org).people ?? []).map((p) => readerOf(p))].filter((reader) => !isMe(reader));
  const known = () => inherited ?? members();
  const warn = () => {
    const readers = others();
    const without = readers ? wontRead(text.value, asked(), inherited ? [...inherited, ...members().filter(({ id }) => !inherited.some((reader) => reader.id === id))] : members(), readers.map(({ id }) => id)) : [];
    const allowed = known(), isLetIn = isChoice && without.every(({ id }) => allowed.some((reader) => reader.id === id));
    showWarning(form(), without.length ? wontReadWords(without) : null, isLetIn && without.length ? secondaryButton(letWords(without), { size: "xs", onclick: () => { take([...others(), ...without]); text.focus(); } }) : null);
  };
  const take = (readers) => {
    named = readers;
    show();
    warn();
  };
  // choices is the list of those that field finds, which it moves through, and takes with Enter.
  const choices = (list, add) => {
    let found = [], active = 0;
    const mark = () => list.childNodes.forEach((row, i) => {
      row.setAttribute("aria-selected", String(i === active));
      if (i === active) field.setAttribute("aria-activedescendant", row.id);
    });
    const draw = (isAll = false) => {
      const chosenIDs = (named ?? []).map(({ id }) => id), left = known().filter(({ id }) => !chosenIDs.includes(id));
      const query = field.value.trim().replace(/^@/, ""), isAgent = ({ kind }) => kind === "agent";
      const { agents: agentsFound, people } = mentionChoices(left.filter(isAgent), left.filter((reader) => !isAgent(reader)).map(({ id, name: displayName, username }) => ({ userID: id, displayName, username })), query);
      found = query || isAll ? [...agentsFound, ...people] : [];
      active = 0;
      list.replaceChildren(...found.map((c) => askMenuRow(faceOf(c, 24), c.name, "@" + c.username, { role: "option", id: list.id + "-" + c.id, onpointerdown: (e) => e.preventDefault(), onclick: () => add(c) })));
      list.hidden = !found.length;
      field.setAttribute("aria-expanded", String(!!found.length));
      field.removeAttribute("aria-activedescendant");
      mark();
    };
    field.addEventListener("input", () => { draw(); if (!inherited) peopleOf(org).request.then(() => field.isConnected && draw()); });
    field.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown" && !found.length) draw(true);
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        active = (active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length;
        mark();
      } else if (e.key === "Enter" && found.length) add(found[active]);
      else if (e.key === "Backspace" && !field.value && named?.length) add(null);
      else if (e.key !== "Enter") return;
      e.preventDefault();
    });
    return draw;
  };
  const build = () => {
    const id = "reader-menu-" + ++menuCount;
    field = textField({ role: "combobox", placeholder: "Add someone who reads " + (inherited ? "it" : name), "aria-label": "Add a reader", "aria-autocomplete": "list", "aria-controls": id, autocomplete: "off" });
    const chips = h("div", {}), list = h("div", { id, role: "listbox", "aria-label": "Readers", hidden: true });
    // add names c too, or takes the last named away, without one.
    const add = (c) => {
      take(c ? [...named, ...known().filter(({ id }) => id === c.id)] : named.slice(0, -1));
      field.value = "";
      draw();
      drawChips();
      field.focus();
    };
    const drawChips = () => {
      chips.hidden = !named?.length;
      chips.replaceChildren(...(named ?? []).map((reader) => readerName(faceOf(reader, 20), reader.name, () => {
        take(named.filter((other) => other.id !== reader.id));
        drawChips();
        draw();
        field.focus();
      })));
    };
    const everyone = inherited ? { words: "Everyone who reads what it answers", note: andList([...inherited.map((reader) => reader.name), "you"]) + "." }
      : { words: "Everyone who reads " + name, note: "Now and later" + (s.readers.isPublic ? ", visitors who aren’t signed in too." : s.readers.orgName ? ". " + capitalized(name) + " is private to " + s.readers.orgName + "." : ".") };
    const menu = readerMenu(id, { everyone, isOnly: named !== null, chips, field, list, pick: (isOnly) => {
      take(isOnly ? [] : null);
      drawChips();
      if (isOnly) field.focus();
    } });
    const draw = choices(list, add);
    drawChips();
    return menu;
  };
  if (isChoice) opens(el, build, { gap: 16 }); // under the composer, not over its end
  const check = () => {
    if (!others()) return;
    warn();
    if (!peopleOf(org).people) peopleOf(org).request.then(warn);
  };
  text.addEventListener("input", check);
  show();
  return { el, take, warn: check, named: () => named, isMissing: () => named?.length === 0, open: () => {
    if (el.getAttribute("aria-expanded") !== "true") el.click();
    field.focus();
  } };
}
