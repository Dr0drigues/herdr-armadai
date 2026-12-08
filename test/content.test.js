import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { svgViolations } from "./svg-rules.js";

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

const EXEC_TAIL = /\bexec\("tail", \["-c", "4194304", [A-Za-z_]\w*\]\)/g;

// The forms main.js uses to hand its effects to the ArmadAI layer, gathered in one object; only the
// layer modules call them. Each appears exactly once in main.js and nowhere else.
const EXEC_ARMADAI =
  /\brunArmadai: \(args, cwd\) => exec\("armadai", args, \{ cwd \}\),?/g;
const READ_PATH = /\bread: \(path\) => readTextFile\(path\),?/g;

const READ_SESSION =
  /\breadTextFile\(sessionFile\(configDir, [A-Za-z_]\w*\)\)/g;

const FORBIDDEN = [
  [/\bfetch\b/, "fetch"],
  [/\bwriteTextFile\b/, "writeTextFile"],
  [/\blocalStorage\b/, "localStorage"],
  [/\beval\b/, "eval"],
  [/\bFunction\b/, "Function"],
  [/\bglobalThis\b/, "globalThis"],
  [/\bconstructor\b/, "constructor"],
  [/\bself\b/, "self"],
  [/sh -c/, "sh -c"],
  [/"-c"/, '"-c"'],
  [/fs\/promises/, "fs/promises"],
  [/\bimport\s*\(/, "dynamic import"],
];

/** In main.js, each exec, hc and openOverlay call sits in a function that first returns when checking() is true. */
function guardViolations(name, source) {
  // Comments are blanked (same length), so a guard quoted in a comment does not count.
  const text = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) =>
    c.replace(/[^\n]/g, " "),
  );
  const header = /^(?: {2})?(?:async )?(?:function )?\w+\([^)]*\)\s*\{$/gm;
  const starts = [0, ...[...text.matchAll(header)].map((m) => m.index)];
  const out = [];
  starts.forEach((start, i) => {
    const chunk = text.slice(start, starts[i + 1] ?? text.length);
    for (const m of chunk.matchAll(
      /\b(hc|openOverlay|exec|readTextFile|watchFolder)\s*\(/g,
    )) {
      if (!/if \(checking\(\)\) return/.test(chunk.slice(0, m.index)))
        out.push(
          `${name}: ${m[1]} call not behind checking(): ${chunk.slice(m.index, m.index + 40)}`,
        );
    }
  });
  // A function that calls loadClaude first returns on checking(), then on a hidden window.
  starts.forEach((start, i) => {
    const chunk = text.slice(start, starts[i + 1] ?? text.length);
    for (const m of chunk.matchAll(/(?<!async )\bloadClaude\s*\(/g)) {
      const before = chunk.slice(0, m.index);
      if (
        !/if \(checking\(\)\) return/.test(before) ||
        !/if \(window\(\)\?\.visible === false\) return/.test(before)
      )
        out.push(
          `${name}: loadClaude call not behind checking() and a visible window: ${chunk.slice(m.index, m.index + 40)}`,
        );
    }
  });
  return out;
}

/** The texts the pirate theme owns (Q12): they are written in labels.js and nowhere else. */
export const THEMED_TEXTS = [
  "Fleet",
  "at anchor",
  "under sail",
  "flag up",
  "needs you",
  "in port",
  "Chart",
  "Cannons",
  "fuse lit",
  "fuse out",
  "Hold",
  "context",
  "loot",
];

/** Names of other works and of the reference mod: none may appear (criterion 19, list validated as is). */
export const FORBIDDEN_NAMES = [
  "herdr-middle-earth",
  "middle-earth",
  "middle earth",
  "joaovitorwoliveira",
  "tolkien",
  "hobbit",
  "mordor",
  "gandalf",
  "frodo",
  "sauron",
  "lotr",
  "pirates of the caribbean",
  "jack sparrow",
  "black pearl",
  "davy jones",
  "barbossa",
  "one piece",
  "luffy",
  "straw hat",
  "monkey island",
  "guybrush",
  "lechuck",
  "sea of thieves",
  "captain hook",
  "peter pan",
  "assassin's creed",
  "black sails",
];

/** Comments blanked (same length). shortcut: a `//` inside a string blanks the rest of its line; fine for these files. */
const blankComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) =>
    c.replace(/[^\n]/g, " "),
  );

/** String literals of a source (single, double, backtick); a `${}` with its own backtick is not followed. */
const stringLiterals = (code) =>
  code.match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ??
  [];

/** The mod's own modules: frames.js and armadai-chart.js stay pure (no clock, only mod imports). */
const PURE_FILES = ["frames.js", "armadai-chart.js"];

