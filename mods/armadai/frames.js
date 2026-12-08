// Pure: which image each view shows, and how far a working ship has drifted. No clock, no host import.

/** The ship of each Herdr status; a status with no ship (`unknown`) draws none. */
export const SHIPS = {
  idle: "anchor",
  working: "sail",
  blocked: "flag",
  done: "port",
};
/** The motions of a ship by status: only a ship that works or waits moves, so a panel with none runs no `.loop` (Q20). */
export const MOTION = {
  idle: Object.freeze([]),
  working: Object.freeze(["fade", "bob", "waves"]),
  blocked: Object.freeze(["fade"]),
  done: Object.freeze([]),
};

/** The motions of a ship in this status; `[]` for an unknown status. */
export function shipMotion(status) {
  return Object.hasOwn(MOTION, status) ? MOTION[status] : [];
}

/** Loop periods in ms. The only animations the views play (CPU bound, Q16); Herdr's minimum is 100. */
export const ANIM = { fade: 1600, bob: 2400, waves: 3000, spark: 800 };
/** A working ship drifts up to DRIFT_MAX_PX, which it reaches after DRIFT_FULL_MS in the state. */
export const DRIFT_MAX_PX = 20;
export const DRIFT_FULL_MS = 600000;
/** The waves show at least this wide from the first render of a working ship, so they are never a 0 px clip. */
export const TRAIL_MIN_PX = 12;
/** The single-image files by role. */
export const ICONS = {
  gauge: "gauge.svg",
  chest: "chest.svg",
  waves: "waves.svg",
};

/** `light/<name>` or `dark/<name>`, relative to the mod's folder. */
export function asset(name, dark) {
  return `${dark ? "dark" : "light"}/${name}`;
}

/** The two images of a ship, `light/ship-sail-1.svg`-style, or null for a status with no ship. */
export function shipFrames(status, dark) {
  if (!Object.hasOwn(SHIPS, status)) return null;
  return [1, 2].map((n) => asset(`ship-${SHIPS[status]}-${n}.svg`, dark));
}

/** The cannon and its spark while the command runs; the spark is absent once it is finished. */
export function fuseFrames(running, dark) {
  return {
    cannon: asset("cannon.svg", dark),
    spark: running ? asset("spark.svg", dark) : null,
  };
}

/** How far a working ship has drifted: 0 at 0 ms, DRIFT_MAX_PX from DRIFT_FULL_MS on, null -> 0. */
export function drift(inStateMs) {
  if (inStateMs == null) return 0;
  return DRIFT_MAX_PX * Math.min(1, Math.max(0, inStateMs) / DRIFT_FULL_MS);
}

/** The width of the waves to the left of a working ship: TRAIL_MIN_PX at first, then the drift once it is wider. */
export function trailWidth(inStateMs) {
  return Math.max(TRAIL_MIN_PX, drift(inStateMs));
}
