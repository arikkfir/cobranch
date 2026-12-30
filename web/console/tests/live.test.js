// Tests of how a page that follows its lists draws itself again (lib/live.js): at once while the viewer has a menu of
// the shell open or writes in the shell, and only once they are done with any dialog, or a menu or a field of the page
// (lib/popovers.js); keeping the page's filters. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import "./support/dom.js";

const { body } = document;
Object.assign(document, { hidden: false });
globalThis.window = globalThis;
globalThis.innerHeight = 900;
globalThis.location = new URL("http://console.test/acme");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

const { h } = await import("../public/assets/lib/dom.js");
const { drawAgain, followLists, keepingFilters } = await import("../public/assets/lib/live.js");
const { mentionMenu } = await import("../public/assets/lib/mentionmenu.js");
const { closeMenu, openOver } = await import("../public/assets/lib/menu.js");
const { mentionsIn, principal } = await import("../public/assets/lib/principal.js");
const { setAgents } = await import("../public/assets/lib/state.js");
const { editableWord } = await import("../public/assets/lib/ui/forms.js");
const { menu, menuItem } = await import("../public/assets/lib/ui/overlay.js");
setAgents({ id: "o1", slug: "acme", name: "Acme" }, [{ id: "a1", name: "Builder", username: "builder" }], true);

let island, heading, main, conversation;
beforeEach(() => {
  island = h("header", { class: "island" });
  heading = h("div", { class: "app-page-heading" });
  main = h("main", { class: "page" });
  conversation = h("aside", { class: "app-conversation" });
  body.replaceChildren(island, h("div", { class: "app-content" }, heading, main), conversation);
  document.activeElement = body;
});

// passes lets millis of the mocked time pass, with the promises each quarter of a second settles.
async function passes(millis) {
  for (let left = millis; left >= 0; left -= 250) {
    await new Promise((resolve) => setImmediate(resolve));
    if (left) mock.timers.tick(Math.min(left, 250));
  }
}

// menuOf opens a menu from a button in part, which calls onClose once it closes, and answers what closes it.
function menuOf(part, onClose) {
  const button = h("button");
  part.append(button);
  openOver(menu("More", menuItem("Rename")), button, { onClose });
  return closeMenu;
}
// writes types text in a text box in part, with the @ menu every Markdown text box has, and answers what clears it.
function writes(part, text) {
  const box = mentionMenu(h("textarea"));
  part.append(box);
  box.focus();
  Object.assign(box, { value: text, selectionStart: text.length, selectionEnd: text.length });
  box.dispatchEvent(new Event("input"));
  return () => { box.value = ""; box.blur(); };
}
// hovers rests the pointer on el, a principal, until its card opens, and answers what takes it away.
async function hovers(el) {
  el.dispatchEvent(new Event("mouseenter"));
  await passes(300);
  return () => el.dispatchEvent(new Event("mouseleave"));
}
const alice = { id: "u1", displayName: "Alice", username: "alice", kind: "user" };

