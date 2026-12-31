// Tests of the way around (lib/ui/shell.js): what the Island, the Phone header and the Phone bar hold for whom sees them,
// what is drawn again as the page changes and what stays, what their menus open with, and the Crumbs. How a menu opens
// and closes is in menu.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";
import { mark } from "../public/assets/lib/brand.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { closeMenu } from "../public/assets/lib/menu.js";
import { iconButton } from "../public/assets/lib/ui/actions.js";
import { menuItem } from "../public/assets/lib/ui/overlay.js";
import { crumbTrail, island, islandChat, islandDonate, islandMenu, islandSearch, latestAgent, latestIssue, latestRepository, latestRows, menuSetting, organizationChoice, phoneActions, phoneBar, phoneChat, phoneHeader, showAnswered } from "../public/assets/lib/ui/shell.js";

const { body } = document;
const shown = () => body.querySelector(".app-popover");
const rowsOf = (el) => el.querySelectorAll("[role^=menuitem]").map((row) => row.textContent);
const phoneSearch = () => iconButton("search", "Search", { size: 36 });
const placeOf = (el, name) => el.querySelectorAll("nav a, a.phone-bar-place").find((a) => a.textContent === name);

// member is what holds for a member of an organization at Today, whose places say what each menu's rows were asked by.
const all = [["Today", "house"], ["Issues", "circle-dot"], ["Repositories", "folder-git-2"], ["Agents", "bot"], ["Artifacts", "file"]];
const placesOf = (names, says = "") => all.filter(([name]) => names.includes(name)).map(([name, glyph]) => ({ name, glyph, href: "/acme/" + name.toLowerCase(), ...(name === "Today" ? {} : { rows: () => menuItem("All " + name.toLowerCase() + says) }) }));
const everyPlace = all.map(([name]) => name);
const member = (now = {}) => ({ homeHref: "/", chat: islandChat("⌘J"), organization: { name: "Acme", rows: () => menuItem("Settings") }, places: placesOf(everyPlace), currentHref: "/acme/today",
  viewer: { name: "Noa Levi", rows: () => menuItem("Sign out") }, ...now });
const visitor = (now = {}) => ({ homeHref: "/", organization: { name: "Acme" }, places: [{ name: "Repositories", href: "/acme/repositories", glyph: "folder-git-2" }], currentHref: "/acme/repositories", viewer: { signInHref: "/sign-in" }, ...now });

beforeEach(() => {
  closeMenu();
  body.replaceChildren();
  body.focus();
});

// pressDown opens the menu of link, or of a button, from the keyboard.
const pressDown = (link) => { link.focus(); link.dispatchEvent({ type: "keydown", key: "ArrowDown", bubbles: true }); };

// said is what el holds, in order: each link by where it leads, each button by its name, with what it opens and how it
// stands, and the words that are neither.
const said = (el) => el.querySelectorAll("a, button, .island-name, .phone-header-parent, .island-divider").flatMap((part) => {
  if (part.matches("hr")) return "|";
  if (part.matches("span")) return part.closest("button") ? [] : part.textContent;
  const name = part.getAttribute("aria-label") ?? part.textContent;
  return [name, part.getAttribute("href") && "to " + part.getAttribute("href"), part.getAttribute("aria-haspopup") && "opens", part.getAttribute("aria-current") && "current"].filter(Boolean).join(" ");
});

