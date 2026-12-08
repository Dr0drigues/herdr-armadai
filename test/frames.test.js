import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { chartFrames } from "../mods/armadai/armadai-chart.js";
import {
  ANIM,
  asset,
  DRIFT_FULL_MS,
  DRIFT_MAX_PX,
  drift,
  fuseFrames,
  ICONS,
  MOTION,
  SHIPS,
  shipFrames,
  shipMotion,
  TRAIL_MIN_PX,
  trailWidth,
} from "../mods/armadai/frames.js";

const MOD = new URL("../mods/armadai/", import.meta.url);
const exists = (file) => existsSync(new URL(file, MOD));
const sha = (file) =>
  createHash("sha256")
    .update(readFileSync(new URL(file, MOD)))
    .digest("hex");
const STATUSES = Object.keys(SHIPS);

test("each status has two ship images in each mode: files that exist and differ", () => {
  assert.deepEqual(STATUSES, ["idle", "working", "blocked", "done"]);
  for (const status of STATUSES)
    for (const dark of [false, true]) {
      const frames = shipFrames(status, dark);
      assert.equal(frames.length, 2, status);
      for (const f of frames) assert.ok(exists(f), f);
      assert.notEqual(frames[0], frames[1], status);
      assert.notEqual(sha(frames[0]), sha(frames[1]), `${status} dark=${dark}`);
    }
});

test("the 8 ship files of a mode have distinct contents", () => {
  for (const dark of [false, true]) {
    const hashes = STATUSES.flatMap((s) => shipFrames(s, dark)).map(sha);
    assert.equal(hashes.length, 8);
    assert.equal(new Set(hashes).size, 8, `dark=${dark}`);
  }
});

test("the light set and the dark set of a status differ in name and in content", () => {
  for (const status of STATUSES) {
    const light = shipFrames(status, false);
    const dark = shipFrames(status, true);
    for (const i of [0, 1]) {
      assert.notEqual(light[i], dark[i]);
      assert.ok(light[i].startsWith("light/") && dark[i].startsWith("dark/"));
      assert.notEqual(sha(light[i]), sha(dark[i]), `${status} ${i}`);
    }
  }
});

test("a status with no ship draws none", () => {
  assert.equal(shipFrames("unknown", false), null);
  assert.equal(shipFrames("constructor", true), null);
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

test("drift is 0 at the start, grows to its bound and stays there", () => {
  assert.equal(drift(0), 0);
  assert.equal(drift(null), 0);
  assert.equal(drift(-5), 0);
  assert.equal(drift(DRIFT_FULL_MS / 2), DRIFT_MAX_PX / 2);
  assert.equal(drift(DRIFT_FULL_MS), DRIFT_MAX_PX);
  assert.equal(drift(DRIFT_FULL_MS * 2), DRIFT_MAX_PX);
});

test("each loop period is at least Herdr's minimum of 100 ms", () => {
  assert.deepEqual(Object.keys(ANIM), ["fade", "bob", "waves", "spark"]);
  for (const [name, ms] of Object.entries(ANIM))
    assert.ok(ms >= 100, `${name}: ${ms}`);
});

test("the waves show from the first render: at least TRAIL_MIN_PX, then the drift, never wider than the lane allows", () => {
  assert.ok(TRAIL_MIN_PX >= 8 && TRAIL_MIN_PX < DRIFT_MAX_PX);
  assert.equal(trailWidth(0), TRAIL_MIN_PX);
  assert.equal(trailWidth(null), TRAIL_MIN_PX);
  assert.equal(trailWidth(30000), TRAIL_MIN_PX);
  assert.equal(trailWidth(DRIFT_FULL_MS), DRIFT_MAX_PX);
  assert.equal(trailWidth(DRIFT_FULL_MS * 2), DRIFT_MAX_PX);
});

test("only a working ship (fade, bob, waves) and a blocked one (fade) move", () => {
  assert.deepEqual(MOTION, {
    idle: [],
    working: ["fade", "bob", "waves"],
    blocked: ["fade"],
    done: [],
  });
  for (const status of STATUSES)
    assert.deepEqual(shipMotion(status), MOTION[status], status);
  assert.deepEqual(shipMotion("unknown"), []);
});

test("shipBox places each loop only when its motion is in the list", () => {
  const src = readFileSync(new URL("main.js", MOD), "utf8");
  const box = src.slice(src.indexOf("  shipBox("), src.indexOf("  trail("));
  assert.match(box, /shipMotion\(status\)/);
  assert.match(box, /motion\.includes\("bob"\)[\s\S]*\.loop\("top"/);
  assert.match(box, /motion\.includes\("fade"\)[\s\S]*\.loop\("opacity"/);
  assert.equal((box.match(/\.loop\(/g) ?? []).length, 2);
});
