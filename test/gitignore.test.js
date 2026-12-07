import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// `git check-ignore` exits 0 when the path is ignored, 1 when it is not.
function ignored(path) {
  return (
    spawnSync("git", ["check-ignore", "--no-index", "-q", path]).status === 0
  );
}

const tracked = [
  "mods/armadai/main.js",
  "contract/contract.json",
  "test/fixtures/transcript/basic.jsonl",
  "package-lock.json",
];

for (const path of tracked) {
  test(`${path} is not ignored`, () => assert.equal(ignored(path), false));
}
test("node_modules/x is ignored", () =>
  assert.equal(ignored("node_modules/x"), true));
