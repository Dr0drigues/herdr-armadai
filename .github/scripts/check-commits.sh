#!/usr/bin/env bash
# Checks the PR title and every commit of origin/$BASE_REF..HEAD with the commit-msg hook.
# Run from the checkout to inspect. Needs PR_TITLE and BASE_REF; RUNNER_TEMP is optional.
set -eu

hook="$(dirname "$0")/../../.githooks/commit-msg"
msg="$(mktemp "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/msg.XXXXXX")"
trap 'rm -f "$msg"' EXIT

check() {
  printf '%s\n' "$1" > "$msg"
  bash "$hook" "$msg"
}

check "$PR_TITLE"
# Computed before the loop: a failure inside the list of a `for` would not stop `set -e`.
shas=$(git rev-list --no-merges "origin/$BASE_REF..HEAD")
for sha in $shas; do
  check "$(git log -1 --format=%s "$sha")"
done
