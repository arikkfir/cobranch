// Tests of what the viewer's own settings say (lib/sentences/account.js, and ownSettings of lib/sentences/settings.js): of a
// token, an SSH key, a connected app, who sees their artifacts and a session, and of how they all stand. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/dom.js";

process.env.TZ = "UTC";
const { appActed, appWords, browserName, endTone, endWords, granteeWords, isPhone, keyUsed, keyWords, sessionSeen, sessionWords, tokenDeeds, tokenRevoked, tokenWords } = await import("../public/assets/lib/sentences/account.js");
const { ownSettings } = await import("../public/assets/lib/sentences/settings.js");

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T12:00:00Z") });
const at = (days) => new Date(Date.now() + days * 864e5).toISOString();
const labels = [["org.view", "See the organization"], ["org.read", "Read the organization"], ["repo.read", "Read code"], ["repo.push", "Push and create branches"], ["repo.merge", "Merge"], ["reviews.submit", "Review and approve"], ["issues.read", "Read issues"], ["artifacts.read", "Read artifacts"]]
  .map(([id, label]) => ({ id, label }));

test("a token says what it does, naming three things at most", async (t) => {
  const cases = [
    { name: "one thing", permissions: ["repo.read"], want: "reads code" },
    { name: "a permission of two verbs", permissions: ["repo.read", "repo.push"], want: "reads code, pushes and creates branches" },
    { name: "no reading", permissions: ["reviews.submit"], want: "reviews and approves" },
    { name: "seeing the organization, which reading it includes", permissions: ["org.view", "org.read", "issues.read"], want: "reads the organization and issues" },
    { name: "seeing it alone", permissions: ["org.view"], want: "sees the organization" },
    { name: "more than three", permissions: ["repo.read", "repo.push", "repo.merge", "reviews.submit"], want: "reads code, pushes and creates branches, merges, and 1 more" },
    { name: "reading more than three", permissions: ["org.read", "repo.read", "issues.read", "artifacts.read"], want: "reads the organization, code and issues, and 1 more" },
    { name: "everything", permissions: labels.map(({ id }) => id), want: "everything that your roles let you do" },
    { name: "managing the installation, which no role gives", permissions: ["repo.read", "installation.manage"], want: "holds installation.manage, reads code" },
    { name: "that, beside more than three", permissions: ["repo.read", "repo.push", "repo.merge", "reviews.submit", "installation.manage", "orgs.create"], want: "holds installation.manage and orgs.create, reads code, pushes and creates branches, merges, and 1 more" },
    { name: "that, beside everything", permissions: ["orgs.create", ...labels.map(({ id }) => id)], want: "holds orgs.create, and everything that your roles let you do" },
  ];
  for (const { name, permissions, want } of cases) await t.test(name, () => assert.equal(tokenDeeds({ permissions }, labels), want));
});

test("a token's row and the question before it is revoked say when it was last used", () => {
  const token = { hint: "c41k", permissions: ["repo.read"] }, used = { ...token, lastUsedAt: at(-1) };
  assert.deepEqual([tokenWords(token, labels), tokenRevoked(token)], ["reads code · its last four are c41k · never used", "Whatever uses it stops working at once. It was never used. This can’t be undone."]);
  assert.deepEqual([tokenWords(used, labels), tokenRevoked(used)], ["reads code · its last four are c41k · used yesterday", "Whatever uses it stops working at once. It was last used yesterday. This can’t be undone."]);
});

test("a token says when it ends, louder as that comes", async (t) => {
  const cases = [
    { name: "in months", days: 88, want: ["ends Mar 28, 2027", null] },
    { name: "in just over a week", days: 7.1, want: ["ends Jan 6, 2027", null] },
    { name: "in a week", days: 7, want: ["ends in 7 days", "warning"] },
    { name: "in over a day", days: 1.5, want: ["ends in 2 days", "warning"] },
    { name: "within a day", days: 0.2, want: ["ends within a day", "danger"] },
    { name: "already", days: -29, want: ["ended on Dec 1", "danger"] },
  ];
  for (const { name, days, want } of cases) await t.test(name, () => assert.deepEqual([endWords({ expiresAt: at(days) }), endTone({ expiresAt: at(days) })], want));
});

test("an SSH key says its kind, its fingerprint's two ends, and when it last signed in", async (t) => {
  const fingerprint = "SHA256:9fQ2mVabcdefghijklmnopqrstuvwxyzc41k", rest = " · SHA256:9fQ2mV…c41k · since Sep 3";
  const cases = [
    { name: "Ed25519", publicKey: "ssh-ed25519 AAAA", want: "ED25519" + rest },
    { name: "RSA", publicKey: "ssh-rsa AAAA", want: "RSA" + rest },
    { name: "ECDSA", publicKey: "ecdsa-sha2-nistp256 AAAA", want: "ECDSA" + rest },
    { name: "on a security key", publicKey: "sk-ssh-ed25519@openssh.com AAAA", want: "ED25519 on a security key" + rest },
  ];
  for (const { name, publicKey, want } of cases) await t.test(name, () => assert.equal(keyWords({ publicKey, fingerprint, createdAt: "2026-09-03T12:00:00Z" }), want));
  assert.deepEqual([keyUsed({}), keyUsed({ lastUsedAt: at(-1) })], ["Never used", "Used yesterday"]);
});

