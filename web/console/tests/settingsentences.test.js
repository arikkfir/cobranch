// Tests of what the rows of an organization's settings say: an API key's (lib/sentences/keys.js), a connected app's
// (lib/sentences/apps.js) and a secret's (lib/sentences/secrets.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/dom.js";
import { appDeeds, peopleOf } from "../public/assets/lib/sentences/apps.js";
import { keyStanding, keyWords } from "../public/assets/lib/sentences/keys.js";
import { readerHeading, readerWords } from "../public/assets/lib/sentences/secrets.js";

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const day = 24 * 60 * 60 * 1000;
const at = (days) => new Date(Date.now() + days * day).toISOString();
// secret is one of a key's, made so many days ago.
const secret = (hint, days, more) => ({ id: hint, hint, createdAt: at(-days), ...more });
const key = (days, ...secrets) => ({ createdAt: at(-days), secrets });

test("a key says how each of its secrets stands, and what asks for somebody's eye", async (t) => {
  const cases = [
    { name: "used, with time left", key: key(120, secret("4f2c", 120, { lastUsedAt: at(-1 / 12), expiresAt: at(245) })), words: "…4f2c used 2 h ago, ends Aug 31, 2027 · made Aug 31, 2026", standing: null },
    { name: "new, not used yet", key: key(7, secret("4f2c", 7, { expiresAt: at(358) })), words: "…4f2c never used, ends Dec 22, 2027 · made Dec 22, 2026", standing: null },
    { name: "older, never used, without an end", key: key(8, secret("e6f1", 8)), words: "…e6f1 never used, never ends · made Dec 21, 2026", standing: ["warning", "circle-alert", "Never used"] },
    { name: "ending in a week", key: key(360, secret("0b9a", 360, { lastUsedAt: at(-1), expiresAt: at(7) })), words: "…0b9a used yesterday, ends Jan 5, 2027 · made Jan 3, 2026", standing: ["warning", "clock", "Ends in 7 days"] },
    { name: "ending in over a week", key: key(360, secret("0b9a", 360, { lastUsedAt: at(-1), expiresAt: at(7.5) })), words: "…0b9a used yesterday, ends Jan 6, 2027 · made Jan 3, 2026", standing: null },
    { name: "ending today, and never used", key: key(360, secret("0b9a", 360, { expiresAt: at(0.5) })), words: "…0b9a never used, ends Dec 30, 2026 · made Jan 3, 2026", standing: ["warning", "clock", "Ends within a day"] },
    { name: "rotated, the old secret ending soon", key: key(300, secret("81d0", 300, { lastUsedAt: at(-1), expiresAt: at(3) }), secret("c7e5", 0, { expiresAt: at(365) })),
      words: "…81d0 used yesterday, ends Jan 1, 2027 · …c7e5 never used, ends Dec 29, 2027 · made Mar 4, 2026", standing: null },
    { name: "rotated, the old secret without an end and the new one ending soon", key: key(300, secret("81d0", 300, { lastUsedAt: at(-1) }), secret("c7e5", 25, { lastUsedAt: at(-1), expiresAt: at(5) })),
      words: "…81d0 used yesterday, never ends · …c7e5 used yesterday, ends Jan 3, 2027 · made Mar 4, 2026", standing: null },
    { name: "rotated, the new secret ending before the old one", key: key(300, secret("81d0", 300, { lastUsedAt: at(-1), expiresAt: at(5) }), secret("c7e5", 25, { lastUsedAt: at(-1), expiresAt: at(3) })),
      words: "…81d0 used yesterday, ends Jan 3, 2027 · …c7e5 used yesterday, ends Jan 1, 2027 · made Mar 4, 2026", standing: ["warning", "clock", "Ends in 5 days"] },
    { name: "rotated, the old secret revoked", key: key(300, secret("81d0", 300, { lastUsedAt: at(-3), revokedAt: at(-2) }), secret("c7e5", 9, { lastUsedAt: at(-1) })), words: "…c7e5 used yesterday, never ends · made Mar 4, 2026", standing: null },
    { name: "ended", key: key(380, secret("22c8", 380, { lastUsedAt: at(-20), expiresAt: at(-15) })), words: "…22c8 expired Dec 14, 2026 · made Dec 14, 2025", standing: ["neutral", "circle-x", "Expired"] },
    { name: "revoked", key: key(200, secret("9d34", 200, { revokedAt: at(-27) })), words: "…9d34 revoked Dec 2, 2026 · made Jun 12, 2026", standing: ["neutral", "ban", "Revoked"] },
    { name: "rotated, the old secret revoked and the new one ended", key: key(200, secret("9d34", 200, { revokedAt: at(-27) }), secret("c7e5", 28, { expiresAt: at(-1) })),
      words: "…c7e5 expired yesterday · made Jun 12, 2026", standing: ["neutral", "circle-x", "Expired"] },
    { name: "rotated, the new secret revoked and the old one ended since", key: key(200, secret("9d34", 200, { expiresAt: at(-1) }), secret("c7e5", 28, { revokedAt: at(-27), expiresAt: at(300) })),
      words: "…9d34 expired yesterday · made Jun 12, 2026", standing: ["neutral", "circle-x", "Expired"] },
    { name: "without a secret", key: key(200), words: "no secret · made Jun 12, 2026", standing: ["neutral", "circle-x", "Expired"] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual([keyWords(c.key), keyStanding(c.key)], [c.words, c.standing]));
});

test("a connected app says what it does, and as whom", async (t) => {
  const by = (access, displayName) => ({ access, person: displayName ? { id: displayName, displayName } : undefined });
  const cases = [
    { name: "one person", connections: [by("write", "Noa Levi")], want: "reads and writes as Noa Levi" },
    { name: "one who is gone", connections: [by("read")], want: "reads as someone since gone" },
    { name: "one who runs the installation", connections: [by("administer", "Noa Levi")], want: "reads, writes and runs the installation as Noa Levi" },
    { name: "several, who let it do the same", connections: [by("read", "Noa Levi"), by("read", "Dan Cohen")], want: "reads as each of them" },
    { name: "several, who don't", connections: [by("read", "Noa Levi"), by("write", "Dan Cohen"), by("write", "Avi Bar")], want: "reads and writes as two of them, reads as one" },
    { name: "one person, twice", connections: [by("read", "Noa Levi"), by("write", "Noa Levi")], want: "reads and writes as Noa Levi" },
    { name: "one person twice, beside another", connections: [by("write", "Noa Levi"), by("read", "Dan Cohen"), by("read", "Noa Levi")], want: "reads and writes as one of them, reads as one" },
    { name: "two who are gone", connections: [by("read"), by("read")], want: "reads as each of them" },
  ];
  for (const { name, connections, want } of cases) await t.test(name, () => assert.equal(appDeeds(peopleOf(connections)), want));
});

test("a secret says who reads it, those of a repository together", async (t) => {
  const reader = (kind, displayName, repository) => ({ kind, displayName, repository });
  const build = reader("job", "build", "website"), release = reader("job", "release", "website"), pip = reader("agent", "Pip");
  const cases = [
    { name: "nobody", readers: [], words: "" },
    { name: "a job", readers: [build], words: "Job build of website", there: "Job build" },
    { name: "jobs of two repositories, and an agent", readers: [pip, build, reader("job", "build", "api"), release], words: "Jobs build and release of website · Job build of api · Pip", there: "Jobs build and release · Job build of api · Pip" },
    { name: "more jobs than are named", readers: ["a", "b", "c", "d"].map((job) => reader("job", job, "website")), words: "4 jobs of website", there: "4 jobs" },
    { name: "a job of a repository its reader can't see", readers: [reader("job", "build")], words: "Job build" },
    { name: "deliveries", readers: [reader("target", "previews", "website"), reader("target", "production", "website")], words: "Deliveries of website to previews and production", there: "Deliveries to previews and production" },
    { name: "agents of repositories, beside the organization's", readers: [pip, reader("agent", "Pip", "website"), reader("agent", "Pip", "api")], words: "Pip · Pip of website · Pip of api", there: "Pip · Pip · Pip of api" },
    { name: "a mirror", readers: [reader("mirror", "git.example.com/acme/site.git", "website")], words: "Mirror of website to git.example.com/acme/site.git", there: "Mirror to git.example.com/acme/site.git" },
    { name: "each kind, in order", readers: [reader("api_key", "export"), reader("user", "Rosa"), pip, reader("target", "production", "website"), build], words: "Job build of website · Deliveries of website to production · Pip · Rosa · export" },
  ];
  for (const { name, readers, words, there } of cases) await t.test(name, () => assert.deepEqual([readerWords(readers), there && readerWords(readers, "website")], [words, there]));
});

test("a reader stands under what they are", () => {
  const headings = [["job", "website"], ["job"], ["target", "website"], ["mirror", "website"], ["agent"], ["agent", "website"], ["user"], ["api_key"]].map(([kind, repository]) => readerHeading({ kind, repository }));
  assert.deepEqual(headings, ["Jobs of website", "Jobs", "Deliveries of website", "Mirrors of website", "Agents", "Agents of website", "Members", "API keys"]);
});
