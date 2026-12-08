import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ABSENT,
  CLOSE,
  CONTEXT,
  claudeLines,
  commandName,
  commandState,
  FUSE_LIT,
  FUSE_OUT,
  formatDuration,
  LOOT,
  NEEDS_YOU,
  SECTIONS,
  STATE_WORDS,
  stateTimes,
  stateWord,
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

test("a recognised session shows the model, context, loot and the four counters", () => {
  assert.deepEqual(claudeLines(full), [
    "model-x · context 88 · loot $1.26",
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
    "— · context — · loot —",
    "input — · output — · cache read — · cache created —",
  ]);
  assert.deepEqual(
    claudeLines({ ...full, costUSD: 0 })[0],
    "model-x · context 88 · loot $0.00",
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

test("the 13 themed texts are the validated words, and no two are alike", () => {
  assert.deepEqual(STATE_WORDS, {
    idle: "at anchor",
    working: "under sail",
    blocked: "flag up",
    done: "in port",
  });
  assert.deepEqual(SECTIONS, {
    agents: "Fleet",
    commands: "Cannons",
    metrics: "Hold",
    flows: "Chart",
  });
  assert.equal(NEEDS_YOU, "needs you");
  assert.equal(FUSE_LIT, "fuse lit");
  assert.equal(FUSE_OUT, "fuse out");
  assert.equal(CONTEXT, "context");
  assert.equal(LOOT, "loot");
  const all = [
    ...Object.values(STATE_WORDS),
    ...Object.values(SECTIONS),
    NEEDS_YOU,
    FUSE_LIT,
    FUSE_OUT,
    CONTEXT,
    LOOT,
  ];
  assert.equal(all.length, 13);
  assert.equal(new Set(all).size, 13);
});

test("the words that stay are the absent value and Close", () => {
  assert.equal(ABSENT, "—");
  assert.equal(CLOSE, "Close");
});

test("a status shows its theme word, and an unknown status shows as Herdr names it", () => {
  assert.equal(stateWord("working"), "under sail");
  assert.equal(stateWord("unknown"), "unknown");
  assert.equal(stateWord("constructor"), "constructor");
});

test("a command is fuse lit, fuse out (exit <n>), or fuse out without a known code", () => {
  assert.equal(commandState({ running: true, exitCode: null }), "fuse lit");
  assert.equal(
    commandState({ running: false, exitCode: 3 }),
    "fuse out (exit 3)",
  );
  assert.equal(
    commandState({ running: false, exitCode: 0 }),
    "fuse out (exit 0)",
  );
  assert.equal(commandState({ running: false, exitCode: null }), "fuse out");
});

test("the window title is the name, a comma, the state", () => {
  assert.equal(windowTitle("sleep 30", "fuse lit"), "sleep 30, fuse lit");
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
    "under sail 3m 05s · at anchor 40s",
  );
  assert.equal(
    stateTimes({ done: 7000, blocked: 61000 }),
    "flag up 1m 01s · in port 7s",
  );
  assert.equal(stateTimes({}), "—");
  assert.equal(stateTimes(undefined), "—");
});
