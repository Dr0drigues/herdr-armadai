import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// `git check-ignore` exits 0 when the path is ignored, 1 when it is not;
// any other code (128 outside a repository) is an error, not an answer.
function status(path) {
  return spawnSync("git", ["check-ignore", "--no-index", "-q", path]).status;
}

const tracked = [
  "mods/armadai/main.js",
  "contract/contract.json",
  "test/fixtures/transcript/basic.jsonl",
  "package-lock.json",
];

for (const path of tracked) {
  test(`${path} is not ignored`, () => assert.equal(status(path), 1));
}
test("node_modules/x is ignored", () =>
  assert.equal(status("node_modules/x"), 0));