test("what stands on the island and on a phone's bars, for whom", async (t) => {
  const home = "Cobranch: home to /";
  const cases = [
    { name: "a member's island", el: () => island(member()).el, want: [home, "Acme opens", "|", "Today to /acme/today current", "Issues to /acme/issues opens", "Repositories to /acme/repositories opens", "Agents to /acme/agents opens",
      "Artifacts to /acme/artifacts opens", "|", "Chat", "Your account, Noa Levi opens"] },
    { name: "a member who may not see the agents", el: () => island(member({ places: placesOf(["Today", "Issues"]) })).el, want: [home, "Acme opens", "|", "Today to /acme/today current", "Issues to /acme/issues opens", "|", "Chat", "Your account, Noa Levi opens"] },
    { name: "a page that is none of the places", el: () => island(member({ places: placesOf(["Issues"]), currentHref: null })).el, want: [home, "Acme opens", "|", "Issues to /acme/issues opens", "|", "Chat", "Your account, Noa Levi opens"] },
    { name: "Search, after Chat", el: () => island(member({ search: islandSearch("⌘K"), places: placesOf(["Issues"]) })).el, want: [home, "Acme opens", "|", "Issues to /acme/issues opens", "|", "Chat", "Search", "Your account, Noa Levi opens"] },
    { name: "ways to donate, after Search", el: () => island(member({ search: islandSearch("⌘K"), donate: islandDonate([]), places: placesOf(["Issues"]) })).el, want: [home, "Acme opens", "|", "Issues to /acme/issues opens", "|", "Chat", "Search", "Donate opens", "Your account, Noa Levi opens"] },
    { name: "a visitor's island", el: () => island(visitor()).el, want: [home, "Acme", "|", "Repositories to /acme/repositories current", "|", "Sign in to /sign-in"] },
    { name: "a phone's header at a place", el: () => phoneHeader(member()).el, want: [home, "Acme opens", "Your account, Noa Levi opens"] },
    { name: "a phone's header with Search", el: () => phoneHeader(member({ search: phoneSearch() })).el, want: [home, "Acme opens", "Search", "Your account, Noa Levi opens"] },
    { name: "a phone's header with Search, inside a place", el: () => phoneHeader(member({ search: phoneSearch(), parent: { name: "Issues", href: "/acme/issues" } })).el, want: ["Back to Issues to /acme/issues", "Issues", "Search"] },
    { name: "a phone's header inside a place", el: () => phoneHeader(member({ parent: { name: "Issues / KF-61", href: "/acme/issues" }, more: () => [] })).el, want: ["Back to Issues / KF-61 to /acme/issues", "Issues / KF-61", "More opens"] },
    { name: "a phone's header inside a place with nothing else to do", el: () => phoneHeader(member({ parent: { name: "Issues", href: "/acme/issues" } })).el, want: ["Back to Issues to /acme/issues", "Issues"] },
    { name: "a visitor's phone header", el: () => phoneHeader(visitor()).el, want: [home, "Acme", "Sign in to /sign-in"] },
    { name: "a visitor's phone header inside a place, where they still sign in", el: () => phoneHeader(visitor({ parent: { name: "Repositories", href: "/acme" } })).el, want: ["Back to Repositories to /acme", "Repositories", "Sign in to /sign-in"] },
    { name: "a phone's bar", el: () => phoneBar(member({ places: placesOf(["Today", "Issues"]), currentHref: "/acme/issues" })).el, want: ["Today to /acme/today", "Issues to /acme/issues opens current"] },
  ];
  for (const { name, el, want } of cases) await t.test(name, () => assert.deepEqual(said(el()), want));
});

test("the buttons that open the chat with an agent say once one answered there", () => {
  for (const button of [islandChat("⌘J"), phoneChat()]) {
    const now = () => [button.getAttribute("aria-label"), button.classList.contains("chat-answered")];
    assert.deepEqual(now(), ["Chat", false]);
    showAnswered(button, true);
    assert.deepEqual(now(), ["Chat, an agent answered", true]);
    showAnswered(button, false);
    assert.deepEqual(now(), ["Chat", false]);
  }
});

test("a press of Sign in is heard before it is followed", () => {
  const { el } = island(visitor({ viewer: { signInHref: "/sign-in", onSignIn: (e) => { e.currentTarget.href = "/sign-in?return=/acme"; } } }));
  const signIn = el.querySelector(".island-end a");
  signIn.click();
  assert.equal(signIn.href, "/sign-in?return=/acme");
});

test("a phone's bar has an icon for each place, and its words for whoever can't see it", () => {
  const [today, issues] = phoneBar(member({ places: placesOf(["Today", "Issues"]) })).el.children;
  assert.deepEqual([today.firstElementChild.outerHTML, issues.firstElementChild.outerHTML], [icon("house").outerHTML, icon("circle-dot").outerHTML]);
  assert.deepEqual([issues.textContent, issues.title], ["Issues", "Issues"]);
});

test("a move to another page marks its place, and draws nothing else again", async (t) => {
  for (const [name, build] of Object.entries({ island, phoneBar })) {
    await t.test(name, () => {
      const { el, show } = build(member());
      body.append(el);
      const [today, issues] = ["Today", "Issues"].map((place) => placeOf(el, place));
      const parts = el.querySelectorAll("*").length;
      issues.focus();
      show(member({ currentHref: "/acme/issues" }));
      assert.deepEqual([today.getAttribute("aria-current"), issues.getAttribute("aria-current")], [null, "page"]);
      assert.deepEqual([placeOf(el, "Issues") === issues, document.activeElement === issues, el.querySelectorAll("*").length], [true, true, parts]);
      show(member({ currentHref: null }));
      assert.equal(el.querySelector("[aria-current]"), null);
    });
  }
});

