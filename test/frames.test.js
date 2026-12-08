import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { chartFrames } from "../mods/armadai/armadai-chart.js";
import {
  ANIM,
  asset,
  fuseFrames,
  ICONS,
  MOTION,
  SHIPS,
  shipImage,
  shipMotion,
} from "../mods/armadai/frames.js";

const MOD = new URL("../mods/armadai/", import.meta.url);
const exists = (file) => existsSync(new URL(file, MOD));
const sha = (file) =>
  createHash("sha256")
    .update(readFileSync(new URL(file, MOD)))
    .digest("hex");
const STATUSES = Object.keys(SHIPS);

test("each status has one ship image per mode: a file that exists, distinct from the others", () => {
  assert.deepEqual(STATUSES, ["idle", "working", "blocked", "done"]);
  for (const dark of [false, true]) {
    const files = STATUSES.map((s) => shipImage(s, dark));
    for (const f of files) assert.ok(exists(f), f);
    assert.equal(new Set(files).size, 4, `dark=${dark}`);
    assert.equal(new Set(files.map(sha)).size, 4, `dark=${dark}`);
  }
});

test("the light image and the dark image of a status differ in name and in content", () => {
  for (const status of STATUSES) {
    const light = shipImage(status, false);
    const dark = shipImage(status, true);
    assert.ok(light.startsWith("light/") && dark.startsWith("dark/"));
    assert.notEqual(sha(light), sha(dark), status);
  }
});

test("a status with no ship draws none", () => {
  assert.equal(shipImage("unknown", false), null);
  assert.equal(shipImage("constructor", true), null);
});

test("the spark is there while the command runs and gone once it is finished", () => {
  for (const dark of [false, true]) {
    assert.equal(fuseFrames(false, dark).spark, null);
    const lit = fuseFrames(true, dark);
    assert.equal(lit.spark, asset("spark.svg", dark));
    assert.equal(lit.cannon, fuseFrames(false, dark).cannon);
  }
});

test("every file the frames name exists in both modes", () => {
  for (const dark of [false, true]) {
    const files = [
      ...Object.values(ICONS).map((f) => asset(f, dark)),
      fuseFrames(true, dark).cannon,
      fuseFrames(true, dark).spark,
      ...Object.values(chartFrames(dark)),
    ];
    assert.equal(files.length, 3 + 2 + 2);
    for (const f of files) assert.ok(exists(f), f);
  }
  assert.deepEqual(chartFrames(true), {
    chart: "dark/chart.svg",
    mark: "dark/chart-mark.svg",
  });
});

test("each loop period is at least Herdr's minimum of 100 ms", () => {
  assert.deepEqual(Object.keys(ANIM), ["bob", "waves", "spark"]);
  for (const [name, ms] of Object.entries(ANIM))
    assert.ok(ms >= 100, `${name}: ${ms}`);
});

test("only a working ship (pitch, waves) moves; a blocked one is still, its red sail says it", () => {
  assert.deepEqual(MOTION, {
    idle: [],
    working: ["bob", "waves"],
    blocked: [],
    done: [],
  });
  for (const status of STATUSES)
    assert.deepEqual(shipMotion(status), MOTION[status], status);
  assert.deepEqual(shipMotion("unknown"), []);
});
