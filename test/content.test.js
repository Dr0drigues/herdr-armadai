import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const MOD = new URL("../mods/armadai/", import.meta.url).pathname;

/** Calls found in `text`, with the text that follows the opening parenthesis. */
function calls(text, name) {
  const re = new RegExp(`\\b${name}\\s*\\(`, "g");
  return [...text.matchAll(re)].map((m) => ({
    head: text.slice(m.index, m.index + 80),
    ok: (allowed) =>
      new RegExp(`^${name}\\s*\\(\\s*${allowed}`).test(text.slice(m.index)),
  }));
}

const FORBIDDEN = [
  [/\bfetch\b/, "fetch"],
  [/\bwriteTextFile\b/, "writeTextFile"],
  [/localStorage\.setItem/, "localStorage.setItem"],
  [/sh -c/, "sh -c"],
  [/"-c"/, '"-c"'],
  [/fs\/promises/, "fs/promises"],
  [/\bimport\s*\(/, "dynamic import"],
];

/** @param {Record<string, string>} files name -> text. Returns one line per violation, naming the file. */
export function violations(files) {
  const out = [];
  for (const [name, text] of Object.entries(files)) {
    for (const [re, label] of FORBIDDEN) {
      if (re.test(text)) out.push(`${name}: forbidden ${label}`);
    }
    for (const c of calls(text, "hc")) {
      if (!c.ok('\\[\\s*"(ls|get|read)"'))
        out.push(`${name}: hc verb not in ls|get|read: ${c.head}`);
    }
    for (const c of calls(text, "exec")) {
      if (!c.ok('"(tail|armadai)"'))
        out.push(`${name}: exec command not in tail|armadai: ${c.head}`);
    }
    for (const c of calls(text, "run")) {
      if (!c.ok('"(terminal\\.peek|agent\\.focus)"'))
        out.push(
          `${name}: run command not in terminal.peek|agent.focus: ${c.head}`,
        );
    }
    const hostImport =
      /\bfrom\s*"(herdr|gpui-kit|gpui-shell)"|\bimport\s*"(herdr|gpui-kit|gpui-shell)"/;
    if (hostImport.test(text) && name !== "main.js" && name !== "host.js") {
      out.push(`${name}: imports herdr or gpui-kit`);
    }
    const mayName =
      name.startsWith("armadai-") || name === "main.js" || name === "mod.json";
    if (!mayName && /armadai/i.test(text))
      out.push(`${name}: mentions armadai outside the layer`);
  }
  return out;
}

function readMod() {
  const files = {};
  for (const name of readdirSync(MOD)) {
    if (/\.(js|json|svg)$/.test(name))
      files[name] = readFileSync(join(MOD, name), "utf8");
  }
  return files;
}

test("the mod folder is read and holds the core files", () => {
  const names = Object.keys(readMod());
  for (const n of ["host.js", "agents.js", "metrics.js"])
    assert.ok(names.includes(n), n);
});

test("the mod folder has no violation", () => {
  assert.deepEqual(violations(readMod()), []);
});

const cases = [
  ["agents.js", 'fetch("x");', "agents.js: forbidden fetch"],
  ["agents.js", "writeTextFile(p, t);", "agents.js: forbidden writeTextFile"],
  ["agents.js", 'go(["-c", "x"]);', 'agents.js: forbidden "-c"'],
  [
    "agents.js",
    'hc(["send", "t1", "x"]);',
    'agents.js: hc verb not in ls|get|read: hc(["send", "t1", "x"]);',
  ],
  [
    "agents.js",
    'exec("rm", ["x"]);',
    'agents.js: exec command not in tail|armadai: exec("rm", ["x"]);',
  ],
  [
    "agents.js",
    'run("terminal.kill", {});',
    'agents.js: run command not in terminal.peek|agent.focus: run("terminal.kill", {});',
  ],
  [
    "agents.js",
    'import { x } from "herdr";',
    "agents.js: imports herdr or gpui-kit",
  ],
  [
    "metrics.js",
    'const n = "armadai";',
    "metrics.js: mentions armadai outside the layer",
  ],
];
for (const [name, text, expected] of cases) {
  test(`refuses ${expected}`, () => {
    assert.deepEqual(violations({ [name]: text }), [expected]);
  });
}

test("accepts the allowed calls, and the host import in host.js and main.js", () => {
  const ok =
    'hc(["read", t, "--lines", "40"]); hc(["ls"]); hc(["get", t]); exec("tail", []); exec("armadai", []); run("agent.focus", {});';
  assert.deepEqual(violations({ "armadai-x.js": ok }), []);
  const imp = 'import { a } from "herdr";';
  assert.deepEqual(violations({ "host.js": imp, "main.js": imp }), []);
});
