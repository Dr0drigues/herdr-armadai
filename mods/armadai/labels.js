// Pure: the words and numbers the views show (labels fixed by Q4, in English).

export const ABSENT = "—";
export const SECTIONS = {
  agents: "Agents",
  commands: "Long commands",
  metrics: "Metrics",
};
/** The window's close button. */
export const CLOSE = "Close";
export const STATES = ["working", "blocked", "done", "idle"];

/** `running`, `finished (exit <n>)`, or `finished` when the exit code is not known. */
export function commandState(row) {
  if (row.running) return "running";
  return row.exitCode == null ? "finished" : `finished (exit ${row.exitCode})`;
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

/** `working 3m 05s · idle 40s`, in a fixed state order, only states with time; ABSENT when none. */
export function stateTimes(totals) {
  const parts = STATES.filter((s) => (totals?.[s] ?? 0) > 0).map(
    (s) => `${s} ${formatDuration(totals[s])}`,
  );
  return parts.length ? parts.join(" · ") : ABSENT;
}
