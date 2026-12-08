// Which `.loop` each state asks for, seen through a real init and render() of main.js on a recording double.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (n) => new URL(`./fixtures/host/${n}.js`, import.meta.url).href;
const STUBS = {
  herdr: stub("herdr"),
  "gpui-kit": stub("gpui-recording"),
  "gpui-base": stub("gpui-recording"),
};
registerHooks({
  resolve: (spec, ctx, next) =>
    spec in STUBS ? { url: STUBS[spec], shortCircuit: true } : next(spec, ctx),
});
const { default: ModView } = await import("../mods/armadai/main.js");

/** The `.loop` properties of one render with these agents and these live commands. */
async function loops(statuses, commands = [], state = "live") {
  globalThis.__loops = [];
  globalThis.__calls = undefined;
  globalThis.__host = {
    home: "/home/u",
    agents: () =>
      statuses.map((status, i) => ({
        address: `a${i}`,
        pane: `p${i}`,
        status,
        program: { key: "other", name: "x" },
        tab_name: `tab${i}`,
      })),
    terminals: () =>
      commands.map((c) => ({
        address: c,
        parent: "a0",
        state,
        labels: {},
      })),
    panes: () => [],
    exec: async () => ({ code: 1, stdout: "" }),
    hc: async () => ({ code: 0, stdout: "screen" }),
    readTextFile: async () => null,
    watchFolder: () => Object.assign(new Promise(() => {}), { cancel() {} }),
  };
  const cx = {
    timer: { every() {} },
    spawn() {},
    notify() {},
  };
  const view = new ModView();
  globalThis.__lastView = view;
  view.init({}, cx);
  globalThis.__loops = [];
  view.render();
  return globalThis.__loops;
}

test("idle, done and unknown ships run no loop", async () => {
  for (const s of ["idle", "done", "unknown"])
    assert.deepEqual(await loops([s]), [], s);
  assert.deepEqual(await loops([]), []);
});

test("a blocked ship is still; a working ship pitches and has waves, no fade", async () => {
  assert.deepEqual(await loops(["blocked"]), []);
  assert.deepEqual(await loops(["working"]), ["top", "left"]);
});

test("each ship asks for its own loops, side by side", async () => {
  assert.deepEqual(await loops(["idle", "working", "blocked", "done"]), [
    "top",
    "left",
  ]);
  assert.deepEqual(await loops(["working", "working"]), [
    "top",
    "left",
    "top",
    "left",
  ]);
});

test("a running command keeps its spark pulsing, whatever the ships do", async () => {
  assert.deepEqual(await loops(["idle"], ["c0"]), ["opacity"]);
});

test("a finished command has no spark, so no loop", async () => {
  assert.deepEqual(await loops(["idle"], ["c0"], "exited"), []);
});

/** The calls of one render of these statuses, in the evaluation order of the view. */
async function calls(statuses, dark = false) {
  await loops(statuses);
  globalThis.__dark = dark;
  globalThis.__calls = [];
  globalThis.__lastView.render();
  const out = globalThis.__calls;
  globalThis.__calls = undefined;
  globalThis.__dark = false;
  return out;
}

const SHIP_W = 36;
const SHIP_H = 24;
const BOB_PX = 2;

test("each status draws its own ship image, in the mode of the appearance", async () => {
  const want = {
    idle: "anchor",
    working: "sail",
    blocked: "flag",
    done: "port",
  };
  for (const dark of [false, true])
    for (const [status, ship] of Object.entries(want)) {
      const files = (await calls([status], dark))
        .filter(([k, f]) => k === "image" && /\/ship-/.test(f))
        .map(([, f]) => f);
      assert.deepEqual(
        files,
        [`mods/armadai/${dark ? "dark" : "light"}/ship-${ship}.svg`],
        `${status} dark=${dark}`,
      );
    }
  assert.deepEqual(
    (await calls(["unknown"])).filter(
      ([k, f]) => k === "image" && /ship-/.test(f),
    ),
    [],
  );
});

test("the waves of a working ship are a strip inside its box, and they slide", async () => {
  const c = await calls(["working"]);
  const at = c.findIndex(([k]) => k === "overflow_hidden");
  assert.ok(at >= 5, "one clipped strip");
  // The strip's chain is evaluated just before its overflow_hidden: absolute, top, left, w, h.
  const strip = Object.fromEntries(
    c.slice(at - 5, at).map(([k, ...v]) => [k, v[0]]),
  );
  assert.deepEqual(Object.keys(strip), ["absolute", "top", "left", "w", "h"]);
  // The hull of the ship ends at 27/32 of the image height; the strip starts under it.
  assert.ok(strip.top >= (27 / 32) * SHIP_H, `top ${strip.top}`);
  assert.ok(strip.top + strip.h <= SHIP_H + BOB_PX, "inside the box height");
  assert.equal(strip.left, 0);
  assert.equal(strip.w, SHIP_W);
  // The tile slides inside the strip and, swinging back and forth, always covers its whole width.
  const slide = c.find(([k, p]) => k === "loop" && p === "left");
  assert.ok(slide, "the waves slide");
  const { from, to } = slide[2];
  assert.ok(Math.abs(from - to) > 0, "the waves move");
  const tile = c.find(([k, f]) => k === "image" && /waves/.test(f));
  assert.ok(tile);
  const tileW = c.slice(c.indexOf(tile)).find(([k]) => k === "w")[1];
  assert.ok(Math.min(from, to) <= 0 && Math.max(from, to) <= 0);
  // The window of the tile seen through the strip holds the wave line (y = 24 of the 32 units of waves.svg).
  const tileTop = c.slice(c.indexOf(tile)).find(([k]) => k === "top")[1];
  const unit = tileW / 32;
  assert.ok(
    -tileTop / unit <= 24 && 24 <= (-tileTop + strip.h) / unit,
    `tile window ${-tileTop / unit}..${(-tileTop + strip.h) / unit}`,
  );
  assert.ok(tileW + Math.min(from, to) >= SHIP_W, "no gap on the right");
  assert.ok(Math.max(from, to) <= 0, "no gap on the left");
});

test("no ship has a reserved lane: widths and indents are the ship box's, working or not", async () => {
  await loops(["working"]);
  globalThis.__calls = [];
  const view = globalThis.__lastView;
  assert.ok(view);
  view.render();
  const calls = globalThis.__calls;
  const widths = new Set(calls.filter(([k]) => k === "w").map(([, v]) => v));
  // 36: the ship box, its picture and the waves strip; 56 was the old lane (waves lane + ship).
  assert.ok(widths.has(36));
  assert.ok(!widths.has(56));
  assert.ok(!calls.some(([k]) => k === "justify_end"));
  // The waves are a strip inside the ship's box, drawn from its top-left corner like the ship.
  assert.deepEqual(calls.filter(([k]) => k === "overflow_hidden").length, 1);
  globalThis.__calls = undefined;
  await loops(["blocked"]);
  globalThis.__calls = [];
  globalThis.__lastView.render();
  assert.deepEqual(
    globalThis.__calls.filter(([k]) => k === "pl"),
    [["pl", 44]],
  );
  assert.ok(
    !globalThis.__calls.some(([k]) => k === "overflow_hidden"),
    "a blocked ship has no waves",
  );
});
