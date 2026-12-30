// Tests of an artifact's own page (lib/artifact.js) and of the dialogs that change artifacts (lib/artifactdialogs.js): what the
// page says of one and its versions, what each viewer may do there, who it says sees it and what it belongs with; and what
// Add, Share, Edit, Rename and Delete send, once more after a failure too, and say where someone else changed it first.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, sent, settled } from "./support/shell.js";

globalThis.ResizeObserver = class { observe() {} };
console.error = () => {}; // where the router logs that no organization answers, as a dialog leads to another page

const { h } = await import("../public/assets/lib/dom.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { showArtifact, versionsOnLine } = await import("../public/assets/lib/artifact.js");
const { default: showArtifacts } = await import("../public/assets/pages/org/artifacts.js");

const noa = { id: "noa", username: "noa", displayName: "Noa Levi" }, dana = { id: "dana", username: "dana", displayName: "Dana Mor" }, builder = { id: "builder", name: "builder", displayName: "Builder" };
setConfig({ restURL: "" });
setMe(noa);
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const acme = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, visited = { ...acme, viewerPermissions: [] };
const web = { id: "web", slug: "web", visibility: "public", viewerPermissions: ["repo.read", "artifacts.create"] };
const read = "artifacts.read", write = "artifacts.write", manage = "artifacts.manage";
const design = { id: "a1", title: "The design", kind: "document", permissions: [read, write, manage], owner: noa, agent: builder, createdBy: builder, updatedBy: dana, createdAt: "2026-12-18T09:00:00Z", updatedAt: "2026-12-29T11:00:00Z",
  head: 1, version: 7, repository: { id: "web", slug: "web" }, branch: "feature/push", taskNumber: 4 };
const nobody = { repositoryAccess: "none", organizationAccess: "none", publicAccess: "none", grants: [{ principalID: "noa", displayName: "Noa Levi", username: "noa", role: "owner", kind: "user" }], memberCount: 1, agentCount: 0 };
const checkout = { number: 42, identifier: "ACME-42", title: "Pay in `EUR`", status: "delivered" }, refunds = { number: 7, identifier: "ACME-7", title: "Refunds", status: "todo" };
const versionOf = (number, attrs) => ({ number, note: "", mediaType: "text/markdown", body: "# Version " + number, html: "<h1>Version " + number + "</h1>", author: builder, createdAt: "2026-12-18T09:00:00Z", ...attrs });
const path = "/orgs/acme/artifacts/a1";

// matched are the versions that each change said it was made from, by its If-Match, or null; refusal, if any, is the
// status that the next change gets in place of its answer, at the path that ends as refusedAt does.
const matched = [];
let refusal = null, refusedAt = "";
const answer = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const isChange = options.method && options.method !== "GET", status = isChange && url.endsWith(refusedAt) && refusal;
  if (isChange) matched.push(options.headers?.["If-Match"] ?? null);
  const answered = await answer(url, options);
  if (!status) return answered;
  refusal = null;
  refusedAt = "";
  return { ...answered, status, ok: false, json: async () => ({ title: "Refused" }) };
};
beforeEach(() => {
  sent.length = matched.length = 0;
  for (const key of Object.keys(answers)) delete answers[key];
  location.href = "https://cobranch.test/acme/artifacts/a1";
  steps.length = 0;
  for (const step of ["pushState", "replaceState"]) history[step] = (state, title, address) => { if (address) { steps.push(step); location.href = new URL(address, location).href; } };
  closeMenu();
});
// steps are how each address took the place of the one before it: as another in the history, or instead of it.
const steps = [];
const settle = async () => { for (let i = 0; i < 6; i++) await settled(); };

