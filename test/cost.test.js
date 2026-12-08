// A one-minute cost bench of the refresh cycles (M4.4d). main.js runs in node against a stub host, on a
// virtual clock; the bench counts what each cycle asks of the host. Everything is invented: the transcript
// is generated text, no real conversation is read.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (n) => new URL(`./fixtures/host/${n}.js`, import.meta.url).href;
const STUBS = {
  herdr: stub("herdr"),
  "gpui-kit": stub("gpui"),
  "gpui-base": stub("gpui"),
};
registerHooks({
  resolve: (spec, ctx, next) =>
    spec in STUBS ? { url: STUBS[spec], shortCircuit: true } : next(spec, ctx),
});
const { default: ModView } = await import("../mods/armadai/main.js");

const MINUTE = 60000;
const ROOT = "/work/proj";
const HOME = "/home/u";
const TRANSCRIPT_BYTES = 4 * 1024 * 1024;

/** Generated JSON lines, `bytes` long at least, ending with one assistant line that carries usage. */
function transcript(bytes) {
  const filler = `${JSON.stringify({ type: "user", note: "x".repeat(200) })}\n`;
  const usage = {
    input_tokens: 1,
    output_tokens: 2,
    cache_read_input_tokens: 3,
    cache_creation_input_tokens: 4,
  };
  const last = `${JSON.stringify({ type: "assistant", message: { model: "m", usage } })}\n`;
  return filler.repeat(Math.ceil(bytes / filler.length)) + last;
}

/**
 * Plays `ms` of virtual time. 10 trial agents (5 working), 2 of them Claude Code with a 4 MiB transcript,
 * 2 commands, one ArmadAI root. Returns the counters.
 * @param {{ms?: number, selfWrite?: boolean, events?: number[]}} o `selfWrite`: `flow status` changes the
 *   watched folder; `events`: virtual times (ms) at which something else changes it.
 */
async function bench({ ms = MINUTE, selfWrite = false, events = [] } = {}) {
  const n = {
    exec: {},
    hc: {},
    tailBytes: 0,
    readTextFile: 0,
    notify: 0,
    watchArmed: 0,
  };
  const bump = (o, k) => {
    o[k] = (o[k] ?? 0) + 1;
  };
  const rows = [];
  for (let i = 0; i < 10; i++)
    rows.push({
      address: `a${i}`,
      pane: `p${i}`,
      status: i < 5 ? "working" : "idle",
      program: { key: i < 2 ? "claude" : "other", name: "x" },
      tab_name: `tab${i}`,
    });
  const text = transcript(TRANSCRIPT_BYTES);
  let wake = null;
  let over = false;
  const realNow = Date.now;
  let clock = 1_000_000;
  Date.now = () => clock;
  globalThis.__host = {
    home: HOME,
    agents: () => rows,
    terminals: () => [
      { address: "c0", parent: "a0", state: "live", labels: {} },
      { address: "c1", parent: "a1", state: "live", labels: {} },
    ],
    panes: () => rows.map((r) => ({ pane: r.pane, cwd: ROOT })),
    exec: async (cmd, args) => {
      bump(n.exec, cmd === "armadai" ? `armadai ${args[0]}` : cmd);
      if (cmd === "tail") {
        n.tailBytes += text.length;
        return { code: 0, stdout: text };
      }
      if (args[0] === "flow") {
        // The state folder changes after the cycle that asked for it, as a file system event does.
        if (selfWrite && wake && !over) setImmediate(wake);
        const doc = {
          schema: "armadai.flow-status/1",
          session: null,
          runs: [],
        };
        return { code: 0, stdout: JSON.stringify(doc) };
      }
      return { code: 0, stdout: "armadai 1" };
    },
    hc: async (args) => {
      bump(n.hc, args[0]);
      if (args[0] === "get") {
        const pid = 7 + Number(args[1].slice(1));
        return { code: 0, stdout: JSON.stringify({ foreground: { pid } }) };
      }
      return { code: 0, stdout: "screen" };
    },
    readTextFile: async (path) => {
      n.readTextFile++;
      if (path === `${ROOT}/.armadai/project.yaml`) return "x";
      const m = path.match(/sessions\/(\d+)\.json$/);
      if (!m) return null;
      const pid = Number(m[1]);
      return JSON.stringify({
        pid,
        sessionId: `s${pid}`,
        cwd: ROOT,
        version: "1",
      });
    },
    watchFolder: () => {
      n.watchArmed++;
      let cancelled = false;
      const p = new Promise((res) => {
        wake = () => !cancelled && res();
      });
      p.cancel = () => {
        cancelled = true;
      };
      return p;
    },
  };
  const timers = [];
  const cx = {
    timer: { every: (period, f) => timers.push({ period, f }) },
    spawn: (f) => {
      f(cx);
    },
    notify: () => {
      n.notify++;
    },
  };
  // A watch task never ends on its own, so a cycle is let to run for a fixed number of turns of the loop.
  const settle = async () => {
    for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
  };
  const view = new ModView();
  const cpu = process.cpuUsage();
  view.init({}, cx);
  await settle();
  for (let t = 500; t < ms; t += 500) {
    clock += 500;
    for (const { period, f } of timers)
      if (t % period === 0) {
        f(cx);
        await settle();
      }
    if (events.includes(t)) {
      wake?.();
      await settle();
    }
  }
  over = true;
  Date.now = realNow;
  const used = process.cpuUsage(cpu);
  n.cpuMs = Math.round((used.user + used.system) / 1000);
  return n;
}

test("bench: one minute of the trial montage", async () => {
  const n = await bench();
  console.log("COST BENCH 60 s", JSON.stringify(n));
  assert.equal(n.exec["armadai flow"], 20); // one `flow status` per 3 s cycle
  assert.equal(n.exec.tail, 12); // one transcript read per Claude Code agent per 10 s
  assert.equal(n.hc.get, 12);
  assert.equal(n.watchArmed, 1);
});

test("a watch that fires on the cycle's own write does not keep the cycle running", async () => {
  const n = await bench({ selfWrite: true });
  console.log("COST BENCH self-writing", JSON.stringify(n));
  assert.equal(n.exec["armadai flow"], 20);
});

test("a change of the folder by something else, well after a cycle, starts one cycle", async () => {
  const n = await bench({ events: [4500] });
  assert.equal(n.exec["armadai flow"], 21);
});
