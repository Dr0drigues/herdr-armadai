// Pure: which Claude Code session a terminal runs, and where its transcript is. Effects are injected.
import { readTail } from "./transcript.js";

/** The only session file the mod reads: `<config>/sessions/<pid>.json`, for a pid that is a positive integer. */
export function sessionFile(configDir, pid) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error("not a pid");
  return `${configDir}/sessions/${pid}.json`;
}

/** Claude Code names a project folder after the cwd with every "/" and "." replaced by "-". */
export function transcriptPath(configDir, cwd, sessionId) {
  return `${configDir}/projects/${cwd.replace(/[/.]/g, "-")}/${sessionId}.jsonl`;
}

/**
 * The session of a terminal, by the pid of its foreground process: `{sessionId, cwd, version}` or
 * `{none: "absent"}`. There is no fallback by cwd: no pid match, no session.
 * @param {string} address
 * @param {{get: (address: string) => Promise<string|null>, readSession: (pid: number) => Promise<string|null>}} io
 *   `get` gives the JSON text that describes the terminal, `readSession` the text of the session file of a pid.
 */
export async function sessionFor(address, { get, readSession }) {
  const absent = { none: "absent" };
  try {
    const pid = JSON.parse((await get(address)) ?? "null")?.foreground?.pid;
    if (!Number.isInteger(pid) || pid <= 0) return absent;
    const s = JSON.parse((await readSession(pid)) ?? "null");
    if (s?.pid !== pid) return absent;
    if (typeof s.sessionId !== "string" || !/^[\w-]+$/.test(s.sessionId))
      return absent;
    if (typeof s.cwd !== "string" || s.cwd === "") return absent;
    return {
      sessionId: s.sessionId,
      cwd: s.cwd,
      version: typeof s.version === "string" ? s.version : null,
    };
  } catch {
    return absent;
  }
}

/**
 * Token metrics of a terminal's Claude Code session, or `{none: "absent"}`.
 * @param {{tail: (path: string) => Promise<string|null>}} io `tail` gives the last 4 MiB of a file
 */
export async function metricsFor(
  address,
  { get, readSession, tail, configDir },
) {
  const s = await sessionFor(address, { get, readSession });
  if (s.none) return s;
  const text = await tail(transcriptPath(configDir, s.cwd, s.sessionId)).catch(
    () => null,
  );
  if (text === null) return { none: "absent" };
  const m = readTail(text);
  return { ...m, version: m.version ?? s.version };
}