/** Timers (criterion 15), themed texts (criterion 20) and the purity of the two drawing modules. */
export function themeViolations(name, raw) {
  const out = [];
  const code = blankComments(raw);
  const timers = name === "main.js" ? code.replace(TIMER_FORM, "") : code;
  for (const api of ["setInterval", "setTimeout"])
    if (new RegExp(`\\b${api}\\b`).test(code))
      out.push(`${name}: forbidden ${api}`);
  // Exactly the two refresh timers at most: a third one, even of the same form, could advance a pose between refreshes.
  const twice =
    name === "main.js" &&
    ["REFRESH_MS", "CLAUDE_MS"].some(
      (k) => code.split(`cx.timer.every(${k},`).length > 2,
    );
  if (/\btimer\b/.test(timers) || twice)
    out.push(
      `${name}: timer other than cx.timer.every(REFRESH_MS, or cx.timer.every(CLAUDE_MS, in main.js`,
    );
  if (name.endsWith(".js")) {
    // Images are full-color (`image()`); `svg()` tints them with one color (M4.1, B).
    if (/\bsvg\s*\(/.test(code)) out.push(`${name}: svg() call, use image()`);
    // No continuous animation: any `.loop` makes Herdr redraw the whole window (measured, M4.5 trial).
    if (/\.loop\s*\(/.test(code))
      out.push(`${name}: .loop( is forbidden, a pose changes at each refresh`);
    for (const m of code.matchAll(/\.(spin|transition|frames)\s*\(/g))
      out.push(`${name}: animation .${m[1]}(, no native animation`);
  }
  if (PURE_FILES.includes(name)) {
    if (/\b(?:Date|performance)\b/.test(code))
      out.push(`${name}: reads the clock`);
    for (const m of code.matchAll(
      /\b(?:import|export)\b[^;]*?\bfrom\s*"([^"]*)"|\bimport\s*"([^"]*)"/g,
    )) {
      const from = m[1] ?? m[2];
      if (!from.startsWith("./")) out.push(`${name}: imports ${from}`);
    }
  }
  if (name !== "labels.js" && !name.endsWith(".svg"))
    for (const lit of stringLiterals(code))
      for (const t of THEMED_TEXTS)
        if (new RegExp(`(?<!\\w)${t}(?!\\w)`).test(lit))
          out.push(`${name}: themed text "${t}" outside labels.js`);
  return out;
}

/** One line per forbidden name in any file, README and CHANGELOG included, case ignored. */
export function nameListViolations(files) {
  return Object.entries(files).flatMap(([name, text]) =>
    FORBIDDEN_NAMES.filter((n) => text.toLowerCase().includes(n)).map(
      (n) => `${name}: forbidden name "${n}"`,
    ),
  );
}

const TIMER_FORM = /\bcx\.timer\.every\((?:REFRESH_MS|CLAUDE_MS),/g;

/** @param {Record<string, string>} files name -> text. Returns one line per violation, naming the file. */
export function violations(files) {
  const out = [];
  for (const [name, raw] of Object.entries(files)) {
    // The one exec form, in main.js only: read the tail of a transcript. It is removed from the text
    // first, so every other rule (including no "-c") applies to what is left. checking() still guards it.
    const text =
      name === "main.js"
        ? raw
            .replace(EXEC_TAIL, "")
            .replace(EXEC_ARMADAI, "")
            .replace(READ_PATH, "")
        : raw;
    if (name.endsWith(".svg")) out.push(...svgViolations(name, raw));
    out.push(...themeViolations(name, raw));
    for (const [re, label] of FORBIDDEN) {
      if (re.test(text)) out.push(`${name}: forbidden ${label}`);
    }
    // Import and export lists name the host functions without using them; everything else is checked.
    const body = text.replace(
      /\b(?:import|export)\s*\{[^}]*\}\s*from\s*"[^"]*";?/g,
      "",
    );
    // No `as` in any import or export list, and no re-export outside host.js.
    if (
      /\b(?:import|export)\s*(?:\{[^}]*\bas\b[^}]*\}|\*\s*as\b)/.test(text) ||
      (name !== "host.js" &&
        /\bexport\s*(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s*from\b/.test(text))
    )
      out.push(`${name}: renamed import or export, or a re-export`);
    for (const word of ["hc", "exec", "run", "watchFolder"]) {
      if (new RegExp(`\\b${word}\\b(?!\\s*\\()`).test(body))
        out.push(`${name}: ${word} used other than as a direct call`);
    }
    // readTextFile is open for one source, in main.js only: the session file of a pid.
    const reads = name === "main.js" ? body.replace(READ_SESSION, "") : body;
    if (/\breadTextFile\b/.test(reads))
      out.push(`${name}: forbidden readTextFile`);
    for (const c of calls(text, "hc")) {
      if (!c.ok('\\[\\s*"(ls|get|read)"'))
        out.push(`${name}: hc verb not in ls|get|read: ${c.head}`);
    }
    // The layer's two effects belong to the layer and main.js (which hands them over).
    if (name !== "main.js" && !name.startsWith("armadai-")) {
      if (/\brunArmadai\b/.test(body))
        out.push(`${name}: runArmadai outside the layer`);
      if (/\.\s*read\b/.test(body))
        out.push(`${name}: member read outside the layer`);
      if (/(?<![.\w])read\s*\(/.test(body))
        out.push(`${name}: read call outside the layer`);
    }
    // watchFolder is open for one form, in main.js only: the state folder of a project root.
    for (const c of calls(text, "watchFolder")) {
      if (name !== "main.js" || !c.ok("stateFolder\\([A-Za-z_]\\w*\\)\\)"))
        out.push(
          `${name}: watchFolder not watchFolder(stateFolder(<ident>)): ${c.head}`,
        );
    }
    // Any exec left after the exact tail form was removed is refused.
    if (/\bexec\s*\(/.test(body)) out.push(`${name}: forbidden exec`);
    for (const c of calls(text, "run")) {
      if (!c.ok('"(terminal\\.peek|agent\\.focus)"'))
        out.push(
          `${name}: run command not in terminal.peek|agent.focus: ${c.head}`,
        );
    }
    // main.js never reads through a `read` of its own: the one read is inside the removed form.
    if (name === "main.js" && /\bread\s*\(/.test(body))
      out.push("main.js: forbidden read( call");
    // Nor a `read` taken out of an object to be called under another name, or kept as a value.
    if (
      name === "main.js" &&
      /\.\s*read\b|\{[^{}]*\bread\b[^{}]*\}\s*=[^=]/.test(body)
    )
      out.push("main.js: read taken out of an object");
    if (name === "main.js") out.push(...guardViolations(name, raw));
    const hostImport =
      /\bfrom\s*"(herdr|gpui-kit|gpui-base|gpui-shell)"|\bimport\s*"(herdr|gpui-kit|gpui-base|gpui-shell)"/;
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

/** Each effect form is in main.js exactly once and in no other file: zero or two is refused, by name. */
export function formViolations(files) {
  const out = [];
  for (const [name, raw] of Object.entries(files)) {
    for (const [label, re] of [
      ["runArmadai", EXEC_ARMADAI],
      ["read", READ_PATH],
    ]) {
      const n = (raw.match(re) ?? []).length;
      if (name === "main.js" && n !== 1)
        out.push(`main.js: the ${label} form appears ${n} times, expected 1`);
      if (name !== "main.js" && n > 0)
        out.push(`${name}: the ${label} form outside main.js`);
    }
  }
  return out;
}

const THEME_DIRS = ["light", "dark"];
const SVG_NAME = /^[^.].*\.svg$/;

/**
 * One line per entry that is not allowed: nothing is skipped in silence. A root entry is a plain
 * .js, .json or .svg file, or a real `light` or `dark` folder (`dir`, false for a link) of plain
 * .svg files (`children`); the two folders hold the same file names.
 */
export function entryViolations(entries) {
  const plain = (e, re) => e.file && re.test(e.name);
  const out = [];
  const names = {};
  for (const e of entries) {
    if (e.dir && THEME_DIRS.includes(e.name)) {
      names[e.name] = [];
      for (const c of e.children ?? []) {
        if (plain(c, SVG_NAME)) names[e.name].push(c.name);
        else out.push(`${e.name}/${c.name}: not a plain .svg file`);
      }
    } else if (!plain(e, /^[^.].*\.(js|json|svg)$/))
      out.push(`${e.name}: not a plain .js, .json or .svg file`);
  }
  for (const dir of THEME_DIRS) {
    const other = THEME_DIRS.find((d) => d !== dir);
    for (const n of names[dir] ?? [])
      if (!names[other]?.includes(n)) out.push(`${dir}/${n}: no ${other}/${n}`);
  }
  return out;
}

function readEntries(root = MOD) {
  return readdirSync(root, { withFileTypes: true }).map((d) => ({
    name: d.name,
    file: d.isFile(),
    dir: d.isDirectory(),
    // Only light/ and dark/ are descended into; any other folder is refused by name.
    ...(d.isDirectory() && THEME_DIRS.includes(d.name)
      ? { children: readEntries(join(root, d.name)) }
      : {}),
  }));
}

function readMod(root = MOD) {
  const files = {};
  for (const e of readEntries(root)) {
    if (e.dir && THEME_DIRS.includes(e.name)) {
      for (const c of e.children)
        if (c.file && SVG_NAME.test(c.name))
          files[`${e.name}/${c.name}`] = readFileSync(
            join(root, e.name, c.name),
            "utf8",
          );
    } else if (entryViolations([e]).length === 0)
      files[e.name] = readFileSync(join(root, e.name), "utf8");
  }
  return files;
}

test("every entry of the mod folder is a plain file the checks read", () => {
  assert.deepEqual(entryViolations(readEntries()), []);
});

test("the real mod has at least one image in light/ and in dark/", () => {
  for (const dir of THEME_DIRS)
    assert.ok(
      readEntries()
        .find((e) => e.name === dir)
        ?.children?.some((c) => c.file),
      `${dir}/ holds no image`,
    );
});

test("entries other than plain .js, .json or .svg files are refused", () => {
  const entries = [
    { name: "ok.js", file: true },
    { name: "mod.json", file: true },
    { name: "icon.svg", file: true },
    { name: "extra.mjs", file: true },
    { name: "lib", file: false },
    { name: "linked.js", file: false },
    { name: ".hidden.js", file: true },
    { name: "notes.txt", file: true },
  ];
  assert.deepEqual(entryViolations(entries), [
    "extra.mjs: not a plain .js, .json or .svg file",
    "lib: not a plain .js, .json or .svg file",
    "linked.js: not a plain .js, .json or .svg file",
    ".hidden.js: not a plain .js, .json or .svg file",
    "notes.txt: not a plain .js, .json or .svg file",
  ]);
});

const TRIVIAL =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><title>Ship at anchor</title><rect width="2" height="2"/></svg>';
const file = (name) => ({ name, file: true });
const folder = (name, children) => ({ name, dir: true, children });
const NOT_SVG = "not a plain .svg file";

test("light/ and dark/ with the same plain .svg names are accepted", () => {
  const entries = [
    file("main.js"),
    folder("light", [file("a.svg"), file("b.svg")]),
    folder("dark", [file("b.svg"), file("a.svg")]),
  ];
  assert.deepEqual(entryViolations(entries), []);
});

test("a third folder, a link as light/, and any other root folder are refused by name", () => {
  assert.deepEqual(
    entryViolations([
      folder("extra", [file("a.svg")]),
      { name: "light", file: false, dir: false },
      folder("dark", []),
    ]),
    [
      "extra: not a plain .js, .json or .svg file",
      "light: not a plain .js, .json or .svg file",
    ],
  );
});

test("inside light/ and dark/, only plain visible .svg files are accepted", () => {
  const bad = [
    file("x.js"),
    file("y.png"),
    folder("sub", []),
    file(".hidden.svg"),
    { name: "link.svg", file: false },
  ];
  for (const dir of ["light", "dark"])
    assert.deepEqual(
      entryViolations([folder(dir, bad)]),
      bad.map((c) => `${dir}/${c.name}: ${NOT_SVG}`),
      dir,
    );
});

test("a name in light/ without its dark/ pair, or the other way, is named", () => {
  assert.deepEqual(
    entryViolations([
      folder("light", [file("ship-sail.svg"), file("both.svg")]),
      folder("dark", [file("both.svg"), file("flag.svg")]),
    ]),
    [
      "light/ship-sail.svg: no dark/ship-sail.svg",
      "dark/flag.svg: no light/flag.svg",
    ],
  );
  assert.deepEqual(entryViolations([folder("light", [file("a.svg")])]), [
    "light/a.svg: no dark/a.svg",
  ]);
});

/** Builds a mod folder from `{ "light/a.svg": text }` in a throw-away folder and hands its path to `run`. */
function withMod(files, run) {
  const root = mkdtempSync(join(tmpdir(), "herdr-armadai-entries-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("the light/ and dark/ folders are read, their files under light/<f> and dark/<f>", () => {
  withMod(
    { "main.js": "", "light/a.svg": TRIVIAL, "dark/a.svg": `${TRIVIAL}\n` },
    (root) => {
      assert.deepEqual(entryViolations(readEntries(root)), []);
      assert.deepEqual(Object.keys(readMod(root)).sort(), [
        "dark/a.svg",
        "light/a.svg",
        "main.js",
      ]);
      assert.equal(readMod(root)["dark/a.svg"], `${TRIVIAL}\n`);
    },
  );
});

test("a real link as light/, a .png in dark/ and an extra folder are refused and not read", () => {
  withMod(
    {
      "real/a.svg": TRIVIAL,
      "dark/a.svg": TRIVIAL,
      "dark/b.png": "x",
      "extra/a.svg": TRIVIAL,
    },
    (root) => {
      symlinkSync(join(root, "real"), join(root, "light"));
      assert.deepEqual(entryViolations(readEntries(root)).sort(), [
        "dark/a.svg: no light/a.svg",
        "dark/b.png: not a plain .svg file",
        "extra: not a plain .js, .json or .svg file",
        "light: not a plain .js, .json or .svg file",
        "real: not a plain .js, .json or .svg file",
      ]);
      assert.deepEqual(Object.keys(readMod(root)), ["dark/a.svg"]);
    },
  );
});

test("the rules read the .svg files of light/ and dark/ as well as the root", () => {
  const out = violations({
    "light/a.svg": "<script/>",
    "dark/a.svg": TRIVIAL,
    "icon.svg": "<g/>",
  });
  assert.deepEqual(out, [
    'light/a.svg: does not start with "<svg "',
    "light/a.svg: element <script> not in the list",
    "light/a.svg: no <title> as the first child of <svg>",
    'icon.svg: does not start with "<svg "',
    "icon.svg: no <title> as the first child of <svg>",
  ]);
});

/** The closed list of the mod's .js files: a file added to the folder (a test double, say) turns the test red. */
const MOD_JS = [
  "agents.js",
  "armadai-chart.js",
  "armadai-contract.js",
  "armadai-detect.js",
  "armadai-flows.js",
  "armadai-lines.js",
  "armadai-name.js",
  "frames.js",
  "host.js",
  "labels.js",
  "main.js",
  "metrics.js",
  "sessions.js",
  "transcript.js",
];

test("the mod folder holds exactly the known .js files", () => {
  assert.deepEqual(
    Object.keys(readMod())
      .filter((n) => n.endsWith(".js"))
      .sort(),
    MOD_JS,
  );
});

test("the mod folder is read and holds the core files", () => {
  const names = Object.keys(readMod());
  for (const n of [
    "host.js",
    "agents.js",
    "metrics.js",
    "labels.js",
    "main.js",
  ])
    assert.ok(names.includes(n), n);
});

test("the mod folder has no violation", () => {
  assert.deepEqual(violations(readMod()), []);
  assert.deepEqual(formViolations(readMod()), []);
});

/** The validated image titles (Q19, 2026-12-08): the same in light/ and dark/. */
export const IMAGE_TITLES = {
  "ship-anchor.svg": "Ship at anchor",
  "ship-sail.svg": "Ship under sail",
  "ship-flag.svg": "Ship with flag up, needs you",
  "ship-port.svg": "Ship in port",
  "waves.svg": "Waves",
  "cannon.svg": "Cannon",
  "spark.svg": "Fuse lit",
  "gauge.svg": "Context gauge",
  "chest.svg": "Loot",
  "chart.svg": "Chart",
  "chart-mark.svg": "Mark on the chart",
};

/** One line per image of light/ and dark/ whose title is not the validated one, or whose file is not in the table. */
export function titleViolations(files) {
  const out = [];
  for (const dir of THEME_DIRS)
    for (const [name, text] of Object.entries(files)) {
      if (!name.startsWith(`${dir}/`)) continue;
      const base = name.slice(dir.length + 1);
      const title = /^<svg [^>]*>\s*<title>([^<]*)<\/title>/.exec(text)?.[1];
      if (!(base in IMAGE_TITLES))
        out.push(`${name}: image not in the title table`);
      else if (title !== IMAGE_TITLES[base])
        out.push(
          `${name}: title ${JSON.stringify(title)}, expected ${JSON.stringify(IMAGE_TITLES[base])}`,
        );
    }
  for (const dir of THEME_DIRS)
    for (const base of Object.keys(IMAGE_TITLES))
      if (!(`${dir}/${base}` in files)) out.push(`${dir}/${base}: missing`);
  return out;
}

test("the 11 image titles are the validated ones, the same in light/ and dark/", () => {
  assert.equal(Object.keys(IMAGE_TITLES).length, 11);
  assert.deepEqual(titleViolations(readMod()), []);
});

/** The 'needs you' reds (light, dark): only the flag-up ships carry them (owner decision, 2026-12-08). */
const NEEDS_YOU_RED = ["#d93a40", "#ff5a60"];

/** True when a hex colour is a strong red: hue within 15 degrees of 0 (the warmest legit colour is at 28), saturation of at least 0.5. */
function isStrongRed(hex) {
  // 3 and 4 digits double each digit; the alpha (the 4th or the last 2 digits) is set aside.
  const h =
    hex.length <= 4
      ? [...hex.slice(0, 3)].map((c) => c + c).join("")
      : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map(
    (i) => Number.parseInt(h.slice(i, i + 2), 16) / 255,
  );
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0 || max !== r) return false;
  const sat = d / (1 - Math.abs(2 * l - 1));
  let hue = (60 * (g - b)) / d;
  if (hue < 0) hue += 360;
  return sat >= 0.5 && (hue <= 15 || hue >= 345);
}

/** The hanging sail of the flag-up ships: the one polygon that must be red (no ship has a pennant any more). */
const FLAG_SAIL = 'points="16,10 32,10 30,15.5 18,19.5" fill="';

/** The white rects (the bar and the dot of the "!") that lie inside the bounding box of the hanging sail. */
function whiteOnSail(low) {
  let n = 0;
  for (const m of low.matchAll(
    /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="#ffffff"\/>/g,
  )) {
    const [x, y, w, h] = m.slice(1).map(Number);
    if (x >= 16 && x + w <= 32 && y >= 10 && y + h <= 19.5) n++;
  }
  return n;
}

/** One line per ship image that is not flag-up yet holds a strong red, or per flag-up one whose hanging sail is not red with a white "!". */
export function redViolations(files) {
  const out = [];
  for (const [name, text] of Object.entries(files)) {
    const m = /^(light|dark)\/ship-(\w+)\.svg$/.exec(name);
    if (!m) continue;
    const low = text.toLowerCase();
    const red = NEEDS_YOU_RED[m[1] === "light" ? 0 : 1];
    if (m[2] === "flag" && !low.includes(`${FLAG_SAIL}${red}"`))
      out.push(`${name}: no red sail`);
    if (m[2] === "flag" && whiteOnSail(low) < 2)
      out.push(`${name}: no white "!" on the sail`);
    const colours = [
      ...low.matchAll(
        /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-f])/g,
      ),
    ];
    if (m[2] !== "flag" && colours.some((c) => isStrongRed(c[1])))
      out.push(`${name}: red on a ship that does not need you`);
  }
  return out;
}

test("only the flag-up ships hold the 'needs you' red", () => {
  const files = readMod();
  assert.equal(Object.keys(files).filter((n) => /\/ship-/.test(n)).length, 8);
  assert.deepEqual(redViolations(files), []);
});

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : null;
};
const numbers = (text) => (text ?? "").match(/-?\d*\.?\d+/g)?.map(Number) ?? [];

/** The top-most y of a drawn element (its geometry, not its stroke), or null when it draws nothing. */
function topY(tag, name) {
  const n = (a) => Number(attr(tag, a));
  if (name === "rect") return n("y");
  if (name === "circle") return n("cy") - n("r");
  if (name === "ellipse") return n("cy") - n("ry");
  if (name === "line") return Math.min(n("y1"), n("y2"));
  if (name === "polygon" || name === "polyline")
    return Math.min(...numbers(attr(tag, "points")).filter((_, i) => i % 2));
  // A path with only M, L, Q, T and Z has x and y alternating; any other command: every number counts (strict).
  const d = attr(tag, "d") ?? "";
  const all = numbers(d);
  return Math.min(
    ...(/[^MLQTZ0-9.,\s-]/.test(d) ? all : all.filter((_, i) => i % 2)),
  );
}

/** True when any drawn element, but the sky and the mast, has a point at the top of the image (y <= 4): that is where a pennant flew. */
function hasPennant(text) {
  for (const m of text.matchAll(
    /<(rect|polygon|polyline|path|circle|ellipse|line)\b[^>]*>/g,
  )) {
    const [tag, name] = m;
    const sky =
      name === "rect" &&
      attr(tag, "x") === "0" &&
      attr(tag, "y") === "0" &&
      attr(tag, "width") === "48" &&
      attr(tag, "height") === "32";
    const w = Number(attr(tag, "width"));
    const mast =
      name === "rect" &&
      w <= 3 &&
      Number(attr(tag, "height")) >= 12 &&
      Math.abs(Number(attr(tag, "x")) + w / 2 - 24) <= 2;
    if (!sky && !mast && topY(tag, name) <= 4) return true;
  }
  return false;
}

test("no ship image has a pennant: nothing but the sky and the mast reaches the top", () => {
  const ships = Object.entries(readMod()).filter(([n]) => /\/ship-/.test(n));
  assert.equal(ships.length, 8);
  for (const [name, text] of ships)
    assert.ok(!hasPennant(text), `${name}: pennant`);
  for (const pts of [
    "24,1 30,2 24,4",
    "25,3 31,4.5,25,6",
    "16.6,9 21,10.5 16.6,4",
  ])
    assert.ok(hasPennant(`<polygon points="${pts}" fill="#f00"/>`), pts);
  for (const el of [
    '<path d="M24 1 L30 2.5 L24 4Z" fill="#f00"/>',
    '<path d="M24 4 Q28 2 30 4" fill="none" stroke="#f00"/>',
    '<rect x="24" y="1" width="6" height="3" fill="#f00"/>',
    '<rect x="30" y="4" width="2" height="17" fill="#f00"/>',
    '<circle cx="30" cy="3" r="1.5" fill="#f00"/>',
    '<line x1="24" y1="2" x2="30" y2="3" stroke="#f00"/>',
  ])
    assert.ok(hasPennant(el), el);
  for (const el of [
    '<polygon points="8,20 40,20 36,27 12,27"/>',
    '<rect x="0" y="0" width="48" height="32" fill="#eaf3f9"/>',
    '<rect x="23" y="3" width="2" height="18" fill="#6a4220"/>',
    '<path d="M12 7 L36 7 Q38.5 12.5 35 18Z"/>',
  ])
    assert.ok(!hasPennant(el), el);
});

test("a red on a non-flag ship, or a flag-up ship without its red sail or its exclamation mark, is refused with its file", () => {
  const bangs = [
    '<rect x="23.3" y="10.9" width="1.4" height="3.9" fill="#ffffff"/>',
    '<rect x="23.3" y="15.9" width="1.4" height="1.1" fill="#ffffff"/>',
  ];
  const sail = (red, bang) =>
    `<polygon ${FLAG_SAIL}${red}"/>${bangs.slice(0, bang).join("")}`;
  assert.deepEqual(
    redViolations({
      "light/ship-anchor.svg": '<polygon fill="#d93a40"/>',
      "dark/ship-flag.svg": '<polygon fill="#f5b83d"/>',
      "light/ship-flag.svg": sail("#d93a40", 1),
      "dark/ship-sail.svg": '<circle fill="#FF5A60"/>',
      "light/ship-port.svg": '<polygon fill="#d93a41"/>',
      "dark/ship-port.svg": '<polygon fill="#d34"/>',
      "light/ship-sail.svg": '<polygon fill="#8b5a2bff"/>',
      "dark/ship-anchor.svg": '<polygon fill="#d93a40ff"/>',
    }),
    [
      "light/ship-anchor.svg: red on a ship that does not need you",
      "dark/ship-flag.svg: no red sail",
      'dark/ship-flag.svg: no white "!" on the sail',
      'light/ship-flag.svg: no white "!" on the sail',
      "dark/ship-sail.svg: red on a ship that does not need you",
      "light/ship-port.svg: red on a ship that does not need you",
      "dark/ship-port.svg: red on a ship that does not need you",
      "dark/ship-anchor.svg: red on a ship that does not need you",
    ],
  );
  assert.deepEqual(
    redViolations({
      "light/ship-flag.svg": sail("#d93a40", 2),
      "dark/ship-flag.svg": sail("#ff5a60", 2),
      "light/ship-port.svg": '<polygon fill="#8b5a2b"/>',
      "dark/ship-anchor.svg": '<polygon fill="#d34f"/>',
    }),
    ["dark/ship-anchor.svg: red on a ship that does not need you"],
  );
});

test("a flag-up ship with the red anywhere but on the hanging sail has no red sail", () => {
  const hull = (red) =>
    `<polygon points="8,20 40,20 36,27 12,27" fill="${red}"/><rect x="23.3" y="10.9" width="1.4" height="3.9" fill="#ffffff"/><rect x="23.3" y="15.9" width="1.4" height="1.1" fill="#ffffff"/>`;
  assert.deepEqual(
    redViolations({
      "light/ship-flag.svg": hull("#d93a40"),
      "dark/ship-flag.svg": hull("#ff5a60"),
    }),
    ["light/ship-flag.svg: no red sail", "dark/ship-flag.svg: no red sail"],
  );
});

test("a flag-up ship whose white marks are not on the sail has no exclamation mark", () => {
  const off = (x, y) =>
    `<rect x="${x}" y="${y}" width="1.4" height="1.1" fill="#ffffff"/>`;
  assert.deepEqual(
    redViolations({
      "light/ship-flag.svg": `<polygon ${FLAG_SAIL}#d93a40"/>${off(23.3, 22)}${off(23.3, 24)}`,
    }),
    ['light/ship-flag.svg: no white "!" on the sail'],
  );
});

test("an unvalidated, missing or differing image title is refused with its file", () => {
  const img = (t) => `<svg xmlns="x"><title>${t}</title></svg>`;
  const files = (light, dark) => ({
    "light/waves.svg": img(light),
    "dark/waves.svg": img(dark),
  });
  const others = Object.keys(IMAGE_TITLES).filter((n) => n !== "waves.svg");
  const full = (extra) =>
    Object.fromEntries([
      ...others.flatMap((n) => [
        [`light/${n}`, img(IMAGE_TITLES[n])],
        [`dark/${n}`, img(IMAGE_TITLES[n])],
      ]),
      ...Object.entries(extra),
    ]);
  assert.deepEqual(titleViolations(full(files("Waves", "Waves"))), []);
  assert.deepEqual(titleViolations(full(files("Sea", "Sea"))), [
    'light/waves.svg: title "Sea", expected "Waves"',
    'dark/waves.svg: title "Sea", expected "Waves"',
  ]);
  assert.deepEqual(titleViolations(full(files("Waves", "Sea"))), [
    'dark/waves.svg: title "Sea", expected "Waves"',
  ]);
  assert.deepEqual(titleViolations(full({ "light/waves.svg": img("Waves") })), [
    "dark/waves.svg: missing",
  ]);
  assert.deepEqual(
    titleViolations(
      full({ ...files("Waves", "Waves"), "light/new.svg": img("Waves") }),
    ),
    ["light/new.svg: image not in the title table"],
  );
});

const TIMER_LINE =
  "cx.timer.every(REFRESH_MS, or cx.timer.every(CLAUDE_MS, in main.js";
const timerMsg = (name) => `${name}: timer other than ${TIMER_LINE}`;

test("main.js keeps its two refresh timers; comments about timers are not code", () => {
  const src = [
    "// a timer of 90 ms would setInterval, never setTimeout",
    "cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));",
    "if (x) cx.timer.every(CLAUDE_MS, (cx) => this.refreshClaude(cx));",
    "const now = Date.now();",
  ].join("\n");
  assert.deepEqual(themeViolations("main.js", src), []);
});

test("a second timer of an allowed form is refused: main.js holds at most one of each", () => {
  const one = "cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));";
  const two = "cx.timer.every(CLAUDE_MS, (cx) => this.refreshClaude(cx));";
  assert.deepEqual(themeViolations("main.js", `${one}\n${two}`), []);
  for (const src of [
    `${one}\n${two}\ncx.timer.every(REFRESH_MS, () => { this.ticks += 1; });`,
    `${one}\n${two}\ncx.timer.every(CLAUDE_MS, f);`,
  ])
    assert.deepEqual(themeViolations("main.js", src), [timerMsg("main.js")]);
});

test("a timer other than the two refresh forms is refused, in main.js and everywhere else", () => {
  const forms = [
    "cx.timer.every(90, (cx) => cx.notify());",
    "cx.timer.after(REFRESH_MS, f);",
    "cx.timer.every(REFRESH_MS * 2, f);",
    "const { timer } = cx;",
  ];
  for (const f of forms)
    assert.deepEqual(themeViolations("main.js", f), [timerMsg("main.js")], f);
  for (const file of ["frames.js", "armadai-chart.js", "labels.js"])
    assert.deepEqual(
      themeViolations(file, "cx.timer.every(90, (cx) => cx.notify());"),
      [timerMsg(file)],
      file,
    );
  // The two allowed forms are allowed in main.js only.
  assert.deepEqual(
    themeViolations("metrics.js", "cx.timer.every(REFRESH_MS, f);"),
    [timerMsg("metrics.js")],
  );
});

test("setInterval and setTimeout are refused in every file", () => {
  for (const file of ["main.js", "frames.js", "metrics.js"]) {
    assert.deepEqual(themeViolations(file, "setInterval(f, 5);"), [
      `${file}: forbidden setInterval`,
    ]);
    assert.deepEqual(themeViolations(file, "setTimeout(f, 5);"), [
      `${file}: forbidden setTimeout`,
    ]);
  }
});

test("frames.js and armadai-chart.js read no clock and import only from the mod", () => {
  for (const file of PURE_FILES) {
    assert.deepEqual(themeViolations(file, "const t = Date.now();"), [
      `${file}: reads the clock`,
    ]);
    assert.deepEqual(themeViolations(file, "const t = performance.now();"), [
      `${file}: reads the clock`,
    ]);
    for (const [src, from] of [
      ['import { x } from "node:fs";', "node:fs"],
      ['import x from "herdr";', "herdr"],
      ['import "gpui-kit";', "gpui-kit"],
      ['import {\n  a,\n  b,\n} from "../x.js";', "../x.js"],
      ['export { a } from "node:path";', "node:path"],
    ])
      assert.deepEqual(
        themeViolations(file, src),
        [`${file}: imports ${from}`],
        src,
      );
    assert.deepEqual(
      themeViolations(file, 'import { a } from "./labels.js";\n// Date.now()'),
      [],
    );
  }
  // main.js reads the clock (the real one does), so the rule is not for it.
  assert.deepEqual(themeViolations("main.js", "const n = Date.now();"), []);
});

test("each themed text, as a literal, is refused outside labels.js", () => {
  assert.equal(THEMED_TEXTS.length, 13);
  for (const t of THEMED_TEXTS)
    for (const src of [
      `x("${t}");`,
      `x('${t}');`,
      `x(\`a \${b} ${t}\`);`,
      `const k = "${t} and more";`,
    ])
      assert.deepEqual(
        themeViolations("main.js", src),
        [`main.js: themed text "${t}" outside labels.js`],
        src,
      );
});

test("svg() is refused in a mod script, image() is not", () => {
  assert.deepEqual(themeViolations("main.js", 'svg("mods/a/b.svg");'), [
    "main.js: svg() call, use image()",
  ]);
  assert.deepEqual(themeViolations("main.js", 'x.svg ("a")'), [
    "main.js: svg() call, use image()",
  ]);
  assert.deepEqual(themeViolations("main.js", 'image("mods/a/b.svg");'), []);
  assert.deepEqual(themeViolations("main.js", "// svg(x) is tinted"), []);
});

test(".loop is refused in any form, in main.js and in the other modules", () => {
  const msg = (n) =>
    `${n}: .loop( is forbidden, a pose changes at each refresh`;
  for (const bad of [
    'el.loop("top", { from: 0, to: 2, period: 2400 });',
    'el.loop("top", POLICY);',
    'el\n  .loop ("top", p);',
  ]) {
    assert.deepEqual(themeViolations("main.js", bad), [msg("main.js")], bad);
    assert.deepEqual(themeViolations("agents.js", bad), [msg("agents.js")]);
  }
  assert.deepEqual(themeViolations("main.js", "// el.loop(x) is gone"), []);
  assert.deepEqual(themeViolations("main.js", "loops(); x.looped"), []);
});

test("no native animation: .spin(, .transition( and .frames( are refused", () => {
  for (const m of ["spin", "transition", "frames"])
    assert.deepEqual(themeViolations("main.js", `el.${m}(300);`), [
      `main.js: animation .${m}(, no native animation`,
    ]);
  assert.deepEqual(themeViolations("main.js", "// el.spin(300)"), []);
  assert.deepEqual(themeViolations("main.js", "frames(2); x.framesCount"), []);
});

test("a themed text is refused in a .json file too", () => {
  assert.deepEqual(themeViolations("mod.json", '{ "title": "Fleet" }'), [
    'mod.json: themed text "Fleet" outside labels.js',
  ]);
});

test("themed texts are allowed in labels.js, comments and images, and only as whole words", () => {
  assert.deepEqual(
    themeViolations("labels.js", 'export const A = "Fleet";'),
    [],
  );
  assert.deepEqual(
    themeViolations("main.js", '// Fleet at anchor, say "Fleet"\n/* "loot" */'),
    [],
  );
  assert.deepEqual(
    themeViolations("light/a.svg", "<svg ><title>Ship at anchor</title></svg>"),
    [],
  );
  assert.deepEqual(themeViolations("light/a.svg", '<svg fill="loot"/>'), []);
  for (const src of [
    'x("Fleets");',
    'x("hold");',
    'x("Holder");',
    'x("contextual");',
  ])
    assert.deepEqual(themeViolations("main.js", src), [], src);
});

test("the pure modules and the timers are checked by the folder rules", () => {
  const out = violations({
    "frames.js": "const a = setInterval(f, 1);\nDate.now();",
  });
  assert.deepEqual(out, [
    "frames.js: forbidden setInterval",
    "frames.js: reads the clock",
  ]);
});

test("every forbidden name is refused in a README, whatever its case, naming the file", () => {
  assert.equal(FORBIDDEN_NAMES.length, 27);
  for (const n of FORBIDDEN_NAMES)
    for (const text of [
      n,
      n.toUpperCase(),
      `a ${n[0].toUpperCase()}${n.slice(1)} b`,
    ]) {
      const own = nameListViolations({ "README.md": text }).filter((l) =>
        l.endsWith(`"${n}"`),
      );
      assert.deepEqual(own, [`README.md: forbidden name "${n}"`], text);
    }
});

test("a forbidden name in an image id or in the README is named with its file", () => {
  assert.deepEqual(
    nameListViolations({
      "light/ship.svg": '<svg ><linearGradient id="gandalf"/></svg>',
      "dark/ship.svg": "<svg ><title>Black Pearl at anchor</title></svg>",
      "README.md": "The Black Pearl sails.",
      "labels.js": "pirate ship anchor flag treasure jolly roger",
    }),
    [
      'light/ship.svg: forbidden name "gandalf"',
      'dark/ship.svg: forbidden name "black pearl"',
      'README.md: forbidden name "black pearl"',
    ],
  );
});

test("the mod folder, README and CHANGELOG hold no forbidden name", () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  const files = {
    ...readMod(),
    "README.md": read("README.md"),
    "CHANGELOG.md": read("CHANGELOG.md"),
  };
  assert.deepEqual(nameListViolations(files), []);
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
  ["agents.js", 'exec("rm", ["x"]);', "agents.js: forbidden exec"],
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
const GUARD = "if (checking()) return;";
cases.push(
  [
    "main.js",
    `class V {\n  a() {\n    // ${GUARD}\n    hc(["read", t]);\n  }\n}`,
    'main.js: hc call not behind checking(): hc(["read", t]);\n  }\n}',
  ],
  [
    "main.js",
    'class V {\n  a() {\n    hc(["read", t]);\n  }\n}',
    'main.js: hc call not behind checking(): hc(["read", t]);\n  }\n}',
  ],
  [
    "main.js",
    `class V {\n  a() {\n    ${GUARD}\n  }\n  b() {\n    openOverlay({});\n  }\n}`,
    "main.js: openOverlay call not behind checking(): openOverlay({});\n  }\n}",
  ],
  [
    "main.js",
    `class V {\n  a() {\n    ${GUARD}\n    exec("tail", []);\n  }\n}`,
    "main.js: forbidden exec",
  ],
);
cases.push(
  [
    "metrics.js",
    'import { exec } from "./host.js";\nexport function f(p) { return exec("tail", ["-n", "1", p]); }',
    "metrics.js: forbidden exec",
  ],
  [
    "main.js",
    `class V {\n  a() {\n    ${GUARD}\n    return exec("tail", ["-n", "40"]);\n  }\n}`,
    "main.js: forbidden exec",
  ],
  [
    "armadai-x.js",
    'exec("armadai", ["--version"]);',
    "armadai-x.js: forbidden exec",
  ],
  [
    "util.js",
    'export { hc as look } from "./host.js";',
    "util.js: renamed import or export, or a re-export",
  ],
  [
    "agents.js",
    'import { hc as h } from "./host";',
    "agents.js: renamed import or export, or a re-export",
  ],
  [
    "util.js",
    'export { look } from "./other.js";',
    "util.js: renamed import or export, or a re-export",
  ],
  [
    "util.js",
    'export * from "./other.js";',
    "util.js: renamed import or export, or a re-export",
  ],
  [
    "agents.js",
    'const g = (() => {}).constructor("return this")();',
    "agents.js: forbidden constructor",
  ],
  ["agents.js", 'self["fe" + "tch"]("x");', "agents.js: forbidden self"],
  [
    "agents.js",
    'import { hc as h } from "./host.js";\nh(["send", "t1", "x"]);',
    "agents.js: renamed import or export, or a re-export",
  ],
  [
    "agents.js",
    'import * as host from "./host.js";',
    "agents.js: renamed import or export, or a re-export",
  ],
  [
    "agents.js",
    "const h = hc;",
    "agents.js: hc used other than as a direct call",
  ],
  [
    "agents.js",
    "hc.call(null, []);",
    "agents.js: hc used other than as a direct call",
  ],
  [
    "agents.js",
    "const h = exec;",
    "agents.js: exec used other than as a direct call",
  ],
  [
    "agents.js",
    "const h = run;",
    "agents.js: run used other than as a direct call",
  ],
  ["agents.js", "const r = readTextFile;", "agents.js: forbidden readTextFile"],
  [
    "agents.js",
    'readTextFile("/etc/hosts");',
    "agents.js: forbidden readTextFile",
  ],
  ["agents.js", 'eval("fe" + "tch(1)");', "agents.js: forbidden eval"],
  ["agents.js", 'new Function("return 1");', "agents.js: forbidden Function"],
  [
    "agents.js",
    'globalThis["fe" + "tch"]("x");',
    "agents.js: forbidden globalThis",
  ],
  [
    "agents.js",
    'localStorage["setItem"]("k", "v");',
    "agents.js: forbidden localStorage",
  ],
);
for (const [name, text, expected] of cases) {
  test(`refuses ${expected}`, () => {
    assert.deepEqual(violations({ [name]: text }), [expected]);
  });
}

const TAIL = 'exec("tail", ["-c", "4194304", path])';
const inMain = (call) =>
  `class V {\n  a() {\n    ${GUARD}\n    return ${call};\n  }\n}`;

test("accepts the one exec form, and the session file read, in a guarded main.js", () => {
  const text = `class V {\n  a() {\n    ${GUARD}\n    readTextFile(sessionFile(configDir, p));\n    return ${TAIL};\n  }\n}`;
  assert.deepEqual(violations({ "main.js": text }), []);
});

test("refuses every exec that is not exactly the tail form", () => {
  const bad = [
    'exec("tail", ["-c", "4194303", path])',
    'exec("tail", ["-n", "4194304", path])',
    'exec("cat", ["-c", "4194304", path])',
    'exec("tail", ["-c", "4194304", path, "-f"])',
    'exec("tail", ["-c", "4194304", "/etc/hosts"])',
    'exec("tail", ["-c", "4194304", path], { cwd: "/" })',
  ];
  for (const call of bad)
    assert.ok(
      violations({ "main.js": inMain(call) }).includes(
        "main.js: forbidden exec",
      ),
      call,
    );
});

test('the tail form does not open "-c" anywhere else', () => {
  const text = `${inMain(TAIL)}\ngo(["-c", "x"]);`;
  assert.deepEqual(violations({ "main.js": text }), [
    'main.js: forbidden "-c"',
  ]);
});

test("the tail form is refused outside main.js", () => {
  const v = violations({ "agents.js": `${TAIL};` });
  assert.ok(v.includes("agents.js: forbidden exec"));
  assert.ok(v.includes('agents.js: forbidden "-c"'));
});

test("the tail form is refused outside the checking() guard", () => {
  const body = `${TAIL};\n  }\n}`;
  assert.deepEqual(
    violations({ "main.js": `class V {\n  a() {\n    ${body}` }),
    [`main.js: exec call not behind checking(): ${body.slice(0, 40)}`],
  );
});

test("readTextFile admits the exact session read only", () => {
  const read = (arg) => inMain(`readTextFile(${arg})`);
  for (const arg of [
    'sessionFile(configDir, pid) + "/../../../etc/hosts"',
    'sessionFile("/etc", pid)',
    'sessionFile(configDir, pid).replace("sessions/", "")',
  ])
    assert.ok(
      violations({ "main.js": read(arg) }).includes(
        "main.js: forbidden readTextFile",
      ),
      arg,
    );
});

test("loadClaude is called only behind checking() and the hidden-window return", () => {
  const G = "if (checking()) return;";
  const W = "if (window()?.visible === false) return;";
  const m = (body) => `class V {\n  a() {\n    ${body}\n  }\n}`;
  assert.deepEqual(
    violations({ "main.js": m(`${G} ${W} this.loadClaude(x);`) }),
    [],
  );
  for (const body of [
    `${W} this.loadClaude(x);`,
    `${G} this.loadClaude(x);`,
    "this.loadClaude(x);",
  ])
    assert.equal(violations({ "main.js": m(body) }).length, 1, body);
});

test("readTextFile is open for the session file in main.js and nothing else", () => {
  const read = (arg) => inMain(`readTextFile(${arg})`);
  assert.ok(
    violations({ "main.js": read('"/etc/hosts"') }).includes(
      "main.js: forbidden readTextFile",
    ),
  );
  assert.ok(
    violations({ "main.js": inMain("readTextFile") }).includes(
      "main.js: forbidden readTextFile",
    ),
  );
  assert.ok(
    violations({
      "agents.js": "readTextFile(sessionFile(configDir, p));",
    }).includes("agents.js: forbidden readTextFile"),
  );
  const unguarded =
    "class V {\n  a() {\n    readTextFile(sessionFile(configDir, p));\n  }\n}";
  assert.deepEqual(violations({ "main.js": unguarded }), [
    "main.js: readTextFile call not behind checking(): readTextFile(sessionFile(configDir, p));",
  ]);
});

test("accepts the allowed calls, and the host import in host.js and main.js", () => {
  const ok =
    'hc(["read", t, "--lines", "40"]); hc(["ls"]); hc(["get", t]); run("agent.focus", {});';
  assert.deepEqual(violations({ "armadai-x.js": ok }), []);
  const imp = 'import { a } from "herdr";';
  assert.deepEqual(violations({ "host.js": imp, "main.js": imp }), []);
  const guarded = `class V {\n  a() {\n    ${GUARD}\n    hc(["read", t]);\n    openOverlay({});\n  }\n}`;
  assert.deepEqual(violations({ "main.js": guarded }), []);
});

/** The mod's name is written once, in armadai-name.js; main.js only imports it (a copy is renamed there). */
export function nameViolations(files) {
  const out = [];
  if (
    files["armadai-name.js"]?.includes(
      'export const MOD_NAME = "armadai";\n',
    ) !== true
  )
    out.push('armadai-name.js: must define MOD_NAME = "armadai" on one line');
  const main = files["main.js"] ?? "";
  // The two effect forms and the imports of the layer modules (whose imported names must not name
  // armadai) are the only other places main.js may carry the word.
  const rest = main
    .replace(/import \{ MOD_NAME \} from "\.\/armadai-name\.js";?/, "")
    .replace(EXEC_ARMADAI, "")
    .replace(READ_PATH, "")
    .replace(
      /import \{(?:(?!armadai)[^}])*\} from "\.\/armadai-(?:detect|flows|lines|chart)\.js";?/gi,
      "",
    );
  if (/armadai/i.test(rest))
    out.push("main.js: names armadai outside the MOD_NAME import");
  if (!/import \{ MOD_NAME \} from "\.\/armadai-name\.js"/.test(main))
    out.push("main.js: does not import MOD_NAME");
  return out;
}

test("the mod name is written once, in armadai-name.js", () => {
  assert.deepEqual(nameViolations(readMod()), []);
});

test("nameViolations refuses a name written in main.js and a missing constant", () => {
  const name = 'export const MOD_NAME = "armadai";\n';
  const imp = 'import { MOD_NAME } from "./armadai-name.js";\n';
  assert.deepEqual(
    nameViolations({ "armadai-name.js": name, "main.js": imp }),
    [],
  );
  assert.deepEqual(
    nameViolations({
      "armadai-name.js": name,
      "main.js": `${imp}const n = "armadai";`,
    }),
    ["main.js: names armadai outside the MOD_NAME import"],
  );
  for (const bad of [
    "class ArmadaiView {}",
    '.id("armadai-root")',
    '.id("armadai root")',
    "// Armadai",
  ])
    assert.deepEqual(
      nameViolations({ "armadai-name.js": name, "main.js": `${imp}${bad}` }),
      ["main.js: names armadai outside the MOD_NAME import"],
    );
  // The imports of the layer modules (the chart images included) are not a second place for the name.
  const layer = ["detect", "flows", "lines", "chart"]
    .map((m) => `import { x } from "./armadai-${m}.js";\n`)
    .join("");
  assert.deepEqual(
    nameViolations({ "armadai-name.js": name, "main.js": imp + layer }),
    [],
  );
  assert.deepEqual(nameViolations({ "main.js": imp }), [
    'armadai-name.js: must define MOD_NAME = "armadai" on one line',
  ]);
  assert.deepEqual(nameViolations({ "armadai-name.js": name, "main.js": "" }), [
    "main.js: does not import MOD_NAME",
  ]);
});

test("an exported function that calls Array.from is not a re-export", () => {
  const text = "export function ids(m) {\n  return Array.from(m.keys());\n}";
  assert.deepEqual(violations({ "metrics.js": text }), []);
});

/**
 * The layer modules (armadai-*.js) call the binary only through the injected `runArmadai`, and read the
 * project marker only through the injected `read`. Each call is an exact form; any other use of the two
 * names is refused (an alias, a stored reference), unless it sits in a parameter or argument object.
 */
const LAYER_CALLS = {
  runArmadai: [
    /^runArmadai\(\["--version"\], root\)/,
    /^runArmadai\(FS\.args, root\)/,
  ],
  read: [/^read\(markerPath\(dir\)\)/],
};

export function layerViolations(files) {
  const out = [];
  for (const [name, raw] of Object.entries(files)) {
    if (
      !name.startsWith("armadai-") ||
      /^armadai-(contract|name)\.js$/.test(name)
    )
      continue;
    const text = raw.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) =>
      c.replace(/[^\n]/g, " "),
    );
    // A member access (`io.read(...)`, `o?.runArmadai`) is no exact form and no parameter: refused.
    for (const m of text.matchAll(/\.\s*(runArmadai|read)\b/g))
      out.push(
        `${name}: ${m[1]} member access: ${text.slice(m.index, m.index + 40)}`,
      );
    for (const [fn, forms] of Object.entries(LAYER_CALLS)) {
      for (const m of text.matchAll(new RegExp(`(?<![.\\w])${fn}\\b`, "g"))) {
        const rest = text.slice(m.index);
        if (/^\w+\s*\(/.test(rest)) {
          if (!forms.some((f) => f.test(rest)))
            out.push(
              `${name}: ${fn} call not an exact form: ${rest.slice(0, 40)}`,
            );
        } else if (!/^\w+\s*(?:,[^{}]*)?\}\s*[),]/.test(rest)) {
          out.push(`${name}: ${fn} used other than as a call or a parameter`);
        }
      }
    }
  }
  return out;
}