// opened is the page of an artifact, design with attrs, to a viewer of org, at version shown of its versions, whose parts
// it answers by what they say.
async function opened(attrs = {}, { org = acme, versions = [versionOf(1)], access = nobody, shown = 0, repository = web } = {}) {
  const a = { ...design, head: versions.at(-1).number, ...attrs };
  Object.assign(answers, { [path]: a, [path + "/versions"]: { versions: versions.toReversed() }, [path + "/access"]: access });
  for (const v of [...versions, { ...versions.at(-1), number: 0 }]) answers[path + "/versions/" + v.number] = v.number ? v : versions.at(-1);
  if (a.repository && repository) answers["/orgs/acme/repos/web"] = repository;
  location.search = shown ? "?version=" + shown : "";
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await showArtifact(org, main, () => true, "a1");
  const texts = (selector) => main.querySelectorAll(selector).map((el) => el.textContent);
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent) === name);
  return { main, texts, button, menu: () => { button("What else can be done").click(); return menuWords(); },
    actions: () => main.querySelector(".page-header-actions")?.children.map((el) => el.getAttribute("aria-label") ?? el.textContent) ?? [],
    rows: () => main.querySelectorAll(".list-row").map((row) => [".list-row-title", ".list-row-meta", ".list-row-aside"].map((part) => row.querySelector(part)?.textContent ?? "").concat(row.querySelector("button")?.getAttribute("aria-label") ?? [])) };
}
const menuItems = () => document.body.querySelectorAll(".menu-item");
const menuWords = () => menuItems().map((item) => item.querySelector(".menu-item-words").textContent);
const pick = (words) => menuItems().find((item) => item.querySelector(".menu-item-words").textContent === words).click();

// dialog is the dialog that shows: its fields by name, its action's words, what refused it, and send, which presses that action.
function dialog() {
  const el = document.body.querySelector("dialog"), named = (name) => el.querySelectorAll("input, select, textarea").find((field) => field.getAttribute("name") === name);
  const change = (name, value, type = "input") => { named(name).value = value; named(name).dispatchEvent({ type }); };
  return { el, named, change, title: () => el.querySelector(".dialog-title").textContent, action: () => el.querySelector('[type="submit"]').textContent, labels: () => el.querySelectorAll(".form-field-label").map((label) => label.textContent),
    refused: () => { const notice = el.querySelector(".notice"); return notice && !notice.hidden ? notice.textContent : null; },
    send: async () => { el.querySelector("form").dispatchEvent({ type: "submit" }); await settle(); } };
}
const changes = () => sent.map(([method, at, body], i) => [method, at.replace(path, ""), body, matched[i]]);

test("the line of versions shows the last five, and an older one that is shown in place of the oldest of them but one", async (t) => {
  const versions = (count) => Array.from({ length: count }, (_, i) => ({ number: count - i }));
  const cases = [
    { name: "one", count: 1, shown: 1, want: [1] },
    { name: "as many as it has room for", count: 5, shown: 1, want: [1, 2, 3, 4, 5] },
    { name: "more", count: 9, shown: 9, want: [5, 6, 7, 8, 9] },
    { name: "the oldest that it has room for", count: 9, shown: 5, want: [5, 6, 7, 8, 9] },
    { name: "one older than those", count: 9, shown: 2, want: [2, 6, 7, 8, 9] },
  ];
  for (const { name, count, shown, want } of cases) await t.test(name, () => assert.deepEqual(versionsOnLine(versions(count), shown).map((v) => v.number), want));
});

test("the header says what it is, its version, who wrote it and who changed it last", async (t) => {
  const cases = [
    { name: "one version", want: ["Document", "Version 1", "Builder wrote it on Dec 18, 2026", "Dana Mor changed it 1 hour ago"] },
    { name: "never changed", attrs: { updatedAt: design.createdAt }, want: ["Document", "Version 1", "Builder wrote it on Dec 18, 2026"] },
    { name: "several versions, by a person", attrs: { kind: "report", agent: undefined, createdBy: noa, updatedAt: design.createdAt }, versions: [versionOf(1), versionOf(2)], want: ["Report", "Version 2 of 2", "Noa Levi wrote it on Dec 18, 2026"] },
    { name: "for an issue", attrs: { issues: [checkout], updatedAt: design.createdAt }, want: ["Document", "Version 1", "Builder wrote it on Dec 18, 2026", "for ACME-42"] },
    { name: "for several issues", attrs: { issues: [checkout, refunds, { ...refunds, number: 8 }] }, want: ["Document", "Version 1", "Builder wrote it on Dec 18, 2026", "for ACME-42 and two others", "Dana Mor changed it 1 hour ago"] },
    { name: "for no issue that the viewer reads", attrs: { issues: [], updatedAt: design.createdAt }, want: ["Document", "Version 1", "Builder wrote it on Dec 18, 2026"] },
    { name: "whose writers are gone", attrs: { agent: undefined, createdBy: undefined, updatedBy: undefined }, want: ["Document", "Version 1", "Someone since gone wrote it on Dec 18, 2026", "Someone since gone changed it 1 hour ago"] },
  ];
  for (const { name, attrs, versions, want } of cases) {
    await t.test(name, async () => {
      const { texts } = await opened(attrs, { versions });
      assert.deepEqual(texts("h1"), ["The design"]);
      assert.deepEqual(texts(".page-header-mark, .page-header-fact").map((words) => words.replaceAll(/\s+/g, " ")), want);
    });
  }
});

