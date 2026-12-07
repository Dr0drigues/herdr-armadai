import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readTail } from "../mods/armadai/transcript.js";

const fixture = (n) =>
  readFileSync(
    new URL(`./fixtures/transcript/${n}.jsonl`, import.meta.url),
    "utf8",
  );

test("counters, model and cost come from the last assistant line and the last cost-state line", () => {
  assert.deepEqual(readTail(fixture("basic")), {
    model: "model-b",
    input: 101,
    output: 202,
    cacheRead: 303,
    cacheCreate: 404,
    context: 808,
    costUSD: 1.25,
    version: "9.9.9",
    recognised: true,
  });
});

test("no cost-state line in the window: the cost is null", () => {
  const r = readTail(fixture("cost-outside-window"));
  assert.equal(r.costUSD, null);
  assert.equal(r.recognised, true);
});

test("a renamed usage key: not recognised, the version is read, no number is invented", () => {
  assert.deepEqual(readTail(fixture("renamed-usage")), {
    model: null,
    input: null,
    output: null,
    cacheRead: null,
    cacheCreate: null,
    context: null,
    costUSD: null,
    version: "9.9.9",
    recognised: false,
  });
});

test("a value of the wrong type becomes null and the others stay", () => {
  const r = readTail(fixture("wrong-types"));
  assert.equal(r.input, null);
  assert.equal(r.context, null);
  assert.equal(r.output, 202);
  assert.equal(r.cacheRead, 303);
  assert.equal(r.cacheCreate, 404);
  assert.equal(r.recognised, true);
});

test("the partial first line is dropped and the next line is read", () => {
  const r = readTail(fixture("partial-first-line"));
  assert.equal(r.input, 101);
  assert.equal(r.recognised, true);
});

test("an empty window is not recognised", () => {
  assert.equal(readTail("").recognised, false);
});

// The cost-state line of the fixture carries an invented `text` key as bait (the real key is
// `totalCostUSD`): a reader that took the cost from `text` would be caught.
test("no text of the conversation reaches the output, even when the line carries one", () => {
  assert.deepEqual(readTail(fixture("with-content")), {
    model: null,
    input: 15,
    output: 26,
    cacheRead: 37,
    cacheCreate: 48,
    context: 100,
    costUSD: null,
    version: "9.9.9",
    recognised: true,
  });
});