test("the layer modules have no violation", () => {
  assert.deepEqual(layerViolations(readMod()), []);
});

test("the layer refuses any runArmadai or read call that is not an exact form", () => {
  const cases = [
    [
      'runArmadai(["--version", "-x"], root);',
      'armadai-a.js: runArmadai call not an exact form: runArmadai(["--version", "-x"], root);',
    ],
    [
      'runArmadai(["rm", "-rf"], root);',
      'armadai-a.js: runArmadai call not an exact form: runArmadai(["rm", "-rf"], root);',
    ],
    [
      "runArmadai(FS.args, other);",
      "armadai-a.js: runArmadai call not an exact form: runArmadai(FS.args, other);",
    ],
    [
      "read(somePath);",
      "armadai-a.js: read call not an exact form: read(somePath);",
    ],
    [
      'read("/etc/hosts");',
      'armadai-a.js: read call not an exact form: read("/etc/hosts");',
    ],
    [
      "const r = runArmadai;",
      "armadai-a.js: runArmadai used other than as a call or a parameter",
    ],
    [
      "const r = read;",
      "armadai-a.js: read used other than as a call or a parameter",
    ],
    [
      "go(runArmadai);",
      "armadai-a.js: runArmadai used other than as a call or a parameter",
    ],
  ];
  for (const [text, expected] of cases)
    assert.deepEqual(layerViolations({ "armadai-a.js": text }), [expected]);
});

