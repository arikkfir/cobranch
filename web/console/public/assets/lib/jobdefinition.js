// A job's definition as a run keeps it, the job as /cobranch.yaml declared it when the run was queued: its lines as the file
// writes them, its containers, and what each asks of the cluster.

import { size } from "./format.js";

// definedContainers are the containers that definition d declares, those that run first, one after another, before the
// others: a pod's own, or the one that a script runs in, whose name is the server's. A webhook's and an agent's have none.
export function definedContainers(d) {
  if (d.kind === "script") return [{ name: "main", image: d.image }];
  return d.kind === "pod" && d.pod ? [...(d.pod.initContainers || []), ...(d.pod.containers || [])] : [];
}

// asksOf is what container c asks of the cluster, a line each for CPU and memory that it names: how much it requests, and
// at most how much it gets, as "2 cores" "requested" or "1 GiB" "requested, 2 GiB at most".
export function asksOf(c) {
  const requests = c.resources?.requests || {}, limits = c.resources?.limits || {};
  return [["CPU", "cpu", cores], ["Memory", "memory", bytes]].flatMap(([label, name, said]) => {
    const requested = requests[name] ?? limits[name], most = limits[name];
    if (requested === undefined) return [];
    return [{ label, amount: said(requested), rest: requests[name] === undefined ? "at most" : most === undefined ? "requested" : "requested, " + said(most) + " at most" }];
  });
}

// cores is an amount of CPU as Kubernetes writes it, 500m or 2, in words: 0.5 cores, 2 cores.
function cores(quantity) {
  const text = String(quantity), n = text.endsWith("m") ? Number(text.slice(0, -1)) / 1000 : Number(text);
  return Number.isNaN(n) ? text : n + (n === 1 ? " core" : " cores");
}

// bytes is an amount of memory as Kubernetes writes it, 512Mi, 1G or a number of bytes, in words: 512 MiB, 1 GB.
function bytes(quantity) {
  const [, n, unit] = /^(\d+(?:\.\d+)?)([KMGT]i?)?$/i.exec(String(quantity)) || [];
  return n === undefined ? String(quantity) : unit ? n + " " + unit + "B" : size(Number(n));
}

// jobYAML is a job's definition as /cobranch.yaml declares it, a line each, under its name: its triggers, queue, timeout,
// permissions, artifacts, secrets and cloud, then its work: a pod spec, a script and its image, a webhook, or an agent.
export function jobYAML(d) {
  const job = { on: d.on };
  if (d.queue) job.queue = d.queue;
  // A duration as the file writes it: 30m for 30m0s, 72h for 72h0m0s.
  const written = (duration) => duration.replace(/(\d)m0s$/, "$1m").replace(/(\d)h0m$/, "$1h");
  if (d.timeout) job.timeout = written(d.timeout);
  job.permissions = d.permissions;
  // An artifact as the file writes it: its size as a number of bytes, and the keys that differ from their defaults.
  const kept = (d.artifacts || []).map((a) => ({ source: a.source, name: a.name, ...(a.sizeBytes ? { size: a.sizeBytes } : {}),
    ...(a.saveOnFailures ? { saveOnFailures: true } : {}), ...(a.retention ? { retention: written(a.retention) } : {}),
    ...(a.required ? {} : { required: false }) }));
  const taken = (d.takes || []).map((t) => ({ artifactName: t.name, target: t.target, ...(t.required ? {} : { required: false }) }));
  if (kept.length || taken.length) job.artifacts = [...kept, ...taken];
  for (const k of ["secrets", "cloud", "pod", "script", "image", "webhook", "agent"]) if (d[k]) job[k] = d[k];
  if (!d.checkout && d.kind !== "webhook" && d.kind !== "agent") job.checkout = false;
  // The job's own keys keep the order above; yamlLines orders those of the objects in it.
  return [d.name + ":", ...Object.entries(job).flatMap(([k, x]) => yamlEntry("  " + k + ":", x, "    "))];
}

// yamlLines writes a JSON object or array as YAML's block style, a line each, indented by pad: a short list of
// scalars in flow style, a string of lines as a literal block, and a scalar quoted only where YAML would read it as
// something else.
function yamlLines(v, pad) {
  if (Array.isArray(v)) {
    return v.flatMap((x) => {
      if (x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length) {
        const [first, ...more] = yamlLines(x, pad + "  ");
        return [pad + "- " + first.trimStart(), ...more];
      }
      return yamlEntry(pad + "-", x, pad + "  ");
    });
  }
  // The database keeps an object's keys in an order of its own: a pod spec reads best with each container's name and
  // image first and its init containers before its containers, as such files are written.
  const keys = Object.keys(v).sort((a, b) => keyRank(a) - keyRank(b));
  return keys.map((k) => [k, v[k]]).flatMap(([k, x]) => yamlEntry(pad + (/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(k) ? k : JSON.stringify(k)) + ":", x, pad + "  "));
}

// keyRank orders an object's keys as yamlLines writes them: those firstKeys names in its order, then the rest as they
// come.
const firstKeys = ["name", "image", "initContainers", "containers"];
const keyRank = (k) => (firstKeys.includes(k) ? firstKeys.indexOf(k) : firstKeys.length);

// yamlEntry is a value after its key or its dash (head): on the same line when it's a scalar, an empty or a short
// list, else under it, indented by pad.
function yamlEntry(head, x, pad) {
  if (typeof x === "string" && x.includes("\n") && !/^[ \t]/.test(x)) {
    const chomp = x.endsWith("\n\n") ? "+" : x.endsWith("\n") ? "" : "-";
    return [head + " |" + chomp, ...x.replace(/\n$/, "").split("\n").map((l) => (l ? pad + l : ""))];
  }
  if (x === null || typeof x !== "object") return [head + " " + yamlScalar(x)];
  if (Array.isArray(x) ? !x.length : !Object.keys(x).length) return [head + (Array.isArray(x) ? " []" : " {}")];
  if (Array.isArray(x) && x.every((e) => e === null || typeof e !== "object") && JSON.stringify(x).length <= 60) return [head + " [" + x.map(yamlScalar).join(", ") + "]"];
  return [head, ...yamlLines(x, pad)];
}

// yamlScalar is a scalar as YAML writes it: plain unless YAML would read it otherwise (a number, a boolean, null,
// an indicator, a comment or a mapping), then quoted as JSON is.
function yamlScalar(x) {
  if (x === null || x === undefined) return "null";
  if (typeof x !== "string") return String(x);
  const quoted = x === "" || /^([\s,[\]{}#&*!|>'"%@`]|[-?:](\s|$))|\s$|:(\s|$)|\s#|[,[\]{}\n\t]/.test(x) ||
    /^(true|false|yes|no|on|off|y|n|null|~|[-+]?(\d[\d_]*(\.\d*)?|\.\d+)([eE][-+]?\d+)?|0x[\da-fA-F]+|0o[0-7]+)$/i.test(x);
  return quoted ? JSON.stringify(x) : x;
}
