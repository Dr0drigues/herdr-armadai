// Pure: flow status of an ArmadAI project and the labels of a terminal. Every name of armadai (label,
// key, schema, arguments) is read from armadai-contract.js; nothing is written here.
import contract from "./armadai-contract.js";
import { layerRoot } from "./armadai-detect.js";

const { flow_status: FS, labels: LABELS } = contract;

/** The contract's key paths as a tree: `runs[].steps[].step` -> runs -> steps -> step. */
function buildTree(paths) {
  const root = { kids: {} };
  for (const [path, type] of Object.entries(paths)) {
    let node = root;
    for (const part of path.replaceAll("[]", "").split(".")) {
      node.kids[part] ??= { kids: {} };
      node = node.kids[part];
    }
    node.type = type;
  }
  return root;
}

const TREE = buildTree(FS.keys);
// The schema key is the one top-level key of type string (contract/1 has exactly one); order does not matter.
const SCHEMA_KEY = Object.entries(FS.keys).find(
  ([path, type]) => type === "string" && !/[.[]/.test(path),
)?.[0];

const kind = (v) => {
  if (v === null) return "null";
  return Array.isArray(v) ? "array" : typeof v;
};

/** Copies from `value` the keys of the node only; a wrong type throws (caught by the caller). */
function project(value, node) {
  if (!node.type.split("|").includes(kind(value))) throw new Error("type");
  if (value === null || Object.keys(node.kids).length === 0) return value;
  // An array's element keys hang below the array's own node: `runs[].flow`.
  if (Array.isArray(value)) return value.map((v) => copy(v, node));
  return copy(value, node);
}

function copy(obj, node) {
  const out = {};
  for (const [key, kid] of Object.entries(node.kids))
    out[key] = project(obj[key], kid);
  return out;
}

/** The document of `armadai flow status --json`, reduced to the contract's keys. Throws on a wrong type. */
export function projectFlowStatus(doc) {
  return copy(doc, TREE);
}

/** `{schema, session, runs}`, `{unknownSchema}` for a schema the contract does not name, or `{error}`. */
export function parseFlowStatus(stdout) {
  try {
    const doc = JSON.parse(stdout);
    if (doc === null || typeof doc !== "object" || Array.isArray(doc))
      return { error: "not an object" };
    const found = doc[SCHEMA_KEY];
    if (found !== FS.schema) return { unknownSchema: found };
    return projectFlowStatus(doc);
  } catch {
    return { error: "unreadable" };
  }
}

/**
 * `armadai flow status --json` in the root; never throws: an absent binary or a failing command is `{error}`.
 * @param {string} root
 * @param {{runArmadai: (args: string[], cwd: string) => Promise<{code: number, stdout: string}>}} io
 */
export async function flowStatus(root, { runArmadai }) {
  try {
    const r = await runArmadai(FS.args, root);
    return r.code === 0 ? parseFlowStatus(r.stdout) : { error: "failed" };
  } catch {
    return { error: "unavailable" };
  }
}

/**
 * One refresh cycle: the status of each project root of `cwds`, one call per root whatever the number of
 * agents in it. A cwd outside any project, or without the binary, adds nothing (and costs no call).
 * @param {string[]} cwds
 * @param {Parameters<typeof layerRoot>[1]} io
 * @returns {Promise<Map<string, object>>} root -> flowStatus result
 */
export async function flowsByRoot(cwds, io) {
  const roots = new Set();
  for (const cwd of cwds) {
    const root = await layerRoot(cwd, io);
    if (root !== null) roots.add(root);
  }
  const out = new Map();
  for (const root of roots) out.set(root, await flowStatus(root, io));
  return out;
}

const label = (terminal, name) => {
  const v = terminal?.labels?.[name];
  return typeof v === "string" && v !== "" ? v : null;
};

/** `<flow>/<step>` from the labels of a terminal, or null when either is missing. */
export function badge(terminal) {
  const flow = label(terminal, LABELS.flow);
  const step = label(terminal, LABELS.step);
  return flow === null || step === null ? null : `${flow}/${step}`;
}

/** The job name a command was started with, or null. */
export function jobName(terminal) {
  return label(terminal, LABELS.job);
}

/** The folder the recording hooks write in, under the project's state: a change there is a flow change. */
export function stateFolder(root) {
  return `${root}/${contract.project_marker.split("/")[0]}/state/claude`;
}

/**
 * One refresh cycle of the layer: the project root of each agent that has one, and the status of each root.
 * An agent with no folder, outside a project or without the binary is in neither map.
 * @param {{address: string, cwd: string|null}[]} agents
 * @param {Parameters<typeof layerRoot>[1]} io
 * @returns {Promise<{byAgent: Map<string, string>, flows: Map<string, object>}>}
 */
export async function layerCycle(agents, io) {
  const byAgent = new Map();
  const cwds = [];
  for (const a of agents) {
    if (!a.cwd) continue;
    const root = await layerRoot(a.cwd, io);
    if (root === null) continue;
    byAgent.set(a.address, root);
    cwds.push(a.cwd);
  }
  return { byAgent, flows: await flowsByRoot(cwds, io) };
}

/** The badge of an agent row: only for an agent that belongs to a project of the layer. */
export function agentBadge(row, byAgent) {
  return byAgent.has(row.address) ? badge(row) : null;
}

/** The job name of a command row: only for a command whose parent belongs to a project of the layer. */
export function commandJob(row, byAgent) {
  return byAgent.has(row.parent) ? jobName(row) : null;
}