test("the layer accepts the exact forms, a parameter object and a pass-through", () => {
  const ok = [
    'async function f(root, { runArmadai, memo }) { await runArmadai(["--version"], root); }',
    "async function g(root, { runArmadai }) { await runArmadai(FS.args, root); }",
    "async function h(dir, { read, home }) { await read(markerPath(dir)); }",
    "const x = await binaryReady(root, { runArmadai, memo });",
  ].join("\n");
  assert.deepEqual(layerViolations({ "armadai-a.js": ok }), []);
});

test("the layer rules do not apply outside armadai-*.js, the contract and the name", () => {
  assert.deepEqual(
    layerViolations({ "agents.js": "read(x); runArmadai(x);" }),
    [],
  );
});

test("the layer rules do run on the real layer files: a rogue call in either is refused", () => {
  const files = readMod();
  const rogue = (name, from, to) => {
    assert.ok(files[name].includes(from), `${name} holds ${from}`);
    return layerViolations({ [name]: files[name].replace(from, to) });
  };
  assert.equal(
    rogue(
      "armadai-flows.js",
      "runArmadai(FS.args, root)",
      'runArmadai(["x"], root)',
    ).length,
    1,
  );
  assert.equal(
    rogue(
      "armadai-detect.js",
      'runArmadai(["--version"], root)',
      'runArmadai(["x"], root)',
    ).length,
    1,
  );
  assert.equal(
    rogue("armadai-detect.js", "read(markerPath(dir))", "read(dir)").length,
    1,
  );
});