test("show draws again only what changed", async (t) => {
  // parts are the island's that show may draw again, by a name for each.
  const parts = { organization: ".island-start", places: "nav", viewer: ".island-end" };
  const cases = [
    { name: "nothing", now: {}, drawn: [] },
    { name: "rows that a page answers anew", now: { places: placesOf(everyPlace, ", read again") }, drawn: [] },
    { name: "the organization's name", now: { organization: { name: "Globex", rows() {} } }, drawn: ["organization"] },
    { name: "an organization without a menu", now: { organization: { name: "Acme" } }, drawn: ["organization"] },
    { name: "a place that is gone", now: { places: placesOf(["Today", "Issues"]) }, drawn: ["places"] },
    { name: "the viewer signed out", now: { viewer: { signInHref: "/sign-in" } }, drawn: ["viewer"] },
  ];
  for (const { name, now, drawn } of cases) {
    await t.test(name, () => {
      const { el, show } = island(member());
      const before = Object.values(parts).map((part) => el.querySelector(part).lastElementChild);
      show(member(now));
      assert.deepEqual(Object.keys(parts).filter((part, i) => el.querySelector(parts[part]).lastElementChild !== before[i]), drawn);
    });
  }
  await t.test("a phone's header that goes inside a place, and back", () => {
    const { el, show } = phoneHeader(member());
    const start = el.firstElementChild;
    show(member({ parent: { name: "Issues", href: "/acme/issues" } }));
    assert.equal(el.querySelector(".phone-header-parent").textContent, "Issues");
    show(member({ parent: { name: "Issues", child: "ACME-2", href: "/acme/issues" } }));
    assert.equal(el.querySelector(".phone-header-parent").textContent, "Issues / ACME-2");
    show(member());
    assert.deepEqual([el.firstElementChild === start, el.querySelector(".phone-header-parent")], [true, null]);
  });
});

test("a phone's actions stand there while a page has some, and keep the one that has the focus", () => {
  const { el, show } = phoneActions(), action = (name) => h("button", { "data-key": name }, name);
  document.body.append(el);
  assert.equal(el.hidden, true);
  show([action("Give it to an agent"), action("Edit")]);
  el.lastElementChild.focus();
  show([action("Edit")]);
  assert.deepEqual([el.hidden, el.textContent, document.activeElement === el.lastElementChild], [false, "Edit", true]);
  show([]);
  assert.equal(el.hidden, true);
  el.remove();
});

test("the focus stays where it was as what holds changes", async (t) => {
  const elsewhere = placesOf(everyPlace).map((place) => ({ ...place, href: place.href.replace("/acme", "/globex") }));
  const inside = { parent: { name: "Issues", href: "/acme/issues" }, more: () => [] };
  // Each focuses the one of label, and then finds that of want, the same element where it isSame.
  const cases = [
    { name: "a place, beside one more", build: island, held: { places: placesOf(["Issues", "Artifacts"]) }, label: "Artifacts", now: {}, isSame: true },
    { name: "a place, beside one less", build: phoneBar, held: {}, label: "Issues", now: { places: placesOf(["Issues"]) }, isSame: true },
    { name: "a place, of another organization", build: island, held: {}, label: "Issues", now: { places: elsewhere } },
    { name: "the organization's name", build: island, held: {}, label: "Acme", now: { organization: { name: "Globex", rows() {} } }, want: "Globex" },
    { name: "the mark, beside the organization's name", build: island, held: {}, label: "Cobranch: home", now: { organization: { name: "Globex" } }, isSame: true },
    { name: "Sign in, which leads back to another page", build: phoneHeader, held: { viewer: { signInHref: "/sign-in" } }, label: "Sign in", now: { viewer: { signInHref: "/sign-in?next=/acme" } } },
    { name: "the avatar, once its viewer signed out", build: island, held: {}, label: "Your account, Noa Levi", now: { viewer: { signInHref: "/sign-in" } }, want: "Sign in" },
    { name: "a phone's Search, going inside a place", build: phoneHeader, held: {}, label: "Search", now: inside, isSame: true },
    { name: "and back", build: phoneHeader, held: inside, label: "Search", now: {}, isSame: true },
    { name: "a phone's More, as the page's parent is renamed", build: phoneHeader, held: inside, label: "More", now: { ...inside, parent: { name: "Epics", href: "/acme/epics" } }, isSame: true },
    { name: "a phone's way back", build: phoneHeader, held: inside, label: "Back to Issues", now: { parent: { name: "Epics", href: "/acme/epics" } }, want: "Back to Epics" },
  ];
  const labelOf = (part) => part.getAttribute("aria-label") ?? part.textContent;
  for (const { name, build, held, label, now, want = label, isSame = false } of cases) {
    await t.test(name, () => {
      const chat = islandChat("⌘J"), search = phoneSearch();
      const { el, show } = build(member({ search, chat, ...held }));
      body.append(el);
      const had = el.querySelectorAll("a, button").find((part) => labelOf(part) === label);
      // As in a browser, one that is taken out loses the focus, wherever it is put.
      let blurCount = 0;
      const { remove } = had;
      had.remove = () => { blurCount++; remove.call(had); };
      had.focus();
      show(member({ search, chat, ...now }));
      assert.deepEqual([labelOf(document.activeElement), document.activeElement === had, blurCount], [want, isSame, isSame ? 0 : 1]);
    });
  }
});

