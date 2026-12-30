// Tests of an issue's files in the Console (lib/issuefiles.js): Files on its page and in the side panel, and what each
// viewer may do from them, the question that comes with a file and what is sent once it is answered, and the files a text
// takes from a paste or a drop. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { body } = document;
// all are an element and every element under it.
const all = (el) => [el, ...el.children.flatMap(all)];
const byClass = (el, name) => el.querySelectorAll("." + name);
const buttonNamed = (el, word) => all(el).find((x) => x.tagName === "BUTTON" && (x.textContent === word || x.getAttribute("aria-label") === word));

globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/acme/issues/ACME-2", origin: "http://console.test", pathname: "/acme/issues/ACME-2", search: "", hash: "" };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.innerHeight = 900;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

let calls = []; // the REST API's calls that change something: their methods, paths, bodies and If-Match
let answers = {}; // what the API answers a call, by its method and path: a value, or a promise of one, or a problem with its status
globalThis.fetch = async (url, { method = "GET", body: sent, headers = {} } = {}) => {
  const { pathname, search } = new URL(url, "http://console.test");
  if (method !== "GET") calls.push([method, pathname + search, sent instanceof Blob ? await sent.text() : sent && JSON.parse(sent), headers["If-Match"]].filter((x) => x !== undefined));
  const answer = await (answers[method + " " + pathname + search] ?? answers[method + " " + pathname]);
  const status = answer?.status || (answer === undefined ? 404 : 200);
  return { status, ok: status < 400, statusText: "Not Found", headers: { get: () => null }, json: async () => answer };
};
const { icon } = await import("../public/assets/lib/icons.js");
const { config } = await import("../public/assets/lib/state.js");
config.restURL = "/api";
const { addFiles, fileMarkdown, filesInPanel, filesOnPage, takeFiles } = await import("../public/assets/lib/issuefiles.js");

const org = { id: "o1", slug: "acme", name: "Acme" };
const issue = { id: "i2", identifier: "ACME-2", number: 2, repository: { id: "r1", slug: "website" } };
const repositories = (visibility) => [{ id: "r1", slug: "website", visibility }];
const file = (changes = {}) => ({ id: "a1", title: "crash.log", kind: "file", head: 1, mediaType: "text/plain", size: 2048, openToReaders: false, readable: true, manageable: true,
  attachedBy: { id: "u1", displayName: "Alice" }, attachedAt: new Date(new Date().getFullYear(), 11, 27, 12).toISOString(), version: 3, ...changes });