const FORM_EXEC = 'runArmadai: (args, cwd) => exec("armadai", args, { cwd }),';
const FORM_READ = "read: (path) => readTextFile(path),";
const NAME_LINE = 'export const MOD_NAME = "armadai";\n';
const MOD_IMPORT = 'import { MOD_NAME } from "./armadai-name.js";\n';
const layerMain = (exec = FORM_EXEC, read = FORM_READ, guard = GUARD) =>
  `${MOD_IMPORT}class V {\n  layerIo() {\n    ${guard}\n    return {\n      ${exec}\n      ${read}\n      home: home(),\n    };\n  }\n}`;
/** Every refusal a main.js text draws, from the three checks that read it. */
const refusals = (main) => [
  ...violations({ "main.js": main }),
  ...formViolations({ "main.js": main }),
  ...nameViolations({ "armadai-name.js": NAME_LINE, "main.js": main }),
];

test("main.js carries the two effect forms once, behind checking(), and nothing else of the kind", () => {
  assert.deepEqual(refusals(layerMain()), []);
  // The layer imports are admitted when the imported names do not name armadai.
  const imp = 'import { layerCycle } from "./armadai-flows.js";\n';
  assert.deepEqual(refusals(imp + layerMain()), []);
  assert.deepEqual(
    nameViolations({
      "armadai-name.js": NAME_LINE,
      "main.js": `${MOD_IMPORT}import { armadaiCycle } from "./armadai-flows.js";\n`,
    }),
    ["main.js: names armadai outside the MOD_NAME import"],
  );
});

