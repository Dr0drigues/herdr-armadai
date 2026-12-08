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
        state: "live",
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

test("a blocked ship fades only; a working ship pitches, fades and has waves", async () => {
  assert.deepEqual(await loops(["blocked"]), ["opacity"]);
  assert.deepEqual(await loops(["working"]), ["left", "top", "opacity"]);
});

test("each ship asks for its own loops, side by side", async () => {
  assert.deepEqual(await loops(["idle", "working", "blocked", "done"]), [
    "left",
    "top",
    "opacity",
    "opacity",
  ]);
});

test("a running command keeps its spark pulsing, whatever the ships do", async () => {
  assert.deepEqual(await loops(["idle"], ["c0"]), ["opacity"]);
});

test("a finished command has no spark, so no loop", async () => {
  assert.deepEqual(await loops(["idle"], ["c0"], "exited"), []);
});