const page = (permissions, visibility = "private") => {
  const refreshed = [];
  return { org, issue, choices: { repositories: repositories(visibility) }, can: (p) => permissions.includes(p), path: "/orgs/acme/issues/2", refreshed,
    refresh: (message) => refreshed.push(message || ""), fail: (err) => { throw err; } };
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
// drawn is Files on the page p, with files.
const drawn = (p, files) => {
  const section = filesOnPage(p, files);
  body.replaceChildren(section);
  return section;
};
const reader = ["issues.read"], writer = ["issues.read", "issues.write"];
const api = "/api/v1/orgs/acme/issues/2";
const readable = (visibility) => ({ ["GET " + api]: issue, "GET /api/v1/orgs/acme/repos": { repositories: repositories(visibility) } });
// pick checks the answer of the dialog's question, and submit sends its form.
const pick = (dialog, value) => { all(dialog).find((x) => x.tagName === "INPUT" && x.getAttribute("value") === value).checked = true; };
const submit = (dialog) => {
  dialog.querySelector("form").dispatchEvent({ type: "submit" });
  return settled();
};

test("the page's Files show each file, who may open it and what the viewer may do", async (t) => {
  const closed = "Closed to readers", open = "Open to everyone who reads the issue";
  const cases = [
    { name: "a writer's own closed log", permissions: writer, file: file(), says: "Alice, Dec 27 · 2.0 KiB", access: closed, glyph: "paperclip", menu: ["Download", "Open to readers", "Remove from the issue"] },
    { name: "a writer's own open picture", permissions: writer, file: file({ title: "a.png", mediaType: "image/png", openToReaders: true }), says: "Alice, Dec 27 · 2.0 KiB", access: open, picture: true,
      menu: ["Download", "Close to readers", "Remove from the issue"] },
    { name: "someone else's closed picture, for a writer", permissions: writer, file: file({ mediaType: "image/png", readable: false, manageable: false }), says: "Alice, Dec 27 · 2.0 KiB", access: closed, glyph: "paperclip", unlinked: true,
      menu: ["Remove from the issue"] },
    { name: "someone else's open file, for a reader", permissions: reader, file: file({ openToReaders: true, manageable: false }), says: "Alice, Dec 27 · 2.0 KiB", access: open, glyph: "paperclip", menu: ["Download"] },
    { name: "a closed file, for a reader", permissions: reader, file: file({ readable: false, manageable: false }), says: "Alice, Dec 27 · 2.0 KiB", access: closed, glyph: "paperclip", unlinked: true, menu: null },
    { name: "a file whose sender is gone", permissions: reader, file: file({ openToReaders: true, manageable: false, attachedBy: undefined }), says: "Added Dec 27 · 2.0 KiB", access: open, glyph: "paperclip", menu: ["Download"] },
    { name: "a report, which says its version", permissions: reader, file: file({ kind: "report", mediaType: "text/markdown", head: 3, openToReaders: true, manageable: false }), says: "An artifact, version 3", access: open, menu: ["Download"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const section = drawn(page(c.permissions), [c.file]), [row] = byClass(section, "issue-file"), [name] = byClass(row, "issue-file-name");
      assert.equal(byClass(section, "issue-section-meta")[0].textContent, "1 file");
      assert.deepEqual([name.textContent, name.getAttribute("href")], [c.file.title, c.unlinked ? null : "/acme/artifacts/a1"]);
      assert.equal(name.className.includes("issue-file-code"), c.file.kind === "file", "a file's name is code, and an artifact's is words");
      assert.deepEqual([byClass(row, "issue-file-about")[0].textContent, byClass(row, "issue-file-openers")[0].textContent], [c.says, c.access]);
      assert.equal(all(row).find((x) => x.tagName === "IMG")?.getAttribute("src"), c.picture ? "http://console.test/api/v1/orgs/acme/artifacts/a1/versions/1/raw" : undefined);
      if (c.glyph) assert.equal(row.children[0].innerHTML, icon(c.glyph).innerHTML);
      const more = buttonNamed(row, "More for " + c.file.title);
      assert.equal(!!more, !!c.menu);
      if (!more) return;
      more.click();
      assert.deepEqual(byClass(body.children.at(-1), "menu-item").map((x) => x.textContent), c.menu);
      more.click();
    });
  }
  await t.test("with no file, a writer adds one and a reader sees no section", () => {
    assert.equal(filesOnPage(page(reader), []), null);
    const section = drawn(page(writer), []);
    buttonNamed(section, "Add a file").click();
    assert.deepEqual(byClass(body.children.at(-1), "menu-item").map((x) => x.textContent), ["Upload files", "An artifact that exists"]);
    buttonNamed(section, "Add a file").click();
    assert.equal(byClass(section, "issue-section-note").length, 1);
  });
  await t.test("files held over it are said to be added, until they leave", () => {
    const held = { types: ["Files"], files: [] }, [cover, readers] = [writer, reader].map((permissions) => byClass(drawn(page(permissions), [file()]), "issue-section-cover")[0]);
    assert.equal(readers, undefined);
    const section = drawn(page(writer), [file()]), [shown] = byClass(section, "issue-section-cover");
    assert.deepEqual([cover.hidden, cover.textContent], [true, "Drop to add them to ACME-2"]);
    section.dispatchEvent({ type: "dragenter", dataTransfer: { types: ["text/plain"], files: [] } });
    assert.equal(shown.hidden, true, "words held over it are none of its business");
    section.dispatchEvent({ type: "dragenter", dataTransfer: held });
    assert.equal(shown.hidden, false);
    shown.dispatchEvent({ type: "dragleave", dataTransfer: held });
    assert.equal(shown.hidden, true);
  });
});

test("the side panel's section says of a file its size and who may open it", async (t) => {
  const closed = "Its owner, and those it is shared with, open it", open = "Everyone who reads this issue opens it";
  const cases = [
    { name: "a writer's own closed log", permissions: writer, file: file(), says: "2.0 KiB", access: closed, menu: ["Download", "Open to readers", "Remove from the issue"] },
    { name: "a writer's own open file", permissions: writer, file: file({ openToReaders: true }), says: "2.0 KiB", access: open, menu: ["Download", "Close to readers", "Remove from the issue"] },
    { name: "a report, which has no size to say", permissions: reader, file: file({ kind: "report", openToReaders: true, manageable: false }), says: "", access: open, menu: ["Download"] },
    { name: "a closed file, for a reader", permissions: reader, file: file({ readable: false, manageable: false }), says: "2.0 KiB", access: closed, unlinked: true, menu: null },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const section = filesInPanel(page(c.permissions), [c.file]), [line] = byClass(section, "side-line"), [name] = byClass(line, "side-line-name", "side-line-words"), [aside] = byClass(line, "side-line-aside");
      body.replaceChildren(section);
      assert.equal(byClass(section, "side-section-meta")[0].textContent, "1 file");
      assert.equal(byClass(line, "side-line-words")[0].textContent, c.file.title);
      assert.equal(name?.getAttribute("href"), c.unlinked ? undefined : "/acme/artifacts/a1");
      assert.equal(aside.textContent, c.says);
      assert.equal(all(aside).map((x) => x.getAttribute("aria-label")).find(Boolean), c.access);
      const more = buttonNamed(line, "More for " + c.file.title);
      assert.equal(!!more, !!c.menu);
      if (!more) return;
      more.click();
      assert.deepEqual(byClass(body.children.at(-1), "menu-item").map((x) => x.textContent), c.menu);
      more.click();
    });
  }
  assert.equal(filesInPanel(page(reader), []), null, "a reader sees none while there is no file");
  assert.ok(buttonNamed(filesInPanel(page(writer), []), "Add files"));
});