test("versions are told by why they were written, or by their number, and an older one says so", async () => {
  const versions = [versionOf(1), versionOf(2, { note: "After the review", author: noa }), versionOf(3, { author: undefined })];
  const { main, texts, button } = await opened({}, { versions });
  assert.deepEqual([texts(".line-stop-word"), texts(".line-stop-disc"), texts(".line-stop-note")], [["Version 1", "After the review", "Version 3"], ["1", "2", "3"], ["Builder, 2 weeks ago", "Noa Levi, 2 weeks ago", "2 weeks ago"]]);
  assert.deepEqual(main.querySelectorAll(".line-stop").map((el) => [el.getAttribute("href"), el.getAttribute("aria-current")]), [["/acme/artifacts/a1?version=1", null], ["/acme/artifacts/a1?version=2", null], ["/acme/artifacts/a1", "true"]]);
  assert.equal(main.querySelector(".notice:not([hidden])"), null);
  button("Version 3 of 3").click();
  assert.deepEqual(menuWords(), ["Version 3", "After the review", "Version 1"]);
  const older = await opened({}, { versions, shown: 2 });
  const said = older.main.querySelector(".artifact-versions > .notice");
  assert.match(said.textContent, /^This is version 2, written by Noa Levi on Dec 18, 2026.*\. The artifact shows version 3\.\s*Show the newest$/);
  assert.equal(said.querySelector("a").getAttribute("href"), "/acme/artifacts/a1");
  assert.equal((await opened()).main.querySelector(".line-of-stops"), null, "one version has no line");
});

test("what a viewer may do follows their permissions and what the artifact holds", async (t) => {
  const all = [read, write, manage], png = { mediaType: "image/png", body: undefined }, zip = { mediaType: "application/octet-stream", body: undefined }, more = "What else can be done";
  const cases = [
    { name: "a document, to whoever manages it", permissions: all, want: ["Edit", "Share", more], menu: ["See its source", "Download", "Delete"] },
    { name: "a document, to whoever writes it", permissions: [read, write], want: ["Edit", more], menu: ["See its source", "Download"] },
    { name: "a document, to whoever reads it", permissions: [read], want: [more], menu: ["See its source", "Download"] },
    { name: "a page, to whoever manages it", permissions: all, version: { mediaType: "text/html" }, want: ["Edit", "Open alone", "Share", more], menu: ["Download", "Delete"] },
    { name: "a diagram, to whoever reads it", permissions: [read], version: { mediaType: "image/svg+xml" }, want: ["Open alone", "Download"] },
    { name: "a picture, to whoever manages it", permissions: all, kind: "file", version: png, want: ["Edit", "Open alone", "Share", more], menu: ["Download", "Delete"] },
    { name: "a file that no page shows, to whoever manages it", permissions: all, kind: "file", version: zip, want: ["Edit", "Download", "Share", more], menu: ["Delete"] },
    { name: "a file that no page shows, to whoever reads it", permissions: [read], kind: "file", version: zip, want: ["Download"] },
    { name: "a document, to a visitor", permissions: [read], org: visited, want: ["Download"] },
  ];
  for (const { name, permissions, kind = "document", version, org, want, menu } of cases) {
    await t.test(name, async () => {
      const page = await opened({ permissions, kind }, { org, versions: [versionOf(1, version)] });
      assert.deepEqual(page.actions(), want);
      if (menu) assert.deepEqual(page.menu(), menu);
    });
  }
});

