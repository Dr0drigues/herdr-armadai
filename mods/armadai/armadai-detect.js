// Pure: is a cwd inside an ArmadAI project, and is the binary there. Effects are injected, nothing here
// imports the host. The layer stays invisible and inert until a first project root is found.
import contract from "./armadai-contract.js";

const MAX_UP = 12;

function markerPath(dir) {
  return `${dir === "/" ? "" : dir}/${contract.project_marker}`;
}

/**
 * Root of the ArmadAI project of a cwd: the cwd, then at most 12 parents, stopping at home (included).
 * Cached per cwd; the caller clears the cache when the view opens. A read that fails counts as absent.
 * @param {string} cwd
 * @param {{read: (path: string) => Promise<string|null>, home: string, cache: Map<string, string|null>}} io
 */
export async function projectRoot(cwd, { read, home, cache }) {
  if (cache.has(cwd)) return cache.get(cwd);
  const top = home.length > 1 ? home.replace(/\/+$/, "") : home;
  let root = null;
  let dir = cwd;
  for (let level = 0; level <= MAX_UP; level++) {
    const text = await read(markerPath(dir)).catch(() => null);
    if (text !== null) {
      root = dir;
      break;
    }
    if (dir === top || dir === "/") break;
    dir = dir.slice(0, dir.lastIndexOf("/")) || "/";
  }
  cache.set(cwd, root);
  return root;
}

/**
 * The binary check, once, only after a first root is found (cwd = that root). `memo.ready` keeps the answer.
 * @param {string} root
 * @param {{runArmadai: (args: string[], cwd: string) => Promise<{code: number}>, memo: {ready?: boolean}}} io
 */
export async function binaryReady(root, { runArmadai, memo }) {
  if (memo.ready === undefined)
    memo.ready = await runArmadai(["--version"], root).then(
      (r) => r.code === 0,
      () => false,
    );
  return memo.ready;
}

/** The root the layer works on for a cwd, or null: no project, or no binary. No project means no call. */
export async function layerRoot(cwd, { read, runArmadai, home, cache, memo }) {
  const root = await projectRoot(cwd, { read, home, cache });
  if (root === null) return null;
  return (await binaryReady(root, { runArmadai, memo })) ? root : null;
}