test("a file's row changes it from the version it shows", async (t) => {
  const place = api + "/artifacts/a1";
  const cases = [
    { name: "closes it", item: "Close to readers", call: ["PATCH", place, { openToReaders: false }, '"3"'] },
    { name: "takes it off", item: "Remove from the issue", call: ["DELETE", place, '"3"'] },
    { name: "one someone changed meanwhile", item: "Remove from the issue", status: 412, call: ["DELETE", place, '"3"'], notice: "Someone changed crash.log meanwhile: here it is as they left it." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      calls = [];
      answers = { ["PATCH " + place]: {}, ["DELETE " + place]: { status: c.status || 204 } };
      const p = page(writer);
      buttonNamed(drawn(p, [file({ openToReaders: true })]), "More for crash.log").click();
      buttonNamed(body.children.at(-1), c.item).click();
      await settled();
      assert.deepEqual(calls, [c.call]);
      assert.deepEqual(p.refreshed, [c.notice || ""]);
    });
  }
  for (const [visibility, says] of [["private", "Whoever may read the issues of website opens it from then on."], ["public", "website is publicAnyone will open it, signed in or not."]]) {
    await t.test("opens it once the viewer agreed, on an issue of a " + visibility + " repository", async () => {
      calls = [];
      answers = { ["PATCH " + place]: {} };
      const p = page(writer, visibility);
      buttonNamed(drawn(p, [file()]), "More for crash.log").click();
      buttonNamed(body.children.at(-1), "Open to readers").click();
      const dialog = body.children.at(-1);
      assert.ok(dialog.textContent.includes(says), dialog.textContent);
      assert.deepEqual(calls, []);
      await submit(dialog);
      assert.deepEqual(calls, [["PATCH", place, { openToReaders: true }, '"3"']]);
      assert.equal(p.refreshed.length, 1);
    });
  }
});

const png = new File(["png"], "a.png"), log = new File(["log"], "b.log");
const added = (name, id) => file({ id, title: name });