test("a version is drawn as what it is, and nothing in it runs", async (t) => {
  const cases = [
    { name: "Markdown", version: {}, tag: "iframe", want: { sandbox: "allow-same-origin" } },
    { name: "an HTML page", version: { mediaType: "text/html" }, tag: "iframe", want: { sandbox: "", src: "/v1" + path + "/versions/1/raw" } },
    { name: "a diagram", version: { mediaType: "image/svg+xml" }, tag: "img", want: { src: "/v1" + path + "/versions/1/raw", alt: "The design" } },
  ];
  for (const { name, version, tag, want } of cases) {
    await t.test(name, async () => {
      const { main } = await opened({}, { versions: [versionOf(1, version)] }), el = main.querySelector(".artifact-main").querySelector(tag);
      for (const [attribute, value] of Object.entries(want)) assert.equal(el.getAttribute(attribute), value, attribute);
    });
  }
  await t.test("a file that no page shows", async () => {
    const { texts } = await opened({ kind: "file" }, { versions: [versionOf(1, { mediaType: "application/octet-stream" })] });
    assert.deepEqual(texts(".artifact-main .empty-state-title"), ["No preview"]);
  });
  await t.test("Markdown's source, and back", async () => {
    const page = await opened();
    page.menu();
    pick("See its source");
    assert.deepEqual(page.texts(".artifact-main .well"), ["# Version 1"]);
    assert.equal(page.menu()[0], "See it as a document");
    pick("See it as a document");
    assert.equal(page.main.querySelectorAll(".artifact-main iframe").length, 1);
  });
});

test("who sees it names each audience and each holder, and lets a manager stop sharing", async (t) => {
  const grants = [...nobody.grants, { principalID: "dana", displayName: "Dana Mor", username: "dana", role: "editor", kind: "user" }];
  const sharedWithDana = { ...nobody, grants, memberCount: 2 }, byBuilder = { principalID: "builder", displayName: "Builder", role: "editor", kind: "agent" };
  const cases = [
    { name: "its owner alone", want: [["Noa Levi", "Nobody else sees it", "Owner"]] },
    { name: "everyone, now", access: { ...nobody, publicAccess: "view", organizationAccess: "edit", repositoryAccess: "view", memberCount: 6, agentCount: 1 },
      want: [["Everyone, signed in or not", "While web is public", "Can view"], ["Everyone in Acme", "6 people and 1 agent", "Can edit"], ["Readers of web", "", "Can view"], ["Noa Levi", "", "Owner"]] },
    { name: "its repository's readers", access: { ...nobody, repositoryAccess: "view" }, want: [["Readers of web", "1 person reads it", "Can view"], ["Noa Levi", "", "Owner"]] },
    { name: "others, by neither an audience nor a role on it", access: { ...nobody, grants: [...grants, byBuilder], memberCount: 4, agentCount: 1 },
      want: [["Noa Levi", "", "Owner"], ["Dana Mor", "", "Editor", "Stop sharing with Dana Mor"], ["Builder", "", "Editor", "Stop sharing with Builder"], ["Also 2 people", "By another role, or an issue it is on", ""]] },
    { name: "everyone, once its repository is public", access: { ...nobody, publicAccess: "view" }, repository: { ...web, visibility: "private" }, want: [["Everyone, signed in or not", "Once web is public", "Can view"], ["Noa Levi", "", "Owner"]] },
    { name: "some it is shared with", access: sharedWithDana, want: [["Noa Levi", "", "Owner"], ["Dana Mor", "", "Editor", "Stop sharing with Dana Mor"]] },
    { name: "to whoever doesn't manage it", access: sharedWithDana, permissions: [read, write], want: [["Noa Levi", "", "Owner"], ["Dana Mor", "", "Editor"]] },
    { name: "to a visitor, who learns of nobody", org: visited, permissions: [read], want: [["Everyone, signed in or not", "", "Can view"]] },
  ];
  for (const { name, access, repository, permissions = design.permissions, org, want } of cases) {
    await t.test(name, async () => {
      const { rows, button } = await opened({ permissions }, { access, repository, org });
      assert.deepEqual(rows(), want);
      assert.equal(!!button("Change"), permissions.includes(manage));
    });
  }
  await t.test("stopping", async () => {
    const page = await opened({}, { access: sharedWithDana });
    answers[path + "/access/dana"] = {};
    answers[path + "/access"] = nobody;
    page.button("Stop sharing with Dana Mor").click();
    await settle();
    assert.deepEqual([changes(), page.rows()], [[["DELETE", "/access/dana", undefined, null]], [["Noa Levi", "Nobody else sees it", "Owner"]]]);
  });
  await t.test("stopping, refused", async () => {
    const page = await opened({}, { access: sharedWithDana });
    page.button("Stop sharing with Dana Mor").click();
    await settle();
    assert.deepEqual([page.main.querySelector(".notice").hidden, page.rows().length], [false, 2]);
  });
});

