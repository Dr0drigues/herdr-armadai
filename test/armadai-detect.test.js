import assert from "node:assert/strict";
import { test } from "node:test";
import {
  binaryReady,
  layerRoot,
  projectRoot,
} from "../mods/armadai/armadai-detect.js";

const MARKER = ".armadai/project.yaml";

/** A fake reader that logs every path; `files` maps path -> text. */
function fakeRead(files) {
  const log = [];
  const read = async (path) => {
    log.push(path);
    return files[path] ?? null;
  };
  return { read, log };
}

/** A fake runner for the armadai binary: logs {args, cwd}. */
function fakeRun(code = 0) {
  const log = [];
  const runArmadai = async (args, cwd) => {
    log.push({ args, cwd });
    return { code, stdout: "armadai 9.9.9\n", stderr: "" };
  };
  return { runArmadai, log };
}

test("a project is found by walking up from the cwd, and the reads are logged", async () => {
  const { read, log } = fakeRead({ [`/h/w/p/${MARKER}`]: "format: 1" });
  const root = await projectRoot("/h/w/p/src/deep", {
    read,
    home: "/h",
    cache: new Map(),
  });
  assert.equal(root, "/h/w/p");
  assert.deepEqual(log, [
    `/h/w/p/src/deep/${MARKER}`,
    `/h/w/p/src/${MARKER}`,
    `/h/w/p/${MARKER}`,
  ]);
});

test("a .armadai that is a link is read like any other (readTextFile follows it)", async () => {
  // The fake answers for the logical path, as the app does for a link: only that path is asked.
  const { read, log } = fakeRead({ [`/h/wt/${MARKER}`]: "format: 1" });
  assert.equal(
    await projectRoot("/h/wt", { read, home: "/h", cache: new Map() }),
    "/h/wt",
  );
  assert.deepEqual(log, [`/h/wt/${MARKER}`]);
});

test("outside any project nothing is found, and the walk stops at home", async () => {
  // A marker above home exists: it must not be reached.
  const { read, log } = fakeRead({ [`/${MARKER}`]: "format: 1" });
  assert.equal(
    await projectRoot("/h/w/p", { read, home: "/h", cache: new Map() }),
    null,
  );
  assert.deepEqual(log, [`/h/w/p/${MARKER}`, `/h/w/${MARKER}`, `/h/${MARKER}`]);
});

test("the walk is bounded to 12 levels above the cwd", async () => {
  const parts = Array.from({ length: 20 }, (_, i) => `d${i}`);
  const deep = `/${parts.join("/")}`;
  const up = (n) => `/${parts.slice(0, parts.length - n).join("/")}`;
  const run = async (n) => {
    const f = fakeRead({ [`${up(n)}/${MARKER}`]: "x" });
    const root = await projectRoot(deep, {
      read: f.read,
      home: "/nowhere",
      cache: new Map(),
    });
    return { root, reads: f.log.length };
  };
  assert.deepEqual(await run(12), { root: up(12), reads: 13 });
  assert.deepEqual(await run(13), { root: null, reads: 13 });
});

test("the answer is cached per cwd, a failing read counts as absent", async () => {
  const log = [];
  const read = async (p) => {
    log.push(p);
    throw new Error("boom");
  };
  const opts = { read, home: "/h", cache: new Map() };
  assert.equal(await projectRoot("/h/p", opts), null);
  const n = log.length;
  assert.equal(await projectRoot("/h/p", opts), null);
  assert.equal(log.length, n);
  await projectRoot("/h/q", opts);
  assert.ok(log.length > n);
});

test("outside a project there is no call at all, the version check included", async () => {
  const { read } = fakeRead({});
  const { runArmadai, log } = fakeRun();
  const root = await layerRoot("/h/w/p", {
    read,
    runArmadai,
    home: "/h",
    cache: new Map(),
    memo: {},
  });
  assert.equal(root, null);
  assert.deepEqual(log, []);
});

test("in a project the version is asked once, in that root, whatever the number of agents", async () => {
  const { read } = fakeRead({
    [`/h/w/p/${MARKER}`]: "x",
    [`/h/w/q/${MARKER}`]: "x",
  });
  const { runArmadai, log } = fakeRun();
  const io = { read, runArmadai, home: "/h", cache: new Map(), memo: {} };
  assert.equal(await layerRoot("/h/w/p/src", io), "/h/w/p");
  assert.equal(await layerRoot("/h/w/p", io), "/h/w/p");
  assert.equal(await layerRoot("/h/w/q", io), "/h/w/q");
  assert.deepEqual(log, [{ args: ["--version"], cwd: "/h/w/p" }]);
});

test("a project without a working binary gives no layer root", async () => {
  const { read } = fakeRead({ [`/h/p/${MARKER}`]: "x" });
  const { runArmadai } = fakeRun(127);
  const io = { read, runArmadai, home: "/h", cache: new Map(), memo: {} };
  assert.equal(await layerRoot("/h/p", io), null);
});

test("a missing binary (the runner rejects) makes the layer not ready, without a throw", async () => {
  const gone = async () => {
    throw new Error("spawn armadai ENOENT");
  };
  assert.equal(await binaryReady("/p", { runArmadai: gone, memo: {} }), false);
});

test("a home written with a trailing slash still stops the walk", async () => {
  const { read, log } = fakeRead({ [`/${MARKER}`]: "x" });
  assert.equal(
    await projectRoot("/h/p", { read, home: "/h/", cache: new Map() }),
    null,
  );
  assert.deepEqual(log, [`/h/p/${MARKER}`, `/h/${MARKER}`]);
});