test("an open menu stays as what holds changes, and closes with what it opened from", async (t) => {
  const closed = [];
  const places = (names) => placesOf(names).map((place) => ({ ...place, onClose: () => closed.push(place.name) }));
  const held = () => member({ places: places(["Issues", "Agents"]), organization: { name: "Acme", rows: () => menuItem("Settings"), onClose: () => closed.push("Acme") }, viewer: { name: "Noa Levi", rows: () => menuItem("Sign out"), onClose: () => closed.push("Noa Levi") } });
  const cases = [
    { name: "with one place more", label: "Issues", now: { places: places(everyPlace) }, stays: true, focus: "All issues" },
    { name: "with another place gone", label: "Issues", now: { places: places(["Issues"]) }, stays: true, focus: "All issues" },
    { name: "its place gone", label: "Issues", now: { places: places(["Agents"]) }, focus: "" },
    { name: "the organization renamed", label: "Acme", now: { organization: { name: "Globex", rows() {} } }, focus: "Globex" },
    { name: "the viewer signed out", label: "Your account, Noa Levi", now: { viewer: { signInHref: "/sign-in" } }, focus: "Sign in" },
  ];
  for (const { name, label, now, stays = false, focus } of cases) {
    await t.test(name, () => {
      closed.length = 0;
      const { el, show } = island(held());
      body.append(el);
      const opener = el.querySelectorAll("a, button").find((part) => (part.getAttribute("aria-label") ?? part.textContent) === label);
      pressDown(opener);
      const menu = shown();
      show({ ...held(), ...now });
      assert.deepEqual([shown() === menu, opener.isConnected && opener.getAttribute("aria-expanded") === "true", closed], [stays, stays, stays ? [] : [label.split(", ").at(-1)]]);
      assert.equal(document.activeElement === body ? "" : document.activeElement.textContent, focus);
      if (!stays) return;
      document.activeElement.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true });
      assert.equal(document.activeElement === opener, true);
    });
  }
  await t.test("its place gone while its rows are read", () => {
    let redraw;
    const { el, show } = island(member({ places: [{ name: "Issues", href: "/acme/issues", glyph: "circle-dot", rows: (again) => { redraw = again; return latestRows("issues", [], { state: "loading" }); } }] }));
    body.append(el);
    pressDown(placeOf(el, "Issues"));
    show(member({ places: [] }));
    redraw();
    assert.equal(shown(), null);
  });
  await t.test("one that a hover opened takes no focus as it closes", () => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { el, show } = island(held());
    body.append(el);
    placeOf(el, "Issues").dispatchEvent({ type: "pointerenter", pointerType: "mouse" });
    t.mock.timers.tick(100);
    assert.ok(shown());
    show({ ...held(), places: places(["Issues"]).map((place) => ({ ...place, href: "/globex/issues" })) });
    assert.deepEqual([shown(), document.activeElement === body], [null, true]);
  });
});

test("a menu asks what holds as it opens, for its rows and as it closes", () => {
  const closed = [];
  const now = (says) => ({ places: placesOf(["Issues"], says).map((place) => ({ ...place, onClose: () => closed.push(says) })) });
  const { el, show } = island(member(now(", first")));
  body.append(el);
  const issues = placeOf(el, "Issues");
  pressDown(issues);
  assert.deepEqual(rowsOf(shown()), ["All issues, first"]);
  show(member(now(", second")));
  assert.deepEqual([issues.getAttribute("aria-expanded"), rowsOf(shown())], ["true", ["All issues, first"]], "open as it was");
  closeMenu();
  assert.deepEqual(closed, [", second"]);
  pressDown(issues);
  assert.deepEqual(rowsOf(shown()), ["All issues, second"]);
});

