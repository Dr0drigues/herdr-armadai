import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ABSENT,
  CLOSE,
  commandName,
  commandState,
  formatDuration,
  SECTIONS,
  stateTimes,
  windowTitle,
} from "../mods/armadai/labels.js";

test("section names and the absent value are the words of Q4", () => {
  assert.deepEqual(SECTIONS, {
    agents: "Agents",
    commands: "Long commands",
    metrics: "Metrics",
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
