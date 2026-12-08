import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import contract from "../mods/armadai/armadai-contract.js";
import {
  agentBadge,
  badge,
  commandJob,
  flowStatus,
  flowsByRoot,
  jobName,
  layerCycle,
  parseFlowStatus,
  projectFlowStatus,
  stateFolder,
} from "../mods/armadai/armadai-flows.js";
import { flowLines } from "../mods/armadai/armadai-lines.js";

const ROOT = new URL("../", import.meta.url).pathname;
const file = (p) => readFileSync(`${ROOT}${p}`, "utf8");
const example = file("contract/flow-status.example.json");

test("the mod's copy of the contract equals contract/contract.json", () => {
  assert.deepEqual(contract, JSON.parse(file("contract/contract.json")));
});

test("flowStatus asks for the contract arguments, in the root, once per call", async () => {
  const log = [];
  const runArmadai = async (args, cwd) => {
    log.push({ args, cwd });
    return { code: 0, stdout: example, stderr: "" };
  };
  const out = await flowStatus("/h/w/p", { runArmadai });
  assert.deepEqual(log, [
    { args: ["flow", "status", "--json"], cwd: "/h/w/p" },
  ]);
  assert.equal(out.runs.length, 1);
});

test("the example parses to the runs, steps and loops of the contract", () => {
  assert.deepEqual(parseFlowStatus(example), {
    schema: "armadai.flow-status/1",
    session: { last_event_at: "2026-10-22T09:16:01Z" },
    runs: [
      {
        flow: "review",
        lot: "7",
        status: "in-progress",
        steps: [
          { step: "write", agent: "writer", sign: "✓", state: "done" },
          { step: "check", agent: "checker", sign: "●", state: null },
        ],
        loops: [{ from: "write", to: "check", times: 2 }],
      },
    ],
  });
});

test("an unknown schema gives unknownSchema, and nothing else", () => {
  const doc = JSON.parse(example);
  doc.schema = "armadai.flow-status/2";
  assert.deepEqual(parseFlowStatus(JSON.stringify(doc)), {
    unknownSchema: "armadai.flow-status/2",
  });
});

test("not JSON, a wrong type or a failing command give an error, never a throw", async () => {
  assert.ok("error" in parseFlowStatus("nope"));
  assert.ok("error" in parseFlowStatus("null"));
  const doc = JSON.parse(example);
  doc.runs = "x";
  assert.ok("error" in parseFlowStatus(JSON.stringify(doc)));
  // A wrong type on a leaf: only the type check itself can reject it.
  const leaf = JSON.parse(example);
  leaf.runs[0].loops[0].times = "2";
  assert.ok("error" in parseFlowStatus(JSON.stringify(leaf)));
  const failing = async () => ({
    code: 1,
    stdout: "",
    stderr: "not a project",
  });
  assert.ok("error" in (await flowStatus("/p", { runArmadai: failing })));
  const gone = async () => {
    throw new Error("ENOENT");
  };
  assert.ok("error" in (await flowStatus("/p", { runArmadai: gone })));
});

/** Wraps a document so that every object key read is logged as a contract path (`runs[].steps[].step`). */
function spy(value, path, reads) {
  if (Array.isArray(value)) return value.map((v) => spy(v, `${path}[]`, reads));
  if (value === null || typeof value !== "object") return value;
  return new Proxy(value, {
    get(target, key) {
      if (typeof key !== "string") return target[key];
      const p = path === "" ? key : `${path}.${key}`;
      reads.add(p);
      return spy(target[key], p, reads);
    },
  });
}

test("parsing reads only paths of the contract's keys (contract criterion 10)", () => {
  const reads = new Set();
  const out = projectFlowStatus(spy(JSON.parse(example), "", reads));
  assert.equal(out.runs.length, 1);
  const allowed = new Set(Object.keys(contract.flow_status.keys));
  assert.deepEqual(
    [...reads].filter((p) => !allowed.has(p)),
    [],
  );
  // The spy does read something: the test cannot pass on an empty read set.
  assert.ok(reads.has("runs[].steps[].step"));
  assert.ok(reads.has("session.last_event_at"));
});

const term = (labels) => ({ address: "t1", labels });

