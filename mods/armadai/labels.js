// Pure: the words and numbers the views show (labels fixed by Q4 and the pirate theme of Q12, in English).

export const ABSENT = "—";
/** The state words of the theme, by Herdr status; a status with no word (`unknown`) shows as Herdr names it. */
export const STATE_WORDS = {
  idle: "at anchor",
  working: "under sail",
  blocked: "flag up",
  done: "in port",
};
export const NEEDS_YOU = "needs you";
export const SECTIONS = {
  agents: "Fleet",
  commands: "Cannons",
  metrics: "Hold",
  flows: "Chart",
};
export const FUSE_LIT = "fuse lit";
export const FUSE_OUT = "fuse out";
export const CONTEXT = "context";
export const LOOT = "loot";
/** The fixed line under Metrics: what the token counts cover. */
export const TRANSCRIPT_LIMIT =
  "last 4 MiB of the transcript; totals are not complete";
export const NO_SESSION = "no session found in ~/.claude";
/** The window's close button. */
export const CLOSE = "Close";
export const STATES = ["working", "blocked", "done", "idle"];

/** The word of a status: the theme's, else the status itself. */
export function stateWord(status) {
  return Object.hasOwn(STATE_WORDS, status) ? STATE_WORDS[status] : status;
}

/** `fuse lit`, `fuse out (exit <n>)`, or `fuse out` when the exit code is not known. */
export function commandState(row) {
  if (row.running) return FUSE_LIT;
  return row.exitCode == null ? FUSE_OUT : `${FUSE_OUT} (exit ${row.exitCode})`;
}

/** Window title: `<agent or command name>, <state>`. */
export function windowTitle(name, state) {
  return `${name}, ${state}`;
}

/** `42s`, `3m 05s`, `1h 02m`; ABSENT when the duration is unknown. */
export function formatDuration(ms) {
  if (ms == null) return ABSENT;
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n) => String(n).padStart(2, "0");
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`;
  return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;
}

/** The command line of a command row, or its address when Herdr gave no argv. */
export function commandName(row) {
  return row.argv?.length ? row.argv.join(" ") : row.address;
}

/** `under sail 3m 05s · at anchor 40s`, in a fixed state order, only states with time; ABSENT when none. */
export function stateTimes(totals) {
  const parts = STATES.filter((s) => (totals?.[s] ?? 0) > 0).map(
    (s) => `${STATE_WORDS[s]} ${formatDuration(totals[s])}`,
  );
  return parts.length ? parts.join(" · ") : ABSENT;
}

/**
 * The lines shown under a Claude Code agent in Metrics. `m` is the result of `metricsFor`, or
 * undefined before the first read. A session that is not found, or a transcript with no usage,
 * gives one line; a recognised one gives the model, the context and the loot (cost), then the four counters.
 */
export function claudeLines(m) {
  if (m === undefined) return [ABSENT];
  if (m.none) return [NO_SESSION];
  if (!m.recognised)
    return [`unknown format (Claude Code ${m.version ?? ABSENT})`];
  const n = (v) => (v === null ? ABSENT : String(v));
  const cost = m.costUSD === null ? ABSENT : `$${m.costUSD.toFixed(2)}`;
  return [
    `${m.model ?? ABSENT} · ${CONTEXT} ${n(m.context)} · ${LOOT} ${cost}`,
    `input ${n(m.input)} · output ${n(m.output)} · cache read ${n(m.cacheRead)} · cache created ${n(m.cacheCreate)}`,
  ];
}
