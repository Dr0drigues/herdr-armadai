import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SVG_BYTES, svgViolations } from "./svg-rules.js";

// Test-only fixtures: trivial geometric shapes, not part of the theme.
const OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">';
const T = "<title>Ship at anchor</title>";
const wrap = (inner) => `${OPEN}${T}${inner}</svg>`;
const f = "light/t.svg";

test("a plain shape passes", () => {
  const rect = '<rect x="1" y="1" width="8" height="8" fill="#fff"/>';
  assert.deepEqual(svgViolations(f, wrap(rect)), []);
});

test("every admitted element and attribute passes together", () => {
  const all = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10.5, 10" width="10" height="10%">
  <title>Ship, flag up-high</title>
  <defs>
    <linearGradient id="g-1" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox">
      <stop offset="0" stop-color="#abc" stop-opacity="0.5"/>
      <stop offset="50%" stop-color="#abcd"/>
    </linearGradient>
    <radialGradient id="r2" cx="5" cy="5" r="5" fx="4" fy="4" gradientUnits="userSpaceOnUse">
      <stop offset="1" stop-color="currentColor"/>
    </radialGradient>
  </defs>
  <g opacity="1">
    <path d="M0,0 L1.5 2e1 Z" fill="url(#g-1)" stroke="url(#r2)" fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="bevel" stroke-width="2"/>
    <rect x="-1" y=".5" width="1" height="1" rx="1" ry="1" fill="#aabbcc" stroke="#aabbccdd" fill-opacity="0" stroke-opacity="1"/>
    <circle cx="1" cy="1" r="1" fill="none"/>
    <ellipse cx="1" cy="1" rx="2" ry="1" stroke="#000"/>
    <line x1="0" y1="0" x2="1" y2="1" stroke="#000"/>
    <polyline points="0,0 1,1 2,0" fill="none"/>
    <polygon points="0 0 1 1 2 0"/>
  </g>
</svg>
`;
  assert.deepEqual(svgViolations(f, all), []);
});

const NO_TITLE = "no <title> as the first child of <svg>";
const OUT = "has a value outside its form";
const cases = [
  ["script", wrap("<script/>"), ["element <script> not in the list"]],
  [
    "image",
    wrap('<image href="x.png"/>'),
    [
      "element <image> not in the list",
      "attribute href on <image> not in the list",
    ],
  ],
  [
    "foreignObject",
    wrap("<foreignObject/>"),
    ["element <foreignObject> not in the list"],
  ],
  [
    "a",
    wrap('<a href="https://x"/>'),
    ["element <a> not in the list", "attribute href on <a> not in the list"],
  ],
  [
    "fill url http",
    wrap('<rect fill="url(http://x)"/>'),
    [`attribute fill on <rect> ${OUT}`],
  ],
  [
    "text",
    wrap("<text>x</text>"),
    ["element <text> not in the list", "text between tags"],
  ],
  [
    "style import",
    wrap("<style>@import url(x.css);</style>"),
    ["element <style> not in the list", "text between tags"],
  ],
  [
    "use",
    wrap('<use href="other.svg#a"/>'),
    [
      "element <use> not in the list",
      "attribute href on <use> not in the list",
    ],
  ],
  [
    "fill data url",
    wrap('<rect fill="url(data:image/png;base64,AA)"/>'),
    [`attribute fill on <rect> ${OUT}`],
  ],
  [
    "on handler",
    wrap('<rect onload="x()"/>'),
    ["attribute onload on <rect> not in the list"],
  ],
  [
    "doctype",
    `<!DOCTYPE svg>${wrap("")}`,
    ['does not start with "<svg "', "declaration (doctype)"],
  ],
  [
    "comment with a machine path",
    wrap("<!-- /home/x/drawing.svg -->"),
    ["comment"],
  ],
  [
    "processing instruction",
    `<?xml version="1.0"?>${wrap("")}`,
    ['does not start with "<svg "', "processing instruction"],
  ],
  ["cdata", wrap("<![CDATA[x]]>"), ["CDATA section"]],
  [
    "entity",
    wrap('<rect fill="#fff" x="&#49;"/>'),
    ["entity or ampersand", `attribute x on <rect> ${OUT}`],
  ],
  [
    "prefixed element",
    wrap("<sodipodi:namedview/>"),
    ["element <sodipodi:namedview> not in the list"],
  ],
  [
    "prefixed attribute",
    wrap('<rect inkscape:label="x"/>'),
    ["attribute inkscape:label on <rect> not in the list"],
  ],
  ["metadata", wrap("<metadata/>"), ["element <metadata> not in the list"]],
  [
    "id on a rect",
    wrap('<rect id="users-x"/>'),
    [`attribute id on <rect> ${OUT}`],
  ],
  [
    "uppercase gradient id",
    wrap('<linearGradient id="Users-x"/>'),
    [`attribute id on <linearGradient> ${OUT}`],
  ],
  [
    "transform",
    wrap('<rect transform="rotate(3)"/>'),
    ["attribute transform on <rect> not in the list"],
  ],
  [
    "style attribute",
    wrap('<rect style="fill:red"/>'),
    ["attribute style on <rect> not in the list"],
  ],
  [
    "class",
    wrap('<rect class="a"/>'),
    ["attribute class on <rect> not in the list"],
  ],
  [
    "xmlns on a rect",
    wrap('<rect xmlns="http://www.w3.org/2000/svg"/>'),
    [`attribute xmlns on <rect> ${OUT}`],
  ],
  [
    "other namespace",
    `<svg xmlns="http://example.org/x">${T}</svg>`,
    [`attribute xmlns on <svg> ${OUT}`],
  ],
  [
    "opacity above 1",
    wrap('<rect opacity="1.5"/>'),
    [`attribute opacity on <rect> ${OUT}`],
  ],
  [
    "negative opacity",
    wrap('<rect opacity="-0.5"/>'),
    [`attribute opacity on <rect> ${OUT}`],
  ],
  [
    "points with a letter",
    wrap('<polygon points="0,0 a"/>'),
    [`attribute points on <polygon> ${OUT}`],
  ],
  [
    "five-digit hex colour",
    wrap('<rect fill="#abcde"/>'),
    [`attribute fill on <rect> ${OUT}`],
  ],
  [
    "seven-digit hex colour",
    wrap('<rect fill="#abcdef0"/>'),
    [`attribute fill on <rect> ${OUT}`],
  ],
  [
    "non-hex colour",
    wrap('<rect fill="#xyz"/>'),
    [`attribute fill on <rect> ${OUT}`],
  ],
  [
    "colour keyword on stroke",
    wrap('<rect stroke="red"/>'),
    [`attribute stroke on <rect> ${OUT}`],
  ],
  [
    "colour keyword on stop-color",
    wrap('<stop stop-color="red"/>'),
    [`attribute stop-color on <stop> ${OUT}`],
  ],
  [
    "url with a space",
    wrap('<rect fill="url( #a)"/>'),
    [`attribute fill on <rect> ${OUT}`],
  ],
  [
    "non-breaking space between attributes",
    wrap('<rect\u00a0x="1"/>'),
    [`malformed tag near ${JSON.stringify('<rect\u00a0x="1"/></svg>')}`],
  ],
  [
    "non-breaking space between tags",
    wrap("\u00a0<g/>"),
    ["text between tags"],
  ],
  [
    "non-breaking space in a path",
    wrap('<path d="M0\u00a00"/>'),
    [`attribute d on <path> ${OUT}`],
  ],
  [
    "non-breaking space in points",
    wrap('<polygon points="0,0\u00a01"/>'),
    [`attribute points on <polygon> ${OUT}`],
  ],
  [
    "non-breaking space in viewBox",
    `<svg viewBox="0\u00a00 4 4">${T}</svg>`,
    [`attribute viewBox on <svg> ${OUT}`],
  ],
  [
    "bad enum",
    wrap('<rect fill-rule="x"/>'),
    [`attribute fill-rule on <rect> ${OUT}`],
  ],
  [
    "path with a letter outside the commands",
    wrap('<path d="M0 0 X1"/>'),
    [`attribute d on <path> ${OUT}`],
  ],
  [
    "stop-color as a url",
    wrap('<stop stop-color="url(#a)"/>'),
    [`attribute stop-color on <stop> ${OUT}`],
  ],
  [
    "viewBox with three numbers",
    `<svg viewBox="0 0 10">${T}</svg>`,
    [`attribute viewBox on <svg> ${OUT}`],
  ],
  [
    "nothing closed",
    `<svg >${T}<g>`,
    ["<g> never closed", "<svg> never closed"],
  ],
  [
    "unclosed g",
    wrap("<g><rect/>"),
    ["</svg> closes <g>", "<svg> never closed"],
  ],
  [
    "crossed tags",
    wrap("<g><path></g></path>"),
    ["</g> closes <path>", "</path> closes <g>"],
  ],
  [
    "close with nothing open",
    `<svg >${T}</svg></svg>`,
    ["</svg> with nothing open"],
  ],
  [
    "two self-closed roots",
    "<svg /><svg />",
    ["<svg> after the root", NO_TITLE],
  ],
  ["two roots", `<svg >${T}</svg><svg ></svg>`, ["<svg> after the root"]],
  [
    "closing tag with attributes",
    wrap('<g></g x="1">'),
    ["closing tag </g> with attributes"],
  ],
  [
    "duplicate attribute",
    wrap('<rect x="1" x="2"/>'),
    ["duplicate attribute x on <rect>"],
  ],
  [
    "single quotes",
    wrap("<rect x='1'/>"),
    [`malformed tag near ${JSON.stringify("<rect x='1'/></svg>")}`],
  ],
  [
    "url to a missing gradient",
    wrap('<rect fill="url(#nope)"/>'),
    ["url(#nope) has no matching id"],
  ],
  ["leading newline", `\n${wrap("")}`, ['does not start with "<svg "']],
];

test("each refused case is refused with exactly its lines, naming the file", () => {
  assert.equal(cases.length, 54);
  for (const [label, text, lines] of cases)
    assert.deepEqual(
      svgViolations(f, text),
      lines.map((l) => `${f}: ${l}`),
      label,
    );
});

test("the size limit is 8192 bytes: 8192 passes, 8193 is refused", () => {
  const pad = (n) =>
    `${OPEN}${T}<rect x="0" y="0" width="1" height="1" fill="#fff"/>${" ".repeat(n)}</svg>`;
  const room = MAX_SVG_BYTES - Buffer.byteLength(pad(0));
  assert.deepEqual(svgViolations(f, pad(room)), []);
  assert.deepEqual(svgViolations(f, pad(room + 1)), [
    `${f}: larger than 8192 bytes`,
  ]);
});

test("the size is counted in bytes, not characters", () => {
  // 4100 two-byte characters in a comment: fewer than 8192 characters, more than 8192 bytes.
  const text = wrap(`<!--${"é".repeat(4100)}-->`);
  assert.ok(text.length < MAX_SVG_BYTES);
  assert.ok(svgViolations(f, text).includes(`${f}: larger than 8192 bytes`));
});

test("a markup the reader cannot read stops it and still names the file", () => {
  const [line] = svgViolations("dark/x.svg", "<svg ><<</svg>");
  assert.ok(line.startsWith("dark/x.svg: malformed tag near"), line);
});

const raw = (inner, attrs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"${attrs}>${inner}</svg>`;
const NOT_FIRST = "<title> not the first child of <svg>";
const BAD_FORM = "title text outside its form";
const titleOf = (text) => raw(`<title>${text}</title>`);

const titleCases = [
  ["no title", raw("<rect/>"), [NO_TITLE]],
  ["no child at all", raw(""), [NO_TITLE]],
  [
    "title after a shape",
    raw("<rect/><title>Ship</title>"),
    [NOT_FIRST, NO_TITLE],
  ],
  ["two titles", raw("<title>Ship</title><title>Ship</title>"), [NOT_FIRST]],
  ["title in a g", raw("<g><title>Ship</title></g>"), [NOT_FIRST, NO_TITLE]],
  [
    "title with an attribute",
    raw('<title lang="en">Ship</title>'),
    ["<title> with attributes or self-closing"],
  ],
  [
    "title with an id",
    raw('<title id="t">Ship</title>'),
    ["<title> with attributes or self-closing"],
  ],
  [
    "self-closed title",
    raw("<title/>"),
    ["<title> with attributes or self-closing"],
  ],
  [
    "element inside the title",
    raw("<title>Ship<rect/></title>"),
    ["<title> not closed right after its text"],
  ],
  ["empty title", titleOf(""), [BAD_FORM]],
  ["leading space", titleOf(" Ship"), [BAD_FORM]],
  ["trailing space", titleOf("Ship "), [BAD_FORM]],
  ["doubled space", titleOf("Ship  at"), [BAD_FORM]],
  ["machine path", titleOf("/Users/x/ship.svg"), [BAD_FORM]],
  ["colon", titleOf("https: x"), [BAD_FORM]],
  ["data scheme", titleOf("data:image"), [BAD_FORM]],
  ["file name", titleOf("ship.svg"), [BAD_FORM]],
  ["digit", titleOf("Ship 2"), [BAD_FORM]],
  ["version", titleOf("Ship v1"), [BAD_FORM]],
  ["apostrophe", titleOf("Ship's"), [BAD_FORM]],
  ["parenthesis", titleOf("Ship (old)"), [BAD_FORM]],
  ["non-ASCII", titleOf("Navire à l'ancre"), [BAD_FORM]],
  ["49 letters", titleOf("a".repeat(49)), [BAD_FORM]],
  ["comma without a space", titleOf("Ship,flag"), [BAD_FORM]],
  [
    "role on svg",
    raw(`${T}`, ' role="img"'),
    ["attribute role on <svg> not in the list"],
  ],
  [
    "aria-label on svg",
    raw(`${T}`, ' aria-label="Ship"'),
    ["attribute aria-label on <svg> not in the list"],
  ],
  [
    "aria-hidden on svg",
    raw(`${T}`, ' aria-hidden="true"'),
    ["attribute aria-hidden on <svg> not in the list"],
  ],
  [
    "desc",
    raw(`${T}<desc>Ship</desc>`),
    ["element <desc> not in the list", "text between tags"],
  ],
  ["text outside the title", raw(`${T}<rect/>x`), ["text between tags"]],
];

test("each title case is refused with exactly its lines, naming the file", () => {
  assert.equal(titleCases.length, 29);
  for (const [label, text, lines] of titleCases)
    assert.deepEqual(
      svgViolations(f, text),
      lines.map((l) => `${f}: ${l}`),
      label,
    );
});

test("a plain title is accepted as the first child, with room before it", () => {
  const longest = "a".repeat(48);
  for (const text of [
    titleOf("Ship at anchor"),
    raw("\n  <title>Ship at anchor</title>\n  <rect/>"),
    titleOf("Ship, flag up-high"),
    titleOf(longest),
    titleOf("Ship with flag up, needs you, second frame"),
    titleOf("A"),
  ])
    assert.deepEqual(svgViolations(f, text), [], text);
});