test("a mutated effects object in main.js is refused", () => {
  const has = (main, line) =>
    assert.ok(refusals(main).includes(line), `${line} in ${refusals(main)}`);
  // a second copy of the exec form
  const twice = layerMain(`${FORM_EXEC}\n      ${FORM_EXEC}`);
  has(twice, "main.js: the runArmadai form appears 2 times, expected 1");
  // a second command through the same binary
  has(
    layerMain(`${FORM_EXEC}\n      x: exec("armadai", ["rm"], { cwd }),`),
    "main.js: forbidden exec",
  );
  // another cwd: the form no longer matches, so the exec is bare, and it names armadai
  const cwd = layerMain(FORM_EXEC.replace("{ cwd }", '{ cwd: "/" }'));
  has(cwd, "main.js: forbidden exec");
  has(cwd, "main.js: names armadai outside the MOD_NAME import");
  has(cwd, "main.js: the runArmadai form appears 0 times, expected 1");
  // a read of main.js's own
  has(
    layerMain(FORM_EXEC, `${FORM_READ}\n      y: this.io.read("/etc/hosts"),`),
    "main.js: forbidden read( call",
  );
  // the binary called by main.js itself
  has(
    `${layerMain()}\nfunction g(io, r) {\n  return io.runArmadai(["x"], r);\n}`,
    "main.js: names armadai outside the MOD_NAME import",
  );
  // a read path that is not the plain parameter
  const far = layerMain(FORM_EXEC, 'read: (path) => readTextFile(path + "x"),');
  has(far, "main.js: forbidden readTextFile");
  has(far, "main.js: the read form appears 0 times, expected 1");
  // the object built outside the checking() guard
  const open = refusals(layerMain(FORM_EXEC, FORM_READ, ""));
  assert.ok(
    open.some((l) =>
      l.startsWith("main.js: exec call not behind checking(): "),
    ),
    open.join("\n"),
  );
});

