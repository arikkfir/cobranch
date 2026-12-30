// Tests of a job's definition as a run's page shows it (lib/jobdefinition.js): its lines as /cobranch.yaml writes them, its
// containers and what each asks for. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: { search: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
const { asksOf, definedContainers, jobYAML } = await import("../public/assets/lib/jobdefinition.js");

test("a definition's containers, in the order they run", () => {
  const cases = [
    { name: "a pod's, those that run first before the others", definition: { kind: "pod", pod: { initContainers: [{ name: "modules" }], containers: [{ name: "build" }, { name: "test" }] } }, want: ["modules", "build", "test"] },
    { name: "a script's one", definition: { kind: "script", script: "make", image: "golang:1.27.4" }, want: ["main"] },
    { name: "none of a webhook's", definition: { kind: "webhook", webhook: { url: "https://review.example" } }, want: [] },
    { name: "none of an agent's", definition: { kind: "agent" }, want: [] },
  ];
  for (const { name, definition, want } of cases) assert.deepEqual(definedContainers(definition).map((c) => c.name), want, name);
});

test("what a container asks of the cluster", () => {
  const cases = [
    { name: "nothing", container: {}, want: [] },
    { name: "CPU and memory", container: { resources: { requests: { cpu: "2", memory: "1Gi" } } }, want: ["CPU 2 cores requested", "Memory 1 GiB requested"] },
    { name: "a part of a core, and memory with a limit", container: { resources: { requests: { cpu: "250m", memory: "512Mi" }, limits: { memory: "2Gi" } } }, want: ["CPU 0.25 cores requested", "Memory 512 MiB requested, 2 GiB at most"] },
    { name: "one core, and a limit alone", container: { resources: { requests: { cpu: 1 }, limits: { memory: "1G" } } }, want: ["CPU 1 core requested", "Memory 1 GB at most"] },
    { name: "a number of bytes", container: { resources: { requests: { memory: "3145728" } } }, want: ["Memory 3.0 MiB requested"] },
    { name: "amounts that it doesn't know how to say", container: { resources: { requests: { cpu: "many", memory: "1e9" } } }, want: ["CPU many requested", "Memory 1e9 requested"] },
  ];
  for (const { name, container, want } of cases) assert.deepEqual(asksOf(container).map(({ label, amount, rest }) => [label, amount, rest].join(" ")), want, name);
});

test("jobYAML writes the artifacts a job keeps and takes", () => {
  const job = { name: "ci/build", kind: "script", on: { push: {} }, permissions: ["repo.read"], checkout: true, script: "make" };
  const cases = [
    { name: "none", artifacts: undefined, want: [] },
    { name: "an empty list", artifacts: [], want: [] },
    { name: "defaults", artifacts: [{ name: "dist", source: "/app/dist", required: true }],
      want: ["  artifacts:", "    - name: dist", "      source: /app/dist"] },
    { name: "every key", artifacts: [{ name: "report", source: "/report", sizeBytes: 1048576, saveOnFailures: true, retention: "72h0m0s", required: false }],
      want: ["  artifacts:", "    - name: report", "      source: /report", "      size: 1048576", "      saveOnFailures: true", "      retention: 72h", "      required: false"] },
    { name: "one it takes", takes: [{ name: "image", job: "ci/image", target: "/in", required: true }],
      want: ["  artifacts:", "    - artifactName: image", "      target: /in"] },
    { name: "one it keeps, then one it takes, not required", artifacts: [{ name: "dist", source: "/app/dist", required: true }],
      takes: [{ name: "image", job: "ci/image", target: "/in", required: false }],
      want: ["  artifacts:", "    - name: dist", "      source: /app/dist", "    - artifactName: image", "      target: /in", "      required: false"] },
  ];
  for (const c of cases) {
    const lines = jobYAML({ ...job, artifacts: c.artifacts, takes: c.takes });
    const from = lines.indexOf("  artifacts:");
    assert.deepEqual(from < 0 ? [] : lines.slice(from, from + c.want.length), c.want, c.name + ": " + lines.join("\n"));
  }
});

test("jobYAML writes the cloud a job signs in to", () => {
  const job = { name: "ci/build", kind: "script", on: { push: {} }, permissions: ["repo.read"], checkout: true, script: "make" };
  const provider = "projects/1/locations/global/workloadIdentityPools/pool/providers/cobranch";
  const cases = [
    { name: "none", cloud: undefined, want: [] },
    { name: "a provider", cloud: { google: { provider } }, want: ["  cloud:", "    google:", "      provider: " + provider] },
    { name: "a provider and a service account", cloud: { google: { provider, serviceAccount: "reader@p.iam.gserviceaccount.com" } },
      want: ["  cloud:", "    google:", "      provider: " + provider, "      serviceAccount: reader@p.iam.gserviceaccount.com"] },
  ];
  for (const c of cases) {
    const lines = jobYAML({ ...job, cloud: c.cloud });
    const from = lines.indexOf("  cloud:");
    assert.deepEqual(from < 0 ? [] : lines.slice(from, from + c.want.length), c.want, c.name + ": " + lines.join("\n"));
  }
});

test("jobYAML writes the queue a job waits its turn in, after its triggers", () => {
  const job = { name: "apply/network", kind: "script", on: { push: {} }, permissions: ["repo.read"], checkout: true, script: "make" };
  const cases = [
    { name: "none", queue: undefined, want: [] },
    { name: "a queue", queue: "terraform", want: ["  queue: terraform"] },
    { name: "a name with a slash", queue: "infra/apply", want: ["  queue: infra/apply"] },
  ];
  for (const c of cases) {
    const lines = jobYAML({ ...job, queue: c.queue });
    const at = lines.findIndex((l) => l.startsWith("  queue:"));
    assert.deepEqual(at < 0 ? [] : [lines[at]], c.want, c.name + ": " + lines.join("\n"));
    const permissionsAt = lines.findIndex((l) => l.startsWith("  permissions:"));
    if (at >= 0) assert.ok(lines.indexOf("  on:") < at && at < permissionsAt, c.name + ": " + lines.join("\n"));
  }
});
