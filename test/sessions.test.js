import assert from "node:assert/strict";
import { test } from "node:test";
import {
  metricsFor,
  sessionFile,
  sessionFor,
  transcriptPath,
} from "../mods/armadai/sessions.js";

// The shape `hc get <t> --json` returns (hc 0.1.23): foreground is an object, the pid is inside.
const get = (pid) => async () =>
  JSON.stringify({
    pid: 9191, // the root pid is not the foreground one
    foreground: { argv: ["claude"], cwd: "/w/p", name: "claude", pid },
  });
const session = (o) => async () =>
  JSON.stringify({
    pid: 4242,
    sessionId: "abc-123",
    cwd: "/w/p",
    version: "9.9.9",
    ...o,
  });

test("the session is the one of the foreground pid", async () => {
  let asked = null;
  const readSession = async (pid) => {
    asked = pid;
    return session({})();
  };
  assert.deepEqual(await sessionFor("t1", { get: get(4242), readSession }), {
    sessionId: "abc-123",
    cwd: "/w/p",
    version: "9.9.9",
  });
  assert.equal(asked, 4242);
});

test("no session when the foreground pid is missing, unreadable, or not the file pid", async () => {
  const absent = { none: "absent" };
  const ok = session({});
  assert.deepEqual(
    await sessionFor("t1", { get: get(undefined), readSession: ok }),
    absent,
  );
  assert.deepEqual(
    await sessionFor("t1", { get: get("4242"), readSession: ok }),
    absent,
  );
  // A bare integer in `foreground` is not the shape hc returns.
  assert.deepEqual(
    await sessionFor("t1", {
      get: async () => JSON.stringify({ foreground: 4242 }),
      readSession: ok,
    }),
    absent,
  );
  assert.deepEqual(
    await sessionFor("t1", { get: get(4242), readSession: async () => null }),
    absent,
  );
  assert.deepEqual(
    await sessionFor("t1", { get: get(4242), readSession: async () => "{" }),
    absent,
  );
  assert.deepEqual(
    await sessionFor("t1", {
      get: get(4242),
      readSession: session({ pid: 7 }),
    }),
    absent,
  );
  assert.deepEqual(
    await sessionFor("t1", {
      get: get(4242),
      readSession: session({ sessionId: "../x" }),
    }),
    absent,
  );
  assert.deepEqual(
    await sessionFor("t1", { get: async () => "not json", readSession: ok }),
    absent,
  );
});

test("the session file path is built from an integer pid only", () => {
  assert.equal(
    sessionFile("/h/.claude", 4242),
    "/h/.claude/sessions/4242.json",
  );
  for (const bad of ["../x", "1", 0, -3, 1.5, null])
    assert.throws(() => sessionFile("/h/.claude", bad), /not a pid/);
});

test("the transcript path replaces every slash and dot of the cwd with a dash", () => {
  assert.equal(
    transcriptPath("/h/.claude", "/w/my.proj/sub", "abc-123"),
    "/h/.claude/projects/-w-my-proj-sub/abc-123.jsonl",
  );
});

test("metrics come from the tail of the transcript of the session", async () => {
  let path = null;
  const tail = async (p) => {
    path = p;
    return `${JSON.stringify({
      type: "assistant",
      message: { model: "model-b", usage: { input_tokens: 5 } },
    })}\n`;
  };
  const r = await metricsFor("t1", {
    get: get(4242),
    readSession: session({}),
    tail,
    configDir: "/h/.claude",
  });
  assert.equal(path, "/h/.claude/projects/-w-p/abc-123.jsonl");
  assert.equal(r.model, "model-b");
  assert.equal(r.input, 5);
  assert.equal(r.version, "9.9.9");
});

test("no tail output means absent, and no tail is read without a session", async () => {
  let called = false;
  const tail = async () => {
    called = true;
    return null;
  };
  const io = { readSession: session({}), tail, configDir: "/h/.claude" };
  assert.deepEqual(await metricsFor("t1", { ...io, get: get(4242) }), {
    none: "absent",
  });
  called = false;
  assert.deepEqual(await metricsFor("t1", { ...io, get: get(undefined) }), {
    none: "absent",
  });
  assert.equal(called, false);
});