test("where each menu of the island stands", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  document.documentElement.clientWidth = 1200;
  t.after(() => { document.documentElement.clientWidth = 0; });
  // Each stands by its button, from 500 to 600 and down to 66 from the window's top.
  const cases = [
    { name: "a place's, centred on it", button: (el) => placeOf(el, "Issues"), label: "Issues", classes: "menu island-menu app-popover", left: "550px" },
    { name: "the organization's, from its start", button: (el) => el.querySelector(".island-organization"), label: "Acme", classes: "menu app-popover", left: "500px" },
    { name: "the account's, to its end", button: (el) => el.querySelector(".island-account"), label: "Your account", classes: "menu app-popover", left: "600px" },
  ];
  for (const { name, button, label, classes, left } of cases) {
    await t.test(name, () => {
      const { el } = island(member());
      body.append(el);
      const by = Object.assign(button(el), { left: 500, top: 16, offsetWidth: 100, offsetHeight: 50 });
      by.dispatchEvent({ type: "pointerenter", pointerType: "mouse" });
      t.mock.timers.tick(100);
      const { style } = shown();
      assert.deepEqual([shown().getAttribute("aria-label"), shown().className, style.left, style.top, style.maxHeight], [label, classes, left, "78px", "480px"]);
    });
  }
});

test("the rows of the island's menus", async (t) => {
  const cases = [
    { name: "an issue, by its key and its title", row: latestIssue("KF-61", "Rotate API keys", { href: "/acme/issues/KF-61" }), words: "KF-61 Rotate API keys" },
    { name: "a repository, by its name, who may read it and how it stands", row: latestRepository("api", { glyph: "folder-git-2", visibility: ["globe", "Public"], tail: "quiet" }), words: "apiquiet" },
    { name: "an agent at work, by what on", row: latestAgent("Builder", { works: "fixing #412" }), words: "Builderfixing #412" },
    { name: "an agent with nothing to do", row: latestAgent("Builder"), words: "Builderfree" },
    { name: "the organization the viewer is in", row: organizationChoice("Acme", { current: true }), words: "AAcme", checked: "true" },
    { name: "another of the viewer's organizations", row: organizationChoice("Globex", { href: "/globex" }), words: "GGlobex", checked: "false" },
  ];
  for (const { name, row, words, checked = null } of cases) await t.test(name, () => assert.deepEqual([row.textContent, row.getAttribute("aria-checked")], [words, checked]));
  await t.test("a repository's row says who may read it", () => assert.equal(latestRepository("api", { visibility: ["lock", "Private"] }).querySelector(".icon").outerHTML, icon("lock", "Private").outerHTML));
  await t.test("its latest, or what stands in their place", () => {
    let readCount = 0;
    const issue = latestIssue("KF-1", "Rotate API keys"), latest = (rows, state) => h("div", {}, latestRows("issues", rows, { heading: "Lately", state, nothing: "No issue yet.", readAgain: () => readCount++ }));
    assert.deepEqual(["loading", "failed", "read"].map((state) => latest([issue], state).textContent), Array(3).fill("LatelyKF-1 Rotate API keys"));
    assert.deepEqual(["loading", "failed", "read"].map((state) => latest([], state).textContent), ["LatelyLoading", "LatelyThe issues didn’t loadTry again", "No issue yet."]);
    const again = latest([], "failed").querySelector("button");
    again.click();
    assert.deepEqual([again.hasAttribute("data-keeps-open"), readCount], [true, 1]);
  });
  await t.test("a menu of a place, and a setting in one", () => assert.equal(islandMenu("Issues", menuSetting("Theme", "Light")).outerHTML,
    '<div class="menu island-menu" role="menu" aria-label="Issues" tabindex="-1"><div class="island-menu-setting"><span>Theme</span>Light</div></div>'));
});