test("badge and jobName read the labels named by the contract", () => {
  const t = term({
    [contract.labels.flow]: "lot",
    [contract.labels.step]: "review",
    [contract.labels.job]: "vitest-perf",
    where: "x",
  });
  assert.equal(badge(t), "lot/review");
  assert.equal(jobName(t), "vitest-perf");
  assert.equal(badge(term({ [contract.labels.flow]: "lot" })), null);
  assert.equal(badge(term({})), null);
  assert.equal(badge({}), null);
  assert.equal(jobName(term({ other: "x" })), null);
  assert.equal(jobName(term({ [contract.labels.job]: 7 })), null);
});

test("the layer modules write no contract name: labels, keys and marker come from the contract", () => {
  const segments = new Set(
    Object.keys(contract.flow_status.keys).flatMap((k) =>
      k.replaceAll("[]", "").split("."),
    ),
  );
  const words = [
    ...Object.values(contract.labels),
    contract.project_marker,
    contract.flow_status.schema,
    ...contract.flow_status.args,
  ];
  for (const name of ["armadai-flows.js", "armadai-detect.js"]) {
    // Comments and the contract's own sections (LABELS.flow, FS.schema: names of the contract, not of the output) go.
    const src = file(`mods/armadai/${name}`)
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
      .replace(/\b(?:LABELS|FS)\.\w+/g, "");
    const found = [];
    for (const w of words)
      if (src.includes(`"${w}"`) || src.includes(`'${w}'`)) found.push(w);
    for (const s of segments)
      if (
        new RegExp(`\\.${s}\\b`).test(src) ||
        new RegExp(`["'\`]${s}["'\`]`).test(src)
      )
        found.push(`key ${s}`);
    assert.deepEqual(found, [], name);
  }
});

test("a cycle with agents in two projects and one outside: one status call per root, cwd = the root", async () => {
  const MARKER = ".armadai/project.yaml";
  const files = { [`/h/a/${MARKER}`]: "x", [`/h/b/${MARKER}`]: "x" };
  const read = async (p) => files[p] ?? null;
  const log = [];
  const runArmadai = async (args, cwd) => {
    log.push({ args, cwd });
    return { code: 0, stdout: example, stderr: "" };
  };
  const io = { read, runArmadai, home: "/h", cache: new Map(), memo: {} };
  const cwds = ["/h/a/src", "/h/a", "/h/a/test", "/h/b", "/h/elsewhere"];
  const out = await flowsByRoot(cwds, io);
  assert.deepEqual([...out.keys()], ["/h/a", "/h/b"]);
  assert.deepEqual(log, [
    { args: ["--version"], cwd: "/h/a" },
    { args: ["flow", "status", "--json"], cwd: "/h/a" },
    { args: ["flow", "status", "--json"], cwd: "/h/b" },
  ]);
  // The next cycle: the version is not asked again, the status is asked once per root again.
  log.length = 0;
  await flowsByRoot(cwds, io);
  assert.deepEqual(log, [
    { args: ["flow", "status", "--json"], cwd: "/h/a" },
    { args: ["flow", "status", "--json"], cwd: "/h/b" },
  ]);
});

test("a cycle with no project makes no call at all", async () => {
  const log = [];
  const runArmadai = async (args, cwd) => {
    log.push({ args, cwd });
    return { code: 0, stdout: example, stderr: "" };
  };
  const io = {
    read: async () => null,
    runArmadai,
    home: "/h",
    cache: new Map(),
    memo: {},
  };
  assert.equal((await flowsByRoot(["/h/x", "/h/y"], io)).size, 0);
  assert.deepEqual(log, []);
});

test("the files under contract/ are byte copies of armadai's (a reformat goes red)", () => {
  // Hashes of armadai ea3be15, contracts/herdr-armadai/: update them with the files, when re-copying.
  const sha = (p) =>
    createHash("sha256")
      .update(readFileSync(`${ROOT}${p}`))
      .digest("hex");
  assert.equal(
    sha("contract/contract.json"),
    "d9b29689ff9184b8ccfe38676cef45ffc19c0e64bef6efe154fd01289b8f9ab1",
  );
  assert.equal(
    sha("contract/flow-status.example.json"),
    "0ff149dd068cb6600ec61e4845c0bddf7775f27c19c90fa2b9e6ddcadf67fe7f",
  );
});