test("a page whose list changes draws itself again", async (t) => {
  // open does what the viewer does, and answers what ends it; popoverCount is how many popovers that opens.
  const cases = [
    { name: "with nothing open", open: () => () => {}, popoverCount: 0, wantWaits: false },
    { name: "with a menu of the island open", open: () => menuOf(island), popoverCount: 1, wantWaits: false },
    { name: "with a menu of the conversation open", open: () => menuOf(conversation), popoverCount: 1, wantWaits: false },
    { name: "with text in the conversation's composer, which has the focus", open: () => writes(conversation, "a draft"), popoverCount: 0, wantWaits: false },
    { name: "with the @ menu of the conversation's composer open", open: () => writes(conversation, "ask @bui"), popoverCount: 1, wantWaits: false },
    { name: "with a menu of the island open and text in the conversation's composer", open: () => { const clear = writes(conversation, "a draft"), close = menuOf(island); return () => { close(); clear(); }; },
      popoverCount: 1, wantWaits: false },
    { name: "with the card of a principal in the conversation open", open: () => { const el = principal(alice); conversation.append(el); return hovers(el); }, popoverCount: 1, wantWaits: false },
    { name: "after a menu of its own closes", open: () => menuOf(main), popoverCount: 1, wantWaits: true },
    { name: "after a menu of its heading closes", open: () => menuOf(heading), popoverCount: 1, wantWaits: true },
    { name: "after a menu closes whose button was drawn anew meanwhile", open: () => { const close = menuOf(main); main.replaceChildren(h("button")); return close; }, popoverCount: 1, wantWaits: true },
    { name: "after a menu closes whose button the menu before it drew anew as it closed", open: () => { menuOf(main, () => main.replaceChildren(h("button"))); return menuOf(main); }, popoverCount: 1, wantWaits: true },
    { name: "after a popover closes that didn't say where it opened from", open: () => { const list = h("div", { class: "app-popover" }); body.append(list); return () => list.remove(); }, popoverCount: 1, wantWaits: true },
    { name: "after the @ menu of one of its text boxes closes", open: () => writes(main, "ask @bui"), popoverCount: 1, wantWaits: true },
    { name: "after the card of one of its principals closes", open: () => { const el = principal(alice); main.append(el); return hovers(el); }, popoverCount: 1, wantWaits: true },
    { name: "after the card of a principal in one of its documents closes", open: () => {
      const mention = h("a", { class: "mention", "data-username": "alice", "data-kind": "user" }, "@alice");
      Object.defineProperty(mention, "isConnected", { value: true });
      const frame = Object.assign(h("iframe"), { contentDocument: { querySelectorAll: () => [mention] } });
      main.append(frame);
      mentionsIn(frame);
      return hovers(mention);
    }, popoverCount: 1, wantWaits: true },
    { name: "after the check of a value saved in place ends", open: () => { const word = editableWord("Name", "Acme", { save() {}, field() {}, state: "saved" }); main.append(word); return () => word.querySelector(".icon").remove(); },
      popoverCount: 0, wantWaits: true },
    { name: "after a dialog closes", open: () => { const dialog = h("dialog", { open: "" }); body.append(dialog); return () => dialog.remove(); }, popoverCount: 0, wantWaits: true },
    { name: "after one of its fields loses the focus", open: () => writes(main, ""), popoverCount: 0, wantWaits: true },
    { name: "after a field of its own holds nothing unsaved", open: () => { const clear = writes(main, "a draft"); body.focus(); return clear; }, popoverCount: 0, wantWaits: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        let change, drawCount = 0;
        globalThis.fetch = (url) => url.includes("waitSeconds") ? new Promise((resolve) => { change = () => resolve(Response.json({ branches: [] }, { headers: { ETag: '"2"' } })); })
          : Promise.resolve(Response.json({ members: [] }));
        const close = await c.open();
        assert.equal(body.querySelectorAll(".app-popover").length, c.popoverCount, "popovers open");
        followLists([["/branches", '"1"']], () => true, () => drawAgain(async () => { drawCount++; }, () => true));
        await passes(250);
        change();
        await passes(5000);
        assert.equal(drawCount, c.wantWaits ? 0 : 1, "draws while it is open");
        close();
        await passes(1250);
        assert.equal(drawCount, 1, "draws once it closed");
      } finally {
        mock.timers.reset();
      }
    });
  }
});

test("a page drawn again keeps its own filter, not a search field of the shell", async () => {
  const search = (value) => Object.assign(h("input", { type: "search" }), { value });
  const shellSearch = search("jump to");
  island.append(shellSearch);
  main.append(search("fix"));
  main.children[0].focus();
  await keepingFilters(async () => main.replaceChildren(search("")));
  assert.deepEqual([shellSearch.value, main.children[0].value], ["jump to", "fix"]);
  assert.equal(document.activeElement, main.children[0]);
});

test("a page drawn again keeps each of its filters, though another list has one by then", async () => {
  const search = (name, value) => Object.assign(h("input", { type: "search", "aria-label": name }), { value });
  const values = () => main.children.map((el) => [el.getAttribute("aria-label"), el.value]);
  main.append(search("Filter agents of repositories", "web"));
  main.children[0].focus();
  await keepingFilters(async () => main.replaceChildren(search("Filter agents", ""), search("Filter agents of repositories", "")));
  assert.deepEqual([values(), document.activeElement === main.children[1]], [[["Filter agents", ""], ["Filter agents of repositories", "web"]], true]);
  main.children[0].value = "critic";
  main.children[0].focus();
  await keepingFilters(async () => main.replaceChildren(search("Filter agents", ""), search("Filter agents of repositories", "")));
  assert.deepEqual([values(), document.activeElement === main.children[0]], [[["Filter agents", "critic"], ["Filter agents of repositories", "web"]], true]);
});