test("the effect forms are refused outside main.js", () => {
  assert.deepEqual(formViolations({ "agents.js": `x({ ${FORM_EXEC} });` }), [
    "agents.js: the runArmadai form outside main.js",
  ]);
  assert.deepEqual(formViolations({ "armadai-flows.js": FORM_READ }), [
    "armadai-flows.js: the read form outside main.js",
  ]);
  assert.ok(
    violations({ "agents.js": FORM_EXEC }).includes(
      "agents.js: forbidden exec",
    ),
  );
});

test("watchFolder admits watchFolder(stateFolder(<ident>)) in a guarded main.js, nothing else", () => {
  const ok = "this.w = watchFolder(stateFolder(root));";
  assert.deepEqual(violations({ "main.js": inMain(ok) }), []);
  for (const call of [
    'watchFolder("/")',
    "watchFolder(root)",
    'watchFolder(stateFolder(root) + "/..")',
    "watchFolder(stateFolder(a.b))",
    "watchFolder(stateFolder(root), x)",
  ])
    assert.equal(
      violations({ "main.js": inMain(call) }).filter((l) =>
        l.startsWith("main.js: watchFolder not"),
      ).length,
      1,
      call,
    );
  assert.ok(
    violations({ "agents.js": ok }).some((l) =>
      l.startsWith("agents.js: watchFolder not"),
    ),
  );
  const open = violations({
    "main.js": `class V {\n  a() {\n    ${ok}\n  }\n}`,
  });
  assert.equal(open.length, 1);
  assert.ok(
    open[0].startsWith(
      "main.js: watchFolder call not behind checking(): watchFolder(stateFolder(root));",
    ),
  );
  assert.ok(
    violations({ "main.js": inMain("const w = watchFolder;") }).includes(
      "main.js: watchFolder used other than as a direct call",
    ),
  );
});

