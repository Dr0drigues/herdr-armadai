import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ABSENT,
  CLOSE,
  claudeLines,
  commandName,
  commandState,
  formatDuration,
  SECTIONS,
  stateTimes,
  TRANSCRIPT_LIMIT,
  windowTitle,
} from "../mods/armadai/labels.js";

const full = {
  none: undefined,
  recognised: true,
  model: "model-x",
  input: 11,
  output: 22,
  cacheRead: 33,
  cacheCreate: 44,
  context: 88,
  costUSD: 1.256,
  version: "9.9.9",
};

test("a recognised session shows the model, context, cost and the four counters", () => {
  assert.deepEqual(claudeLines(full), [
    "model-x · context 88 · cost $1.26",
    "input 11 · output 22 · cache read 33 · cache created 44",
  ]);
});

test("a counter, model or cost that is null shows the absent value", () => {
  const empty = {
    ...full,
    model: null,
    input: null,
    output: null,
    cacheRead: null,
    cacheCreate: null,
    context: null,
    costUSD: null,
  };
  assert.deepEqual(claudeLines(empty), [
    "— · context — · cost —",
    "input — · output — · cache read — · cache created —",
  ]);
  assert.deepEqual(
    claudeLines({ ...full, costUSD: 0 })[0],
    "model-x · context 88 · cost $0.00",
  );
});

test("no read yet, no session, and an unknown format each have their own line", () => {
  assert.deepEqual(claudeLines(undefined), ["—"]);
  assert.deepEqual(claudeLines({ none: "absent" }), [
    "no session found in ~/.claude",
  ]);
  assert.deepEqual(claudeLines({ ...full, recognised: false }), [
    "unknown format (Claude Code 9.9.9)",
  ]);
  assert.deepEqual(claudeLines({ ...full, recognised: false, version: null }), [
    "unknown format (Claude Code —)",
  ]);
});

test("the limit line is the word of Q4", () => {
  assert.equal(
    TRANSCRIPT_LIMIT,
    "last 4 MiB of the transcript; totals are not complete",
  );
});

test("section names and the absent value are the words of Q4", () => {
  assert.deepEqual(SECTIONS, {
    agents: "Agents",
    commands: "Long commands",
    metrics: "Metrics",
    flows: "Flows",
  });
  assert.equal(ABSENT, "—");
  assert.equal(CLOSE, "Close");
});

test("a command is running, finished (exit <n>), or finished without a known code", () => {
  assert.equal(commandState({ running: true, exitCode: null }), "running");
  assert.equal(
    commandState({ running: false, exitCode: 3 }),
    "finished (exit 3)",
  );
  assert.equal(
    commandState({ running: false, exitCode: 0 }),
    "finished (exit 0)",
  );
  assert.equal(commandState({ running: false, exitCode: null }), "finished");
});

test("the window title is the name, a comma, the state", () => {
  assert.equal(windowTitle("sleep 30", "running"), "sleep 30, running");
});

test("durations: seconds, minutes, hours, and the absent value when unknown", () => {
  assert.equal(formatDuration(null), "—");
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(42999), "42s");
  assert.equal(formatDuration(185000), "3m 05s");
  assert.equal(formatDuration(3725000), "1h 02m");
});

test("a command is named by its argv, else by its address", () => {
  assert.equal(
    commandName({ address: "t7", argv: ["sleep", "30"] }),
    "sleep 30",
  );
  assert.equal(commandName({ address: "t7", argv: [] }), "t7");
  assert.equal(commandName({ address: "t8", argv: null }), "t8");
});

test("state times follow the fixed state order and skip empty states", () => {
  assert.equal(
    stateTimes({ idle: 40000, working: 185000, blocked: 0 }),
    "working 3m 05s · idle 40s",
  );
  assert.equal(stateTimes({}), "—");
  assert.equal(stateTimes(undefined), "—");
});
