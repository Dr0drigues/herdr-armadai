import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

function runHook(message) {
  const dir = mkdtempSync(join(tmpdir(), "hook-"));
  try {
    const file = join(dir, "msg");
    writeFileSync(file, `${message}\n`);
    return spawnSync("bash", [".githooks/commit-msg", file], {
      encoding: "utf8",
    }).status;
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const accepted = ["feat: x", "fix: y", "feat(core)!: x", "Merge branch"];
const refused = ["feature: x", "feat x", "feat:x", ""];

for (const message of accepted) {
  test(`accepts "${message}"`, () => assert.equal(runHook(message), 0));
}
for (const message of refused) {
  test(`refuses "${message}"`, () => assert.equal(runHook(message), 1));
}