test("the schema is found by its key, whatever the order of the document's keys", async () => {
  // A document whose first key is not the schema still has its schema read.
  const doc = JSON.parse(example);
  const { schema, ...rest } = doc;
  assert.equal(
    "unknownSchema" in parseFlowStatus(JSON.stringify({ ...rest, schema })),
    false,
  );
  assert.equal(
    "unknownSchema" in
      parseFlowStatus(
        JSON.stringify({ ...rest, schema: "armadai.flow-status/9" }),
      ),
    true,
  );
});

const fixture = () => {
  const MARKER = ".armadai/project.yaml";
  const log = [];
  const io = {
    read: async (p) => (p === `/h/a/${MARKER}` ? "x" : null),
    runArmadai: async (args, cwd) => {
      log.push({ args, cwd });
      return { code: 0, stdout: example, stderr: "" };
    },
    home: "/h",
    cache: new Map(),
    memo: {},
  };
  return { io, log };
};
const row = (address, cwd, labels = {}) => ({ address, cwd, labels });

test("layerCycle: agents of one project share one call, an agent outside gets nothing (criterion 7)", async () => {
  const { io, log } = fixture();
  const { byAgent, flows } = await layerCycle(
    [
      row("t1", "/h/a/src"),
      row("t2", "/h/a"),
      row("t3", "/h/other"),
      row("t4", null),
    ],
    io,
  );
  assert.deepEqual(
    [...byAgent],
    [
      ["t1", "/h/a"],
      ["t2", "/h/a"],
    ],
  );
  assert.deepEqual([...flows.keys()], ["/h/a"]);
  assert.deepEqual(log, [
    { args: ["--version"], cwd: "/h/a" },
    { args: ["flow", "status", "--json"], cwd: "/h/a" },
  ]);
});

test("layerCycle with no project makes no call and returns empty maps", async () => {
  const { io, log } = fixture();
  const out = await layerCycle([row("t3", "/h/other")], io);
  assert.equal(out.byAgent.size, 0);
  assert.equal(out.flows.size, 0);
  assert.deepEqual(log, []);
});

test("the state folder of a root is its .armadai/state/claude", () => {
  assert.equal(stateFolder("/h/a"), "/h/a/.armadai/state/claude");
});

test("the badge shows for an agent of a project only; the job name for a command of such an agent only", () => {
  const labels = {
    [contract.labels.flow]: "lot",
    [contract.labels.step]: "review",
    [contract.labels.job]: "perf",
  };
  const byAgent = new Map([["t1", "/h/a"]]);
  assert.equal(agentBadge(row("t1", "/h/a", labels), byAgent), "lot/review");
  assert.equal(agentBadge(row("t2", "/h/x", labels), byAgent), null);
  assert.equal(agentBadge(row("t1", "/h/a", {}), byAgent), null);
  assert.equal(commandJob({ parent: "t1", labels }, byAgent), "perf");
  assert.equal(commandJob({ parent: "t2", labels }, byAgent), null);
  assert.equal(commandJob({ parent: "t1", labels: {} }, byAgent), null);
});

test("flowLines writes runs, steps and loops from the example, and nothing from a failure", () => {
  assert.deepEqual(flowLines(parseFlowStatus(example)), [
    { text: "review #7: in-progress", sub: false },
    { text: "\u2713 write (writer) done", sub: true },
    { text: "\u25cf check (checker)", sub: true },
    { text: "write -> check x2", sub: true },
  ]);
  const doc = JSON.parse(example);
  doc.runs[0].lot = null;
  assert.equal(
    flowLines(parseFlowStatus(JSON.stringify(doc)))[0].text,
    "review: in-progress",
  );
  assert.deepEqual(flowLines({ unknownSchema: "armadai.flow-status/2" }), [
    {
      text: "armadai flow status: unknown schema armadai.flow-status/2",
      sub: false,
    },
  ]);
  assert.deepEqual(flowLines({ error: "failed" }), []);
  assert.deepEqual(flowLines({ schema: "s", session: null, runs: [] }), []);
});

test("flowLines reads only paths of the contract's keys", () => {
  const reads = new Set();
  flowLines(spy(parseFlowStatus(example), "", reads));
  const allowed = new Set(Object.keys(contract.flow_status.keys));
  assert.deepEqual(
    [...reads].filter((p) => !allowed.has(p)),
    [],
  );
  assert.ok(reads.has("runs[].loops[].times"));
});