test("a member access to runArmadai or read is refused in the layer, whatever the call", () => {
  for (const [text, fn] of [
    ['return io.runArmadai(["rm", "-rf"], "/");', "runArmadai"],
    ['return io.read("/etc/hosts");', "read"],
    ["const f = io.read;", "read"],
    ["return io?.runArmadai;", "runArmadai"],
  ]) {
    const v = layerViolations({ "armadai-a.js": text });
    assert.equal(v.length, 1, text);
    assert.ok(v[0].startsWith(`armadai-a.js: ${fn} member access: `), v[0]);
  }
  // the real layer files, with a rogue member call slipped in
  const files = readMod();
  for (const name of ["armadai-flows.js", "armadai-detect.js"])
    assert.ok(
      layerViolations({
        [name]: `${files[name]}\nexport const x = (io) => io.read("/etc/hosts");`,
      }).some((l) => l.includes("read member access")),
      name,
    );
});

test("runArmadai and read are the layer's: refused in every other file but main.js", () => {
  const peek = 'export function peek(io) { return io.read("/etc/hosts"); }';
  assert.ok(
    violations({ "agents.js": peek }).includes(
      "agents.js: member read outside the layer",
    ),
  );
  assert.ok(
    violations({ "agents.js": "export const p = (read) => read(1);" }).includes(
      "agents.js: read call outside the layer",
    ),
  );
  assert.ok(
    violations({ "labels.js": "const f = io?.runArmadai;" }).includes(
      "labels.js: runArmadai outside the layer",
    ),
  );
  // the session reader is named readSession: sessions.js has no exception, a bare read( is refused there too
  assert.deepEqual(
    violations({
      "sessions.js": "export const s = (readSession) => readSession(1);",
    }),
    [],
  );
  assert.ok(
    violations({ "sessions.js": "const x = read(1);" }).includes(
      "sessions.js: read call outside the layer",
    ),
  );
});

test("main.js refuses a read taken out of an object or kept as a value", () => {
  for (const body of [
    'const { read: r } = io; r("/etc/hosts");',
    "const { read } = io;",
    "const r = io.read;",
  ])
    assert.ok(
      violations({ "main.js": inMain(body) }).includes(
        "main.js: read taken out of an object",
      ),
      body,
    );
  // the object of the real effects form is not a destructuring
  assert.deepEqual(refusals(layerMain()), []);
});
