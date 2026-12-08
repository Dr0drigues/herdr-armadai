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
