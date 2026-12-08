// The closed list a theme image must stay inside, checked by a small strict reader: no dependency.
// shortcut: a hand-written reader for this closed list only, not an XML parser; widen it only with a decision.

export const MAX_SVG_BYTES = 8192;

export const SVG_ELEMENTS = [
  "svg",
  "g",
  "defs",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "linearGradient",
  "radialGradient",
  "stop",
];

const NUM = "-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
const LENGTH = new RegExp(`^${NUM}%?$`);
const COLOR =
  /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|none|currentColor)$/;
const URL_ID = /^url\(#([a-z][a-z0-9-]*)\)$/;

const LENGTH_ATTRS = [
  "width",
  "height",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "fx",
  "fy",
  "offset",
  "stroke-width",
];

const ENUMS = {
  "fill-rule": ["nonzero", "evenodd"],
  "stroke-linecap": ["butt", "round", "square"],
  "stroke-linejoin": ["miter", "round", "bevel"],
  gradientUnits: ["userSpaceOnUse", "objectBoundingBox"],
};

const KNOWN_ATTRS = new Set([
  "xmlns",
  "viewBox",
  "d",
  "points",
  "fill",
  "stroke",
  "stop-color",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "stop-opacity",
  "id",
  ...LENGTH_ATTRS,
  ...Object.keys(ENUMS),
]);

/** True when `value` is a legal value of attribute `attr` on element `el`; `refs` collects url(#id) targets. */
function valueOk(el, attr, value, refs) {
  if (attr === "xmlns")
    return el === "svg" && value === "http://www.w3.org/2000/svg";
  if (attr === "viewBox")
    return new RegExp(`^${NUM}(?:[ \\t\\r\\n,]+${NUM}){3}$`).test(value);
  if (LENGTH_ATTRS.includes(attr)) return LENGTH.test(value);
  if (attr === "d")
    return /^[MmLlHhVvCcSsQqTtAaZz0-9 \t\r\n,.\-e]*$/.test(value);
  if (attr === "points") return /^[0-9 \t\r\n,.-]*$/.test(value);
  if (attr === "fill" || attr === "stroke") {
    const url = URL_ID.exec(value);
    if (url) refs.push(url[1]);
    return COLOR.test(value) || url !== null;
  }
  if (attr === "stop-color") return COLOR.test(value);
  if (/^(?:fill-|stroke-|stop-)?opacity$/.test(attr))
    return (
      new RegExp(`^${NUM}$`).test(value) &&
      Number(value) >= 0 &&
      Number(value) <= 1
    );
  if (attr in ENUMS) return ENUMS[attr].includes(value);
  if (attr === "id")
    return (
      /^[a-z][a-z0-9-]*$/.test(value) &&
      (el === "linearGradient" || el === "radialGradient")
    );
  return false;
}

const TAG =
  /<(\/?)([A-Za-z][\w:.-]*)((?:[ \t\r\n]+[A-Za-z][\w:.-]*="[^"<>]*")*)[ \t\r\n]*(\/?)>/y;
const TITLE_TEXT = /^[A-Za-z]+(?:(?:, | |-)[A-Za-z]+)*$/;
const MAX_TITLE = 48;
const TITLE_END = /^([^<]*)<\/title>/;
const ATTR = /([A-Za-z][\w:.-]*)="([^"]*)"/g;

/** One line per violation of the closed list, each naming the file. */
export function svgViolations(name, text) {
  const out = [];
  const bad = (what) => out.push(`${name}: ${what}`);
  if (Buffer.byteLength(text) > MAX_SVG_BYTES)
    bad(`larger than ${MAX_SVG_BYTES} bytes`);
  if (!text.startsWith("<svg ")) bad('does not start with "<svg "');
  if (text.includes("&")) bad("entity or ampersand");
  const stack = [];
  const refs = [];
  const ids = new Set();
  let rootClosed = false;
  let rootChildren = 0;
  let titleFirst = false;
  let pos = 0;
  while (pos < text.length) {
    const rest = text.slice(pos);
    const space = /^[ \t\r\n]+/.exec(rest);
    if (space) {
      pos += space[0].length;
      continue;
    }
    if (rest[0] !== "<") {
      bad("text between tags");
      return out;
    }
    const special = [
      ["<!--", "comment"],
      ["<![CDATA[", "CDATA section"],
      ["<!", "declaration (doctype)"],
      ["<?", "processing instruction"],
    ].find(([start]) => rest.startsWith(start));
    if (special) {
      bad(special[1]);
      return out;
    }
    TAG.lastIndex = pos;
    const m = TAG.exec(text);
    if (!m) {
      bad(`malformed tag near ${JSON.stringify(rest.slice(0, 20))}`);
      return out;
    }
    pos = TAG.lastIndex;
    const [, closing, el, attrs, selfClosing] = m;
    if (closing) {
      if (attrs || selfClosing) bad(`closing tag </${el}> with attributes`);
      const open = stack.pop();
      if (open === undefined) bad(`</${el}> with nothing open`);
      else if (open !== el) bad(`</${el}> closes <${open}>`);
      if (stack.length === 0) rootClosed = true;
      continue;
    }
    if (rootClosed) bad(`<${el}> after the root`);
    const first = stack.length === 1 && rootChildren === 0;
    if (stack.length === 1) rootChildren++;
    if (el === "title") {
      // The one text the reader admits: consumed here, so "text between tags" still holds everywhere else.
      if (first) titleFirst = true;
      else bad("<title> not the first child of <svg>");
      if (attrs || selfClosing) bad("<title> with attributes or self-closing");
      if (selfClosing) continue;
      const end = TITLE_END.exec(text.slice(pos));
      if (!end) {
        bad("<title> not closed right after its text");
        return out;
      }
      pos += end[0].length;
      if (!TITLE_TEXT.test(end[1]) || end[1].length > MAX_TITLE)
        bad("title text outside its form");
      continue;
    }
    if (!SVG_ELEMENTS.includes(el)) bad(`element <${el}> not in the list`);
    const seen = new Set();
    for (const [, attr, value] of attrs.matchAll(ATTR)) {
      if (seen.has(attr)) bad(`duplicate attribute ${attr} on <${el}>`);
      seen.add(attr);
      if (!KNOWN_ATTRS.has(attr))
        bad(`attribute ${attr} on <${el}> not in the list`);
      else if (!valueOk(el, attr, value, refs))
        bad(`attribute ${attr} on <${el}> has a value outside its form`);
      else if (attr === "id") ids.add(value);
    }
    if (selfClosing) {
      if (stack.length === 0) rootClosed = true;
    } else stack.push(el);
  }
  if (!titleFirst) bad("no <title> as the first child of <svg>");
  for (const el of stack.reverse()) bad(`<${el}> never closed`);
  for (const id of refs)
    if (!ids.has(id)) bad(`url(#${id}) has no matching id`);
  return out;
}
