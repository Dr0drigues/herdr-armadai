import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claudeAgents,
  isClaude,
  pruneClaude,
  readTargets,
  snapshot,
} from "../mods/armadai/agents.js";

test("isClaude is true for the key claude only", () => {
  assert.equal(isClaude({ programKey: "claude" }), true);
  assert.equal(isClaude({ programKey: "pi" }), false);
  assert.equal(isClaude({ programKey: null }), false);
});

test("results of addresses that are no longer Claude Code agents are dropped", () => {
  const rows = [
    { address: "t1", programKey: "claude" },
    { address: "t2", programKey: "pi" },
  ];
  const results = { t1: { a: 1 }, t2: { a: 2 }, t3: { a: 3 } };
  assert.deepEqual(pruneClaude(results, rows), { t1: { a: 1 } });
  assert.deepEqual(results, { t1: { a: 1 }, t2: { a: 2 }, t3: { a: 3 } });
});

const agent = (over) => ({
  address: "t1",
  pane: "p1",
  status: "working",
  since: 4000,
  title: "title-1",
  pane_name: null,
  tab_name: "tab-1",
  program: { name: "Claude Code" },
  ...over,
});
const term = (over) => ({ address: "t9", state: "live", ...over });

test("a parented terminal absent from agents() is a command, an agent never is", () => {
  const { agents, commands } = snapshot({
    agents: [agent({ address: "t1" }), agent({ address: "t2", pane: "p2" })],
    terminals: [
      term({ address: "t1", parent: "t0" }),
      term({ address: "t2", parent: "t0" }),
      term({ address: "t7", parent: "t1", argv: ["sleep", "8"] }),
      term({ address: "t8" }),
    ],
    panes: [],
    now: 9000,
  });
  assert.deepEqual(
    agents.map((a) => a.address),
    ["t1", "t2"],
  );
  assert.deepEqual(
    commands.map((c) => c.address),
    ["t7"],
  );
});

test("a command carries parent, argv, labels and its running flag", () => {
  const { commands } = snapshot({
    agents: [],
    terminals: [
      term({
        address: "t7",
        parent: "t1",
        argv: ["sleep", "8"],
        labels: { k: "v" },
        created_ms: 1111,
      }),
      term({
        address: "t8",
        parent: "t1",
        state: "finished",
        finished_ms: 2222,
        exit_code: 3,
      }),
    ],
    panes: [],
    now: 9000,
  });
  assert.deepEqual(commands[0], {
    address: "t7",
    parent: "t1",
    argv: ["sleep", "8"],
    state: "live",
    startedMs: 1111,
    endedMs: null,
    exitCode: null,
    running: true,
    labels: { k: "v" },
  });
  assert.equal(commands[1].running, false);
  assert.equal(commands[1].endedMs, 2222);
  assert.equal(commands[1].exitCode, 3);
  assert.deepEqual(commands[1].labels, {});
});

test("inStateMs is now - since, and a null since stays null", () => {
  const { agents } = snapshot({
    agents: [
      agent({ address: "t1", since: 4000 }),
      agent({ address: "t2", since: null }),
    ],
    terminals: [],
    panes: [],
    now: 9250,
  });
  assert.equal(agents[0].inStateMs, 5250);
  assert.equal(agents[1].inStateMs, null);
  assert.equal(agents[1].since, null);
});

test("an agent row takes its cwd from its pane, its name from the pane name then the title (no tab name)", () => {
  const { agents } = snapshot({
    agents: [
      agent({ address: "t1", pane: "p1", pane_name: "named" }),
      agent({ address: "t2", pane: "p2", pane_name: null, tab_name: "" }),
    ],
    terminals: [],
    panes: [
      { pane: "p1", cwd: "/work/one" },
      { pane: "p2", cwd: "/work/two" },
    ],
    now: 9000,
  });
  assert.equal(agents[0].cwd, "/work/one");
  assert.equal(agents[1].cwd, "/work/two");
  assert.equal(agents[0].name, "named");
  assert.equal(agents[1].name, "title-1");
  assert.equal(agents[0].programName, "Claude Code");
});

test("only agents whose program key is claude run Claude Code", () => {
  const { agents } = snapshot({
    agents: [
      agent({ address: "t1", program: { name: "Claude Code", key: "claude" } }),
      agent({ address: "t2", program: { name: "Pi", key: "pi" } }),
      agent({ address: "t3", program: { name: "Claude Code" } }),
      agent({ address: "t4", program: undefined }),
    ],
    terminals: [],
    panes: [],
    now: 9000,
  });
  assert.deepEqual(
    claudeAgents(agents).map((a) => a.address),
    ["t1"],
  );
});

