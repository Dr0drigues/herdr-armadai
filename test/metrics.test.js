import assert from "node:assert/strict";
import { test } from "node:test";
import {
  commandDuration,
  createStateClock,
  tick,
} from "../mods/armadai/metrics.js";

const at = (address, status) => ({ address, status });

test("state totals add each interval to the state held at the previous tick", () => {
  let clock = createStateClock();
  clock = tick(clock, [at("a", "working"), at("b", "idle")], 1000);
  clock = tick(clock, [at("a", "working"), at("b", "blocked")], 1700);
  clock = tick(clock, [at("a", "idle"), at("b", "blocked")], 3000);
  clock = tick(clock, [at("a", "idle"), at("b", "blocked")], 3500);
  assert.deepEqual(clock.totals, {
    a: { working: 2000, idle: 500 },
    b: { idle: 700, blocked: 1800 },
  });
});

test("tick is pure: the previous clock is not changed", () => {
  let before = tick(createStateClock(), [at("a", "working")], 1000);
  before = tick(before, [at("a", "working")], 1500);
  const snapshot = JSON.stringify(before);
  tick(before, [at("a", "idle")], 2000);
  assert.equal(JSON.stringify(before), snapshot);
});

test("a finished command stops at its end, a running one runs to now", () => {
  const finished = { running: false, startedMs: 1000, endedMs: 4321 };
  assert.equal(commandDuration(finished, 99999), 3321);
  const live = { running: true, startedMs: 1000, endedMs: null };
  assert.equal(commandDuration(live, 7000), 6000);
});

test("the first seen time stands in for a missing start, else the duration is unknown", () => {
  const live = { running: true, startedMs: null, endedMs: null };
  assert.equal(commandDuration(live, 7000, 2500), 4500);
  assert.equal(commandDuration(live, 7000), null);
  const noEnd = { running: false, startedMs: 1000, endedMs: null };
  assert.equal(commandDuration(noEnd, 7000), null);
});

test("a command with no end time stops at the first instant it was seen finished", () => {
  const row = { running: false, startedMs: 1000, endedMs: null };
  assert.equal(commandDuration(row, 99999, null, 6100), 5100);
  const noStart = { running: false, startedMs: null, endedMs: null };
  assert.equal(commandDuration(noStart, 99999, 2500, 6100), 3600);
});

test("the end time Herdr gives wins over the first instant seen finished", () => {
  const row = { running: false, startedMs: 1000, endedMs: 4321 };
  assert.equal(commandDuration(row, 99999, null, 6100), 3321);
  assert.equal(commandDuration({ ...row, endedMs: null }, 99999), null);
});