test("Donate opens the ways to donate, each in a tab of its own", () => {
  const donate = islandDonate([{ name: "Ko-fi", note: "Buy a coffee", url: "https://ko-fi.test/acme" }, { name: "PayPal", url: "https://paypal.test/acme" }]);
  body.append(donate);
  donate.click();
  assert.deepEqual(rowsOf(shown()), ["Ko-fiBuy a coffee", "PayPal"]);
  assert.deepEqual(shown().querySelectorAll("a").map((a) => [a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")]),
    [["https://ko-fi.test/acme", "_blank", "noopener"], ["https://paypal.test/acme", "_blank", "noopener"]]);
});

test("the crumbs lead to each page above this one, which is the last", async (t) => {
  const cases = [
    { name: "words", steps: [{ label: "Acme", href: "/acme" }, { label: "Settings", href: "/acme/settings" }, { label: "Members", href: "/acme/members" }],
      markup: '<li><a class="crumbs-step" href="/acme" data-nav="">Acme</a></li><li><a class="crumbs-step" href="/acme/settings" data-nav="">Settings</a></li><li aria-current="page"><span class="crumbs-step">Members</span></li>' },
    { name: "a step whose name is code, and one with no page of its own", steps: [{ label: "api", href: "/acme/api", code: true }, { label: "Branches" }, { label: "main", code: true }],
      markup: '<li><a class="crumbs-step crumbs-code" href="/acme/api" data-nav="">api</a></li><li><span class="crumbs-step">Branches</span></li><li aria-current="page"><span class="crumbs-step crumbs-code">main</span></li>' },
    { name: "with a button that copies the last", steps: [{ label: "KF-42", code: true, copyButton: "Copy" }], markup: '<li aria-current="page"><span class="crumbs-step crumbs-code">KF-42</span><span class="crumbs-copy">Copy</span></li>' },
    { name: "a step above the last whose name has parts, each before the button that copies it", steps: [{ label: "#4 fix/x", href: "/acme/api/4", code: true, parts: [{ label: "#4", copyButton: "Copy 1" }, { label: "fix/x", copyButton: "Copy 2" }] }, { label: "Review" }],
      markup: '<li><a class="crumbs-step crumbs-code" href="/acme/api/4" data-nav="">#4</a><span class="crumbs-copy">Copy 1</span><a class="crumbs-step crumbs-code" href="/acme/api/4" data-nav="">fix/x</a><span class="crumbs-copy">Copy 2</span></li><li aria-current="page"><span class="crumbs-step">Review</span></li>' },
    { name: "above a page whose title names it", steps: [{ label: "Acme", href: "/acme" }, { label: "api", href: "/acme/api", code: true }], options: { endsAtPage: false },
      markup: '<li><a class="crumbs-step" href="/acme" data-nav="">Acme</a></li><li><a class="crumbs-step crumbs-code" href="/acme/api" data-nav="">api</a></li>' },
  ];
  for (const { name, steps, options, markup } of cases) await t.test(name, () => assert.equal(crumbTrail(steps, options).outerHTML, `<nav class="crumbs" aria-label="Breadcrumb"><ol>${markup}</ol></nav>`));
});

test("a step of the crumbs opens what lies beside it, under its name", async (t) => {
  const beside = (name) => ({ name: "Files beside " + name, rows: () => ["a.go", "b.go"].map((words) => menuItem(words, { code: true, "aria-current": words === name ? "true" : null })) });
  const trail = crumbTrail([{ label: "web", href: "/web", beside: { ...beside("web"), name: "Repositories beside web" } }, { label: "a.go", beside: beside("a.go") }], { name: "Path" });
  const [first, last] = trail.querySelectorAll(".crumbs-step");
  assert.deepEqual([trail, last].map((el) => el.getAttribute("aria-label")), ["Path", "Files beside a.go"]);
  assert.deepEqual([first, last].map((step) => [step.tagName, step.getAttribute("href")]), [["A", "/web"], ["BUTTON", null]]);
  const cases = [
    { name: "the last by a press, at the row that is the page itself", open: () => last.click(), opened: "Files beside a.go", focused: "a.go" },
    { name: "one that leads on by an arrow", open: () => pressDown(first), opened: "Repositories beside web", focused: "a.go" },
  ];
  for (const { name, open, opened, focused } of cases) {
    await t.test(name, () => {
      body.replaceChildren(trail);
      open();
      assert.deepEqual([shown().getAttribute("aria-label"), document.activeElement.textContent], [opened, focused]);
    });
  }
});

test("the mark leads home, and says so", () => {
  const { el } = island(member({ homeHref: "/home" }));
  assert.equal(el.querySelector(".island-home").outerHTML, `<a class="island-home" href="/home" data-nav="" aria-label="Cobranch: home">${mark().outerHTML}</a>`);
});