test("files are added once the viewer says who may open them", async (t) => {
  const cases = [
    { name: "one, private", visibility: "private", files: [png], says: ["Add 1 file to ACME-2", "Who may open it?", "Whoever may read the issues of website. They lose it when it leaves ACME-2.",
      "Everyone else who reads ACME-2 sees its name, and can’t open it."] },
    { name: "two, public", visibility: "public", files: [png, log], says: ["Add 2 files to ACME-2", "a.png3 B", "b.log3 B", "Who may open them?", "website is public, so this is anyone on the internet, signed in or not.",
      "Other members who read ACME-2 see the files’ names, and can’t open them. Visitors see nothing."] },
  ];
  for (const c of cases) {
    for (const open of [true, false]) {
      await t.test(c.name + ", " + (open ? "open" : "closed"), async () => {
        calls = [];
        answers = { ...readable(c.visibility), ["POST " + api + "/files"]: added("x", "a9") };
        const adding = addFiles(org, 2, c.files);
        await settled();
        const dialog = body.children.at(-1);
        for (const words of c.says) assert.ok(dialog.textContent.includes(words), dialog.textContent);
        const radios = all(dialog).filter((x) => x.tagName === "INPUT");
        assert.deepEqual(radios.map((r) => [!!r.checked, r.getAttribute("required")]), [[false, "true"], [false, "true"]], "neither answer is picked, and one must be");
        assert.deepEqual(calls, []);
        pick(dialog, String(open));
        await submit(dialog);
        assert.equal((await adding).length, c.files.length);
        assert.deepEqual(calls, c.files.map((f) => ["POST", api + "/files?name=" + f.name + "&openToReaders=" + open, f.name.slice(2)]));
        assert.equal(body.children.includes(dialog), false);
      });
    }
  }
  await t.test("one is refused, and the next try sends what is left", async () => {
    calls = [];
    const refused = { ...readable("private"), ["POST " + api + "/files?name=a.png&openToReaders=true"]: added("a.png", "a1"), ["POST " + api + "/files?name=b.log&openToReaders=true"]: { status: 413, detail: "it is too large" } };
    answers = refused;
    const adding = addFiles(org, 2, [png, log]);
    await settled();
    const dialog = body.children.at(-1);
    pick(dialog, "true");
    await submit(dialog);
    assert.ok(dialog.textContent.includes("b.log wasn’t addedIt is too large. a.png is on ACME-2."), dialog.textContent);
    assert.equal(body.children.includes(dialog), true);
    answers = { ...refused, ["POST " + api + "/files?name=b.log&openToReaders=true"]: added("b.log", "a2") };
    await submit(dialog);
    assert.deepEqual((await adding).map((a) => a.title), ["a.png", "b.log"]);
    assert.equal(calls.length, 3);
  });
  await t.test("one left out isn't sent, and none is left out while one is on its way", async () => {
    calls = [];
    let answerFirst;
    const sentTo = (name) => "POST " + api + "/files?name=" + name + "&openToReaders=true";
    answers = { ...readable("private"), [sentTo("a.png")]: new Promise((resolve) => { answerFirst = resolve; }), [sentTo("c.log")]: added("c.log", "a3") };
    const adding = addFiles(org, 2, [png, log, new File(["3 B"], "c.log")]);
    await settled();
    const dialog = body.children.at(-1), leaves = () => all(dialog).filter((x) => x.getAttribute("aria-label")?.startsWith("Leave out")).map((x) => x.getAttribute("aria-label"));
    buttonNamed(dialog, "Leave out b.log").click();
    assert.deepEqual(leaves(), ["Leave out a.png", "Leave out c.log"]);
    pick(dialog, "true");
    await submit(dialog);
    assert.deepEqual(leaves(), []);
    answerFirst({ status: 413, detail: "it is too large" });
    await settled();
    assert.ok(dialog.textContent.includes("a.png wasn\u2019t added"), dialog.textContent);
    buttonNamed(dialog, "Leave out a.png").click();
    await submit(dialog);
    assert.deepEqual((await adding).map((a) => a.title), ["c.log"]);
    assert.deepEqual(calls.map(([, path]) => path.match(/name=([^&]*)/)[1]), ["a.png", "c.log"]);
  });
  await t.test("cancel adds nothing", async () => {
    calls = [];
    answers = readable("private");
    const adding = addFiles(org, 2, [png]);
    await settled();
    buttonNamed(body.children.at(-1), "Cancel").click();
    assert.deepEqual(await adding, []);
    assert.deepEqual(calls, []);
  });
});

