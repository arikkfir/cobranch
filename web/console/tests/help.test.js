// Tests of Help (pages/help.js, lib/componentindex.js): the index of the Console's components, which finds one by its name
// or its code, and the components page, whose index says which one its reader is at. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/shell.js";
import { ScrolledPage } from "./support/scrolledpage.js";

// What the specimens of a rendered document and of a terminal need of a browser.
Object.assign(globalThis, { ResizeObserver: class { observe() {} }, Node: class { static TEXT_NODE = 3; static ELEMENT_NODE = 1; }, DOMParser: class { parseFromString() { return { body: { childNodes: [] } }; } },
  getComputedStyle: () => ({ getPropertyValue: () => "", colorScheme: "light" }) });

const { h } = await import("../public/assets/lib/dom.js");
const { default: show } = await import("../public/assets/pages/help.js");

// helpAt is the page of Help at path, which shows; namesIn are the names its index shows, by family.
const helpAt = (path) => {
  location.href = "https://console.test" + path;
  const main = h("main");
  document.body.replaceChildren(main);
  show({ main, rest: location.pathname.split("/").slice(2) });
  return main;
};
const textsOf = (els) => els.map((el) => el.textContent);
const namesIn = (page) => Object.fromEntries(page.querySelectorAll(".component-family").filter((family) => !family.hidden)
  .map((family) => [family.querySelector("h2").textContent, textsOf(family.querySelectorAll("li").filter((line) => !line.hidden))]));
const searchFor = (page, words) => {
  const input = page.querySelector("input");
  input.value = words;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeEach(() => {
  new ScrolledPage();
  history.replaceState = (state, title, address) => { location.href = new URL(address, location).href; };
});

test("the index names each component once, in plain words, and counts them", () => {
  const page = helpAt("/help"), names = Object.values(namesIn(page)).flat();
  assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i || !/^[A-Z][a-z]+( [a-z]+)*$/.test(name)), []);
  assert.match(page.querySelector("h1").textContent, new RegExp(`built from ${names.length} components`));
});

test("every name of the index leads to a section of the components page", () => {
  const links = helpAt("/help").querySelectorAll(".component-name").map((a) => a.getAttribute("href"));
  const sections = helpAt("/help/components").querySelectorAll("section.specimens").map((section) => "/help/components#" + section.id);
  assert.deepEqual([...new Set(links)], sections);
});

test("the search finds a component by its name or its code", async (t) => {
  const cases = [
    { name: "its name, in either case", words: "HERO", want: { Containers: ["Hero"] } },
    { name: "a part of the names of several families", words: "segm", want: { "Choices and fields": ["Segmented control"], Conversation: ["Segmented links"] } },
    { name: "its builder", words: "statusWord", want: { "Status and people": ["Status word"] } },
    { name: "a class that no builder writes", words: ".branch-link", want: { Patterns: ["Branch link"] } },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const page = helpAt("/help");
      searchFor(page, c.words);
      assert.deepEqual(namesIn(page), c.want);
    });
  }
});

test("the address keeps the words looked for", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = helpAt("/help");
  searchFor(page, "tree row");
  t.mock.timers.tick(250);
  assert.equal(location.search, "?q=tree+row");
  assert.deepEqual(namesIn(helpAt("/help" + location.search)), { Code: ["Tree row"] });
});

test("an index in which no component goes by the words says so, and shows all of them again", () => {
  const page = helpAt("/help?q=carousel");
  assert.equal(page.querySelector(".empty-state-title").textContent, "No component goes by “carousel”");
  page.querySelectorAll("button").find((button) => button.textContent === "Show all of them").click();
  assert.equal(page.querySelector(".empty-state"), null);
  assert.equal(Object.keys(namesIn(page)).length, 11);
});

test("the components page's index marks what its reader is at", () => {
  const page = helpAt("/help/components"), sections = page.querySelectorAll("section.specimens");
  const marked = () => textsOf(page.querySelectorAll(".component-name").filter((a) => a.getAttribute("aria-current")));
  // Each section is 100 pixels tall, under 200 of the page's header.
  sections.forEach((section, i) => {
    section.getClientRects = () => [{}];
    section.getBoundingClientRect = () => ({ top: 200 + 100 * i - document.documentElement.scrollTop });
  });
  const cases = [{ top: 10, want: ["Logo", "Mark small"] }, { top: 300, want: ["Button", "Icon button", "Title menu", "Setting button", "Link"] }, { top: 0, want: ["Logo", "Mark small"] }];
  assert.deepEqual(marked(), cases[0].want);
  for (const { top, want } of cases) {
    document.documentElement.scrollTo({ top });
    assert.deepEqual(marked(), want, "at " + top);
  }
});

test("the components page stops listening to the page's scrolling once it is left, scrolled or not", () => {
  const listeners = new Set(), { addEventListener, removeEventListener } = document;
  document.addEventListener = (type, listener, ...rest) => { if (type === "scroll") listeners.add(listener); addEventListener.call(document, type, listener, ...rest); };
  document.removeEventListener = (type, listener, ...rest) => { listeners.delete(listener); removeEventListener.call(document, type, listener, ...rest); };
  try {
    for (const top of [0, 300]) {
      const page = helpAt("/help/components");
      page.querySelectorAll("section.specimens").forEach((section) => { section.getClientRects = () => (section.isConnected ? [{}] : []); });
      document.documentElement.scrollTo({ top });
      assert.equal(listeners.size, 1, "while it shows, at " + top);
      document.body.replaceChildren();
      document.documentElement.scrollTo({ top: top + 100 });
      assert.equal(listeners.size, 0, "after it, from " + top);
    }
  } finally {
    Object.assign(document, { addEventListener, removeEventListener });
  }
});
