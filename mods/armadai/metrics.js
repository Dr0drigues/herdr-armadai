// Pure: time per state, and command durations. `now` is always passed in.

export function createStateClock() {
  return { last: null, states: {}, totals: {} };
}

/** Returns a new clock: the time since the previous tick goes to the state each agent had then. */
export function tick(clock, agents, now) {
  const totals = {};
  for (const [address, byState] of Object.entries(clock.totals)) {
    totals[address] = { ...byState };
  }
  if (clock.last !== null) {
    for (const [address, state] of Object.entries(clock.states)) {
      totals[address] ??= {};
      totals[address][state] =
        (totals[address][state] ?? 0) + (now - clock.last);
    }
  }
  const states = Object.fromEntries(agents.map((a) => [a.address, a.status]));
  return { last: now, states, totals };
}

/**
 * Milliseconds a command has taken. The start is created_ms when Herdr gives it, else `firstSeenMs`
 * (when the mod first saw it). The end of a finished command is finished_ms, else `firstFinishedMs`
 * (when the mod first saw it finished). Null when either is unknown.
 */
export function commandDuration(
  row,
  now,
  firstSeenMs = null,
  firstFinishedMs = null,
) {
  const start = row.startedMs ?? firstSeenMs;
  const end = row.running ? now : (row.endedMs ?? firstFinishedMs);
  return start == null || end == null ? null : end - start;
}