test("what it belongs with leads where the viewer may go", async (t) => {
  const cases = [
    { name: "a branch, a repository and a task", want: [["feature/push", null], ["web", "/acme/web"], ["Task #4 of Builder", "/acme/agents/builder/tasks/4"]] },
    { name: "issues, and a branch by its number", attrs: { issues: [checkout, refunds], branchNumber: 419, taskNumber: undefined },
      want: [["ACME-42 Pay in EUR", "/acme/issues/ACME-42"], ["ACME-7 Refunds", "/acme/issues/ACME-7"], ["#419 feature/push", "/acme/web/419"], ["web", "/acme/web"]] },
    { name: "a repository that the viewer doesn't read", repository: null, attrs: { branch: undefined, taskNumber: undefined }, want: [["web", null]] },
    { name: "to a visitor, without the task", org: visited, want: [["feature/push", null], ["web", "/acme/web"]] },
    { name: "nothing", attrs: { branch: undefined, taskNumber: undefined, repository: undefined }, want: [] },
  ];
  for (const { name, attrs, repository, org, want } of cases) {
    await t.test(name, async () => {
      const { main, texts } = await opened(attrs, { repository, org });
      assert.deepEqual(main.querySelectorAll(".side-line-words").map((el) => [el.textContent, el.querySelector("a")?.getAttribute("href") ?? null]), want);
      assert.equal(texts(".side-section-title").includes("It belongs with"), want.length > 0);
    });
  }
});

test("an artifact that isn't there, or isn't shared, leads back", async (t) => {
  for (const [name, org, want] of [["to a member", acme, ["Back to the artifacts", "/acme/artifacts"]], ["to a visitor", visited, ["Back to its repositories", "/acme"]]]) {
    await t.test(name, async () => {
      const main = h("main", {});
      await showArtifact(org, main, () => true, "a1");
      const back = main.querySelector("a");
      assert.deepEqual([back.textContent, back.getAttribute("href")], want);
    });
  }
});

