// Tests of how far a delivery is, as the stops that every delivery goes through (lib/deliverystops.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { deliveryStopNames, deliveryStops } = await import("../public/assets/lib/deliverystops.js");

const delivery = { kind: "deliver", state: "succeeded", dryRun: false };
// rootsAt are roots by their kind and state: rootsAt("image running", "helm waiting").
const rootsAt = (...roots) => roots.map((root) => root.split(" ")).map(([kind, state = "succeeded"]) => ({ name: kind, kind, state }));

test("deliveryStops", async (t) => {
  const every = rootsAt("image", "terraform", "kubernetes", "helm", "bucket");
  // want are the states of the stops: merged, images, infrastructure, workloads and healthy, "-" for a stage that isn't part
  // of the delivery.
  const cases = [
    { name: "one that went well", roots: every, health: "healthy", want: "done done done done live" },
    { name: "a stage that has no root", roots: rootsAt("image", "helm"), health: "healthy", want: "done done - done live" },
    { name: "what it brought starts", roots: rootsAt("helm"), health: "progressing", want: "done - - done now", says: "Starting" },
    { name: "what it brought is unwell", roots: rootsAt("helm"), health: "degraded", want: "done - - done failed", says: "Degraded" },
    { name: "what it brought is gone", roots: rootsAt("helm"), health: "missing", want: "done - - done failed", says: "Missing" },
    { name: "nothing tells the health of its workloads", roots: rootsAt("helm"), health: "unknown", want: "done - - done next", says: "Not known yet" },
    { name: "it brought no workload", roots: rootsAt("image"), health: "unknown", want: "done done - - live" },
    { name: "a dry run", d: { dryRun: true }, roots: rootsAt("helm"), health: "healthy", want: "done - - done -", says: "Not part of it" },
    { name: "waits for a member", d: { state: "waiting" }, roots: [], want: "needs-you next next next next" },
    { name: "waits its turn", d: { state: "queued" }, roots: [], health: "healthy", want: "done next next next next" },
    { name: "copies its images", d: { state: "rendering" }, roots: rootsAt("image", "image running", "terraform waiting", "helm waiting"), want: "done now next next next" },
    { name: "between two roots of a stage", d: { state: "applying" }, roots: rootsAt("image", "helm", "helm waiting"), want: "done done - now next" },
    { name: "applies its workloads", d: { state: "applying" }, roots: rootsAt("image", "terraform", "helm applying"), want: "done done done now next" },
    { name: "failed at its infrastructure", d: { state: "failed" }, roots: rootsAt("image", "terraform failed", "helm skipped"), want: "done done failed next next" },
    { name: "failed with no root to blame", d: { state: "failed" }, roots: rootsAt("image", "helm waiting"), want: "done done - failed next" },
    { name: "failed before it planned its roots", d: { state: "failed" }, roots: [], want: "done failed next next next" },
    { name: "went well, its roots kept by nobody", roots: [], health: "healthy", want: "done done done done live" },
    { name: "a look at what an earlier one brought", d: { kind: "resync", state: "failed" }, roots: rootsAt("terraform failed"), want: "done done failed done next" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const stops = deliveryStops({ ...delivery, ...c.d }, c.roots, c.health || "healthy");
      assert.deepEqual(stops.map((stop) => stop.word), deliveryStopNames);
      assert.equal(stops.map((stop) => (stop.says === "Not part of it" ? "-" : stop.state)).join(" "), c.want);
      if (c.says) assert.equal(stops.at(-1).says, c.says);
    });
  }
});