test("an artifact that exists is found by a search, and only who manages it opens it", async (t) => {
  const noa = { id: "u2", displayName: "Noa", username: "noa" };
  const artifact = (id, title, changes = {}) => ({ id, title, owner: noa, audience: "private", publicAccess: "none", updatedAt: new Date().toISOString(), permissions: ["artifacts.read"], ...changes });
  const artifacts = [artifact("a1", "On it already"), artifact("a2", "Push design"), { id: "a3", title: "Only listed", owner: noa, permissions: ["artifacts.list"] }, artifact("a4", "Notes"),
    artifact("a5", "Costs", { summary: "What a push costs" }), ...["b1", "b2", "b3", "b4"].map((id) => artifact(id, "Report " + id))];
  const start = async (files, { visibility = "private", listed = artifacts, read = { permissions: ["artifacts.read", "artifacts.manage"] } } = {}) => {
    calls = [];
    answers = { ...readable(visibility), "GET /api/v1/orgs/acme/artifacts": { artifacts: listed }, "GET /api/v1/orgs/acme/artifacts/a2": read, ["POST " + api + "/artifacts"]: {} };
    const p = page(writer, visibility);
    buttonNamed(drawn(p, files), "Add a file").click();
    buttonNamed(body.children.at(-1), "An artifact that exists").click();
    await settled();
    return { p, dialog: body.children.at(-1) };
  };
  const radios = (dialog, name) => all(dialog).filter((x) => x.tagName === "INPUT" && x.getAttribute("name") === name);
  const shown = (dialog) => radios(dialog, "artifactID").map((r) => r.getAttribute("value"));
  const type = (dialog, text) => {
    const input = all(dialog).find((x) => x.getAttribute("type") === "search");
    input.value = text;
    input.dispatchEvent({ type: "input" });
  };
  const choose = async (dialog, id) => {
    const radio = radios(dialog, "artifactID").find((r) => r.getAttribute("value") === id);
    radio.checked = true;
    radio.dispatchEvent({ type: "change" });
    await settled();
  };
  await t.test("the newest that match", async () => {
    const { dialog } = await start([file()]);
    assert.deepEqual(shown(dialog), ["a2", "a4", "a5", "b1", "b2"]);
    assert.ok(dialog.textContent.includes("Noa, changed just now"));
    assert.ok(dialog.textContent.includes("5 of 7 artifacts. Type to find another."), dialog.textContent);
    for (const [text, ids, says] of [["PUSH", ["a2", "a5"], "2 of 7 artifacts"], ["report b4", ["b4"], "1 of 7 artifacts"], ["nothing", [], "No artifact matches."]]) {
      type(dialog, text);
      assert.deepEqual(shown(dialog), ids);
      assert.ok(dialog.textContent.includes(says), dialog.textContent);
    }
  });
  await t.test("one the search hides is no longer chosen", async () => {
    const { dialog } = await start([file()]);
    await choose(dialog, "a2");
    type(dialog, "push");
    assert.equal(radios(dialog, "artifactID")[0].checked, true);
    assert.equal(radios(dialog, "openToReaders").length, 2);
    type(dialog, "notes");
    assert.equal(radios(dialog, "openToReaders").length, 0);
  });
  for (const [name, permissions, open] of [["who manages it", ["artifacts.read", "artifacts.manage"], true], ["who only reads it", ["artifacts.read"], false]]) {
    await t.test(name, async () => {
      const { p, dialog } = await start([file()], { read: { permissions } });
      assert.equal(radios(dialog, "openToReaders").length, 0, "the question waits for an artifact");
      await choose(dialog, "a2");
      assert.equal(!radios(dialog, "openToReaders")[0].disabled, open);
      assert.equal(dialog.textContent.includes("Noa (@noa), who owns it, can open it to more people."), !open);
      pick(dialog, String(open));
      await submit(dialog);
      assert.deepEqual(calls, [["POST", api + "/artifacts", { artifactID: "a2", openToReaders: open }]]);
      assert.equal(p.refreshed.length, 1);
    });
  }
  const website = { id: "r1", slug: "website" };
  for (const [name, visibility, changes, says] of [
    ["private, on a private issue", "private", {}, "Everyone else who reads ACME-2 sees its name, and can’t open it."],
    ["private, on a public issue", "public", {}, "Other members who read ACME-2 see its name, and can’t open it. Visitors see nothing."],
    ["shared with the organization", "public", { audience: "organization" }, "Everyone in Acme can open it already. Visitors see nothing."],
    ["its repository's", "private", { audience: "repository", repository: website }, "Whoever reads website can open it already. Others see its name."],
    ["public", "public", { audience: "organization", repository: website, publicAccess: "view" }, "Anyone can open it already."]]) {
    await t.test("who may open one today: " + name, async () => {
      const { dialog } = await start([], { visibility, listed: [artifact("a2", "Push design", changes)] });
      await choose(dialog, "a2");
      assert.ok(dialog.textContent.includes(says), dialog.textContent);
    });
  }
  for (const [name, text] of [["none to choose", "nothing"], ["one the search hid", "notes"]]) {
    await t.test(name + " asks for an artifact", async () => {
      const { dialog } = await start([file()]);
      await choose(dialog, "a2");
      type(dialog, text);
      await submit(dialog);
      assert.ok(dialog.textContent.includes("Choose an artifact to add."), dialog.textContent);
      assert.deepEqual(calls, []);
    });
  }
  await t.test("one that can't be read says why, and isn't added", async () => {
    const { dialog } = await start([file()], { read: { status: 500, detail: "the database is down" } });
    await choose(dialog, "a2");
    assert.ok(dialog.textContent.includes("the database is down"), dialog.textContent);
    await submit(dialog);
    assert.ok(dialog.textContent.includes("Push design can’t be added before Cobranch has read it."), dialog.textContent);
    assert.deepEqual(calls, []);
    assert.equal(body.children.includes(dialog), true);
  });
  await t.test("with none left to add", async () => {
    const { dialog } = await start([file()], { listed: artifacts.slice(0, 1) });
    assert.ok(dialog.textContent.includes("There is no other artifact you can open."));
  });
});