test("Share offers the audiences it can have, and sends what changed", async (t) => {
  Object.assign(answers, { "/orgs/acme/members": { members: [{ userID: "dana", displayName: "Dana Mor" }] }, "/orgs/acme/agents": { agents: [{ id: "builder", name: "builder" }, { id: "old", name: "old", retiredAt: "2026-12-01T00:00:00Z" }] } });
  const people = { ...answers };
  const share = async (attrs, options) => {
    Object.assign(answers, people, { [path + "/access"]: {} });
    const page = await opened(attrs, options);
    page.button("Share").click();
    await settle();
    return { page, ...dialog() };
  };
  await t.test("in a repository", async () => {
    const { labels, named, title } = await share();
    assert.deepEqual([title(), labels()], ["Share The design", ["Readers of web", "Members of Acme", "Everyone", "Share with", "As"]]);
    assert.deepEqual(named("publicAccess").querySelectorAll("option").map((o) => o.textContent), ["Can\u2019t open it", "Can view"]);
    assert.deepEqual(named("principalID").querySelectorAll("option").map((o) => o.textContent), ["Nobody", "builder (agent)", "Dana Mor"]);
  });
  await t.test("in none", async () => {
    const { labels, el } = await share({ repository: undefined, branch: undefined });
    assert.deepEqual(labels(), ["Members of Acme", "Share with", "As"]);
    assert.match(el.textContent, /Its Owners then manage it too\./);
  });
  await t.test("what changed alone, from the version that the page shows", async () => {
    const { change, send, el } = await share();
    change("organizationAccess", "view", "change");
    change("principalID", "dana", "change");
    change("role", "editor", "change");
    await send();
    assert.deepEqual([changes(), el.open], [[["PATCH", "", { organizationAccess: "view" }, '"7"'], ["POST", "/access", { principalID: "dana", role: "editor" }, null]], false]);
  });
  await t.test("nothing", async () => {
    sent.length = matched.length = 0;
    const { send, el } = await share();
    await send();
    assert.deepEqual([changes(), el.open], [[], false]);
  });
  await t.test("again after a failure, without the audience that the last one saved", async () => {
    sent.length = matched.length = 0;
    const { page, change, send, refused, el } = await share();
    const header = page.main.querySelector(".page-header");
    change("organizationAccess", "view", "change");
    change("principalID", "dana", "change");
    answers[path] = { ...design, version: 8 };
    refusal = 500;
    refusedAt = "/access";
    await send();
    assert.ok(refused());
    assert.notEqual(page.main.querySelector(".page-header"), header, "the page under the dialog shows the audience");
    change("repositoryAccess", "edit", "change");
    await send();
    const shared = ["POST", "/access", { principalID: "dana", role: "viewer" }, null];
    assert.deepEqual([changes(), el.open], [[["PATCH", "", { organizationAccess: "view" }, '"7"'], shared, ["PATCH", "", { repositoryAccess: "edit" }, '"8"'], shared], false]);
  });
  await t.test("when someone changed it meanwhile", async () => {
    const { page, change, send, refused, el } = await share();
    change("organizationAccess", "view", "change");
    const header = page.main.querySelector(".page-header");
    refusal = 412;
    await send();
    assert.match(refused(), /Someone changed it meanwhile\. Close this and open Share again\./);
    assert.deepEqual([el.open, page.main.querySelector(".page-header") === header], [true, false], "the page under the dialog shows their change");
  });
});

test("Edit writes the next version, or changes the title alone", async (t) => {
  const edit = async (attrs, options) => {
    sent.length = matched.length = 0;
    const page = await opened(attrs, options);
    answers[path + "/versions"] = { versions: options?.versions?.toReversed() ?? [versionOf(1)] };
    page.button("Edit").click();
    return { page, ...dialog() };
  };
  await t.test("the body, with why", async () => {
    const { title, action, change, send, el } = await edit();
    assert.deepEqual([title(), action()], ["Edit The design", "Save"]);
    change("body", "# Better");
    assert.equal(action(), "Save version 2");
    change("note", "After the review");
    await send();
    const [[method, at, { id, ...body }, tag]] = changes();
    assert.deepEqual([method, at, body, tag, el.open], ["POST", "/versions", { mediaType: "text/markdown", body: "# Better", note: "After the review" }, '"7"', false]);
    assert.match(id, /^[0-9a-f-]{36}$/);
  });
  await t.test("the title", async () => {
    const { change, send } = await edit();
    change("title", "The plan");
    await send();
    assert.deepEqual(changes(), [["PATCH", "", { title: "The plan" }, '"7"']]);
  });
  await t.test("an older version, which saving brings back", async () => {
    const { action, send } = await edit({}, { versions: [versionOf(1), versionOf(2)], shown: 1 });
    assert.equal(action(), "Save version 3");
    await send();
    assert.deepEqual(changes().map(([method, at, { body }]) => [method, at, body]), [["POST", "/versions", "# Version 1"]]);
    assert.equal(location.href, "https://cobranch.test/acme/artifacts/a1", "the newest shows");
  });
  await t.test("again after a failure, without a second title or a second version", async () => {
    const { change, send, refused, named } = await edit();
    change("title", "The plan");
    change("body", "# Better");
    answers[path] = { ...design, title: "The plan", version: 8 };
    refusal = 500;
    refusedAt = "/versions";
    await send();
    assert.ok(refused());
    await send();
    const [first, second, third, ...rest] = changes();
    assert.deepEqual([first[0], second[3], third[2].id === second[2].id, rest, named("title").value], ["PATCH", '"8"', true, [], "The plan"]);
  });
  await t.test("when someone changed it meanwhile, which keeps what was written", async () => {
    const { change, send, refused, named } = await edit();
    change("body", "# Mine");
    refusal = 412;
    await send();
    assert.match(refused(), /Someone changed it meanwhile\. Close this to see their change, then edit it again\./);
    assert.equal(named("body").value, "# Mine");
  });
  await t.test("a file, whose title alone changes", async () => {
    const { title, labels, change, action, send } = await edit({ kind: "file" }, { versions: [versionOf(1, { mediaType: "image/png", body: undefined })] });
    assert.deepEqual([title(), labels(), action()], ["Rename The design", ["Title"], "Save"]);
    change("title", "checkout.png");
    await send();
    assert.deepEqual(changes(), [["PATCH", "", { title: "checkout.png" }, '"7"']]);
  });
});