test("a connected app says where it is from, what it does and where", async (t) => {
  const orgNames = new Map([["o1", "Acme"], ["o2", "Globex"]]), app = { id: "https://claude.ai/app" }, redirectURI = "https://claude.ai/cb";
  const cases = [
    { name: "everywhere", more: { access: "write" }, want: "claude.ai · reads and writes in every organization of yours · since Dec 1" },
    { name: "in two organizations", more: { access: "read", organizationIDs: ["o1", "o2"] }, want: "claude.ai · only reads, in Acme and Globex · since Dec 1" },
    { name: "in one that the viewer left", more: { access: "write", organizationIDs: ["o3"] }, want: "claude.ai · reads and writes in 1 organization · since Dec 1" },
    { name: "in one of theirs and one they left", more: { access: "write", organizationIDs: ["o1", "o3"] }, want: "claude.ai · reads and writes in 2 organizations · since Dec 1" },
    { name: "of the installation, on this computer", more: { access: "administer", redirectURI: "http://localhost:4100/cb" }, want: "claude.ai, on this computer · reads, writes and runs the installation, in every organization of yours · since Dec 1" },
  ];
  for (const { name, more, want } of cases) await t.test(name, () => assert.equal(appWords({ app, redirectURI, createdAt: "2026-12-01T12:00:00Z", ...more }, orgNames), want));
  assert.deepEqual([appActed({}), appActed({ lastUsedAt: at(-1) })], ["Hasn’t acted yet", "Acted yesterday"]);
});

test("who sees the viewer's artifacts is known by the organizations both are in", () => {
  const acme = { name: "Acme" }, globex = { name: "Globex" };
  assert.deepEqual([granteeWords("user", [acme, globex]), granteeWords("agent", [acme]), granteeWords("user", [])], ["In Acme and Globex", "An agent of Acme", "In no organization of yours any more"]);
});

test("a session is named by its browser and what that runs on", async (t) => {
  const cases = [
    { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", want: ["Chrome on macOS", false] },
    { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0", want: ["Edge on Windows", false] },
    { userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", want: ["Firefox on Linux", false] },
    { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1", want: ["Safari on iPhone", true] },
    { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", want: ["Chrome on Android", true] },
    { userAgent: "Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", want: ["Chrome on Android", false] },
    { userAgent: "curl/8.5.0", want: ["A browser", false] },
    { userAgent: "", want: ["A browser", false] },
  ];
  for (const { userAgent, want } of cases) await t.test(want[0] + ", of " + (userAgent || "nothing"), () => assert.deepEqual([browserName({ userAgent }), isPhone({ userAgent })], want));
  const session = { ip: "203.0.113.7", createdAt: "2026-12-12T12:00:00Z", expiresAt: "2027-01-11T12:00:00Z", lastSeenAt: at(-1) };
  assert.deepEqual([sessionWords(session), sessionSeen(session)], ["From 203.0.113.7 · signed in on Dec 12 · ends by itself on Jan 11, 2027", "Seen yesterday"]);
});

test("the sentence says on how many devices the viewer is signed in, and which token is about to end", async (t) => {
  const none = { sshKeys: [], tokens: [], connectedApps: [], grants: [], sessions: [{}] };
  const token = (name, days) => ({ name, expiresAt: at(days) });
  const cases = [
    { name: "nothing yet", read: none, want: ["You are signed in here alone.", "Nothing here needs you.", false],
      lines: { "": "Known as noa", preferences: "As your device looks", "ssh-keys": "None yet", tokens: "None yet", "connected-apps": "None yet", artifacts: "Only you", sessions: "1 device" } },
    { name: "one token about to end", read: { ...none, sessions: [{}, {}, {}], sshKeys: [{}, {}], tokens: [token("sync", 6), token("git", 88)], connectedApps: [{}], grants: [{}] }, want: ["You are signed in on 3 devices.", "Your token sync ends in 6 days.", true],
      lines: { "ssh-keys": "2 keys", tokens: "2, one ends in 6 days", "connected-apps": "1 app", artifacts: "1 sees all of them", sessions: "3 devices" } },
    { name: "two about to end, and one that ended", read: { ...none, tokens: [token("sync", 6), token("git", 2), token("old", -3)], grants: [{}, {}] }, want: ["You are signed in here alone.", "Two of your tokens end within a week.", true],
      lines: { tokens: "3, two end within a week, one ended", artifacts: "2 see all of them" } },
    { name: "one that ended alone, which asks for nothing", read: { ...none, tokens: [token("old", -3)] }, want: ["You are signed in here alone.", "Nothing here needs you.", false], lines: { tokens: "1, one ended" } },
  ];
  for (const { name, read, want, lines } of cases) {
    await t.test(name, () => {
      const said = ownSettings({ username: "noa" }, "system", read);
      assert.deepEqual([said.now, said.rest, said.waits], want);
      for (const [part, note] of Object.entries(lines)) assert.equal(said.lines[part].note, note, part);
      assert.equal(said.lines.tokens.waits, want[2]);
    });
  }
  await t.test("not read yet, and not to be read", () => {
    for (const [failed, rest] of [[false, "How they stand is still being read."], [true, "How they stand couldn’t be read."]]) {
      const said = ownSettings({ username: "noa" }, "dark", null, failed);
      assert.deepEqual([said.now, said.rest, Object.keys(said.lines)], ["Your settings.", rest, ["", "preferences"]]);
    }
  });
});
