import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const script = resolve(".github/scripts/check-commits.sh");

function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}

// A throwaway repo whose origin/main is the first commit and HEAD adds `subject`.
function run({ subject, baseRef, title = "feat: title" }) {
  const dir = mkdtempSync(join(tmpdir(), "ci-commits-"));
  try {
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "t@example.invalid");
    git(dir, "config", "user.name", "t");
    git(dir, "config", "commit.gpgsign", "false");
    git(dir, "config", "core.hooksPath", "/dev/null");
    git(dir, "commit", "-q", "--allow-empty", "-m", "chore: base");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(dir, "commit", "-q", "--allow-empty", "-m", subject);
    return spawnSync("bash", [script], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        PR_TITLE: title,
        BASE_REF: baseRef,
      },
    }).status;
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("a valid commit passes", () => {
  assert.equal(run({ subject: "feat: x", baseRef: "main" }), 0);
});

test("an invalid commit fails", () => {
  assert.notEqual(run({ subject: "feature: x", baseRef: "main" }), 0);
});

test("an invalid title fails", () => {
  assert.notEqual(
    run({ subject: "feat: x", baseRef: "main", title: "nope" }),
    0,
  );
});

test("a failing git rev-list fails the job", () => {
  assert.notEqual(run({ subject: "feat: x", baseRef: "nope" }), 0);
});