test("Delete says what goes, and leads to the list it was in", async (t) => {
  const cases = [
    { name: "one version, in a repository", want: ["It goes for everyone it is shared with, and links to it stop working. This can\u2019t be undone.", "/acme/web/artifacts"] },
    { name: "several, in none", attrs: { repository: undefined }, versions: [versionOf(1), versionOf(2), versionOf(3)], want: ["Its three versions go for everyone it is shared with, and links to it stop working. This can\u2019t be undone.", "/acme/artifacts"] },
  ];
  for (const { name, attrs, versions, want } of cases) {
    await t.test(name, async () => {
      sent.length = matched.length = 0;
      const page = await opened(attrs, { versions });
      page.menu();
      pick("Delete");
      const { title, el, send } = dialog(), said = el.querySelector(".dialog-body").querySelector("p").textContent;
      assert.equal(title(), "Delete The design?");
      await send();
      assert.deepEqual([changes(), [said, location.pathname], steps], [[["DELETE", "", undefined, '"7"']], want, ["replaceState"]], "Back doesn\u2019t lead to what is gone");
    });
  }
});

test("Add makes one, in a format that follows what it is until one is picked", async (t) => {
  const add = async () => {
    Object.assign(answers, { "/orgs/acme/artifacts": { artifacts: [] }, "/orgs/acme/repos": { repositories: [web, { id: "docs", slug: "docs", visibility: "public", viewerPermissions: ["repo.read"] }] } });
    const main = h("main", { class: "page" });
    document.body.replaceChildren(main);
    await showArtifacts({ org: acme, main, can: () => false });
    main.querySelector(".hero").querySelector("button").click();
    return dialog();
  };
  await t.test("the format", async () => {
    const { change, named } = await add(), format = () => named("mediaType").value;
    const followed = ["diagram", "page", "report"].map((kind) => { change("kind", kind, "change"); return format(); });
    change("mediaType", "text/html", "change");
    change("kind", "document", "change");
    assert.deepEqual([followed, format()], [["image/svg+xml", "text/html", "text/markdown"], "text/html"]);
  });
  await t.test("where it goes, among the repositories that take one from the viewer", async () => {
    const { named, change, send } = await add();
    assert.deepEqual(named("repository").querySelectorAll("option").map((o) => o.textContent), ["None", "web"]);
    change("title", "The plan");
    change("body", "# Plan");
    change("repository", "web", "change");
    answers["/orgs/acme/repos/web/artifacts"] = { id: "a2" };
    refusal = 500;
    await send();
    await send();
    const [[, first, { id, ...body }], [, , { id: again }]] = sent;
    assert.deepEqual([first, body, again === id, location.pathname], ["/orgs/acme/repos/web/artifacts", { title: "The plan", kind: "document", mediaType: "text/markdown", body: "# Plan" }, true, "/acme/artifacts/a2"]);
  });
});