test("an agent with a title that is its own id is named after its tab (the real shape seen in the M4.4 trial)", () => {
  const { agents } = snapshot({
    agents: [
      agent({
        address: "t7q",
        pane_name: null,
        title: "t7q",
        tab_name: "trial-anchor",
      }),
      agent({
        address: "t7r",
        pane_name: null,
        title: "some terminal title",
        tab_name: "trial-sail",
      }),
    ],
    terminals: [],
    panes: [],
    now: 9000,
  });
  assert.equal(agents[0].name, "trial-anchor");
  assert.equal(agents[1].name, "trial-sail");
});

test("the pane name comes before the tab name, the tab name before the title", () => {
  const { agents } = snapshot({
    agents: [
      agent({ address: "t7", title: "titled", tab_name: "tab-x" }),
      agent({
        address: "t8",
        pane_name: "named",
        title: "titled",
        tab_name: "tab-x",
      }),
    ],
    terminals: [],
    panes: [],
    now: 9000,
  });
  assert.equal(agents[0].name, "tab-x");
  assert.equal(agents[1].name, "named");
});

test("a tab named after its program tells nothing: the title is used, never the bare id", () => {
  const { agents } = snapshot({
    agents: [
      agent({ address: "t3", title: "fix-login", tab_name: "Claude Code" }),
      agent({ address: "t4", title: "t4", tab_name: "Claude Code" }),
    ],
    terminals: [],
    panes: [],
    now: 9000,
  });
  assert.equal(agents[0].name, "fix-login");
  assert.equal(agents[1].name, "Claude Code");
});

test("a name that comes from the tab reads `<space> / <tab>` (real AgentInfo shape: space_name, tab_name); a pane name or a title does not", () => {
  const real = (over) =>
    agent({
      address: "t1",
      space: "s1",
      space_name: "armadai",
      tab: "tb1",
      tab_index: 0,
      tab_name: "1",
      ...over,
    });
  const { agents } = snapshot({
    agents: [
      real({}),
      real({ pane_name: "reviewer" }),
      real({ tab_name: "Claude Code", title: "fix-login" }),
      real({ tab_name: "Claude Code", title: "t1" }),
      real({ space_name: "", tab_name: "7" }),
      real({ space_name: undefined, tab_name: "8" }),
    ],
    terminals: [],
    panes: [],
    now: 9000,
  });
  assert.deepEqual(
    agents.map((a) => a.name),
    ["armadai / 1", "reviewer", "fix-login", "armadai / Claude Code", "7", "8"],
  );
});

test("an empty title falls back to the address", () => {
  const { agents } = snapshot({
    agents: [agent({ address: "t5", pane_name: "", title: "", tab_name: "" })],
    terminals: [],
    panes: [],
    now: 9000,
  });
  assert.equal(agents[0].name, "t5");
});

test("readTargets: the list reads running commands up to max, a lines block reads its own terminal", () => {
  const commands = [
    { address: "t1", running: true },
    { address: "t2", running: false },
    { address: "t3", running: true },
    { address: "t4", running: true },
  ];
  assert.deepEqual(readTargets({ role: undefined, commands, max: 2 }), [
    "t1",
    "t3",
  ]);
  assert.deepEqual(
    readTargets({ role: "lines", terminal: "t9", commands, max: 2 }),
    ["t9"],
  );
  assert.deepEqual(
    readTargets({ role: "lines", terminal: null, commands, max: 2 }),
    [],
  );
});

test("an agent row carries the labels of its terminal, an empty object when it has none", () => {
  const { agents } = snapshot({
    agents: [
      agent({ address: "t1" }),
      agent({ address: "t2", pane: "p2" }),
      agent({ address: "t3", pane: "p3" }),
    ],
    terminals: [
      term({ address: "t1", labels: { "x.flow": "lot", "x.step": "plan" } }),
      term({ address: "t2", labels: { "x.flow": "task" } }),
    ],
    panes: [],
    now: 9000,
  });
  assert.deepEqual(
    agents.map((a) => a.labels),
    [{ "x.flow": "lot", "x.step": "plan" }, { "x.flow": "task" }, {}],
  );
});
