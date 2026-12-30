// Tests of a tab that previews as a visitor (lib/preview.js): where its pages say so, and what it says where the API
// refuses the preview (lib/organization.js showOrganization). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, app, problemCodes, statuses } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { h } = await import("../public/assets/lib/dom.js");
const { pageHeading } = await import("../public/assets/lib/layout.js");
const { showOrganization } = await import("../public/assets/lib/organization.js");
const { startPreview } = await import("../public/assets/lib/preview.js");
for (const page of ["", "repos"]) orgPages.set(page, await import("../public/assets/pages/org/" + (page || "index") + ".js"));
orgPages.set("titled", { heading: () => pageHeading({ title: "Issues" }), default: ({ main }) => main.append(h("p", {}, "What it holds")) });
orgPages.set("untitled", { default: ({ main }) => main.append(h("h1", {}, "Search"), h("p", {}, "What it holds")) });

// previews makes the tab preview scope from here on, as Preview as a visitor opens it.
function previews(scope) {
  location.href = "https://cobranch.test/" + scope + "?preview=" + scope;
  startPreview();
}

test("every page says that it is a preview first, under its breadcrumbs", async (t) => {
  previews("acme");
  answers["/orgs/acme"] = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.view"] };
  for (const page of ["titled", "untitled"]) {
    await t.test(page, async () => {
      await showOrganization("acme", page, "", []);
      const notice = app.querySelector(".notice"), parts = app.querySelector(".app-crumbs").parentElement.children;
      assert.equal(notice.querySelector(".notice-title").textContent, "Previewing Acme as a visitor");
      assert.ok(parts[parts.indexOf(notice) - 1].matches(".app-crumbs"));
    });
  }
});

test("a preview that the API refuses says why, and leads out of it", async (t) => {
  const cases = [
    { name: "to whoever may not make it public", scope: "acme", status: 403, code: "preview.forbidden", want: "Refused" },
    { name: "of a repository in an organization that is private", scope: "acme/web", status: 404, code: "org.not_found", want: "A repository can be previewed once its organization is public." },
  ];
  for (const { name, scope, status, code, want } of cases) {
    await t.test(name, async () => {
      previews(scope);
      statuses["/orgs/acme"] = status;
      problemCodes["/orgs/acme"] = code;
      await showOrganization("acme", "", "", []);
      assert.ok(app.textContent.includes("No preview" + want));
      assert.deepEqual(app.querySelectorAll("button").map((b) => b.textContent), ["Exit preview"]);
    });
  }
});
