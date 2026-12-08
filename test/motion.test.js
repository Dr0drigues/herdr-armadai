// Which pose each state takes at each refresh (and that no `.loop` is asked), seen through a real init and render() of main.js on a recording double.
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

test("no render ever asks for a .loop: the only motion is a pose that changes at each 3 s refresh", async () => {
  for (const [statuses, commands] of [
    [["idle", "working", "blocked", "done", "unknown"], ["c0"]],
    [["working", "working"], []],
  ]) {
    assert.deepEqual(await loops(statuses, commands), []);
    const view = globalThis.__lastView;
    for (let i = 0; i < 3; i++) {
      view.refresh({ spawn() {}, notify() {} });
      globalThis.__loops = [];
      view.render();
      assert.deepEqual(globalThis.__loops, []);
    }
  }
});

/** The `top` and `left` a render sets on the first image whose file matches, and whether it is drawn. */
function placeOf(c, re) {
  const at = c.findIndex(([k, f]) => k === "image" && re.test(f));
  if (at < 0) return null;
  const rest = c.slice(at);
  return {
    top: rest.find(([k]) => k === "top")[1],
    left: rest.find(([k]) => k === "left")[1],
  };
}

/** The calls of a render after each of `n` refreshes, the first render being before any refresh. */
async function poses(statuses, n, commands = [], state = "live") {
  await loops(statuses, commands, state);
  const view = globalThis.__lastView;
  const out = [];
  for (let i = 0; i <= n; i++) {
    if (i > 0) view.refresh({ spawn() {}, notify() {} });
    globalThis.__calls = [];
    view.render();
    out.push(globalThis.__calls);
  }
  globalThis.__calls = undefined;
  return out;
}

test("a working ship's hull and waves take another position at each refresh, and come back", async () => {
  const [a, b, c] = await poses(["working"], 2);
  const hull = (x) => placeOf(x, /ship-sail/).top;
  const waves = (x) => placeOf(x, /waves/).left;
  assert.deepEqual([hull(a), hull(b), hull(c)], [0, BOB_PX, 0]);
  assert.deepEqual([waves(a), waves(b), waves(c)], [0, -16, 0]);
});

test("idle, blocked and done ships do not change between refreshes", async () => {
  const [a, b] = await poses(["idle", "blocked", "done"], 1);
  // The calls hold the click closures, which differ by reference: compare their names and values only.
  const plain = (x) =>
    x
      .filter(([k]) => k !== "child")
      .map(([k, ...v]) => [
        k,
        ...v.filter((y) => typeof y !== "function" && typeof y !== "object"),
      ]);
  assert.deepEqual(plain(b), plain(a));
  for (const re of [/ship-anchor/, /ship-flag/, /ship-port/]) {
    assert.deepEqual(placeOf(a, re), { top: 0, left: 0 }, String(re));
    assert.deepEqual(placeOf(b, re), { top: 0, left: 0 }, String(re));
  }
  assert.equal(placeOf(a, /waves/), null);
});

test("the spark of a running command alternates; a finished command never has one", async () => {
  const runs = await poses(["idle"], 3, ["c0"]);
  assert.deepEqual(
    runs.map((x) => placeOf(x, /spark/) !== null),
    [false, true, false, true],
  );
  const done = await poses(["idle"], 3, ["c0"], "exited");
  assert.deepEqual(
    done.map((x) => placeOf(x, /spark/) !== null),
    [false, false, false, false],
  );
});

test("a watch event that fires does not move a pose: only the 3 s refresh does", async () => {
  await loops(["working"], ["c0"]);
  const view = globalThis.__lastView;
  const pose = () => {
    globalThis.__calls = [];
    view.render();
    const c = globalThis.__calls;
    globalThis.__calls = undefined;
    return [
      placeOf(c, /ship-sail/).top,
      placeOf(c, /waves/).left,
      placeOf(c, /spark/) !== null,
    ];
  };
  const before = pose();
  // A watch that resolves once (the state folder changed), then stays pending; the task is run to its end.
  let fired = false;
  globalThis.__host.watchFolder = () => {
    const delivered = fired ? new Promise(() => {}) : Promise.resolve();
    fired = true;
    return Object.assign(delivered, { cancel() {} });
  };
  const tasks = [];
  const cx = {
    timer: { every() {} },
    spawn: (f) => tasks.push(f(cx).catch(() => {})),
    notify() {},
  };
  // init left a layer cycle marked as running: free it so the watch event really starts one.
  view.layerBusy = false;
  view.armWatch("/root", cx);
  await Promise.all(tasks);
  assert.ok(fired, "the watch event was delivered");
  assert.deepEqual(pose(), before);
  view.refresh({ spawn() {}, notify() {} });
  assert.notDeepEqual(pose(), before, "the refresh does move it");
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

test("the waves of a working ship are a strip inside its box, and they shift", async () => {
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
  // The tile is shifted at each refresh and, at both of its positions, covers the whole width of the strip.
  const [rest, shifted] = (await poses(["working"], 1)).map(
    (x) => placeOf(x, /waves/).left,
  );
  const from = shifted;
  const to = rest;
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