test("a file in Markdown is a picture or a link", async (t) => {
  const cases = [
    { name: "a picture", file: file({ title: "a.png", mediaType: "image/png" }), want: "![a.png](http://console.test/api/v1/orgs/acme/artifacts/a1/versions/1/raw)" },
    { name: "a log", file: file(), want: "[crash.log](http://console.test/acme/artifacts/a1)" },
    { name: "a name with brackets", file: file({ title: "[a]\\.log" }), want: "[\\[a\\]\\\\.log](http://console.test/acme/artifacts/a1)" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(fileMarkdown(org, c.file), c.want));
});

test("a text takes the files pasted or dropped into it", async (t) => {
  const cases = [
    { name: "a pasted picture", type: "paste", data: { files: [png], types: ["Files"] }, takes: true },
    { name: "cells of a sheet, which bring a picture of themselves", type: "paste", data: { files: [png], types: ["text/plain", "Files"] } },
    { name: "pasted text", type: "paste", data: { files: [], types: ["text/plain"] } },
    { name: "a dropped file", type: "drop", data: { files: [png], types: ["Files"] }, takes: true },
    { name: "dropped text", type: "drop", data: { files: [], types: ["text/plain"] } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answers = { ...readable("private"), ["POST " + api + "/files"]: file({ title: "a.png", mediaType: "image/png" }) };
      const text = document.createElement("textarea");
      const written = [];
      Object.assign(text, { selectionStart: 3, selectionEnd: 5, setRangeText: (...args) => written.push(args) });
      takeFiles(text, org, 2, (err) => { throw err; });
      let kept = false;
      text.dispatchEvent({ type: c.type, clipboardData: c.data, dataTransfer: c.data, preventDefault: () => { kept = true; } });
      assert.equal(kept, !!c.takes);
      if (!c.takes) return;
      await settled();
      const dialog = body.children.at(-1);
      pick(dialog, "true");
      Object.assign(text, { selectionStart: 0, selectionEnd: 0 }); // As the page draws itself again.
      await submit(dialog);
      await settled();
      assert.deepEqual(written, [["![a.png](http://console.test/api/v1/orgs/acme/artifacts/a1/versions/1/raw)", 3, 5, "end"]]);
    });
  }
});
