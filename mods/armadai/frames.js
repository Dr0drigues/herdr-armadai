// Pure: which image each view shows, and how far a working ship has drifted. No clock, no host import.

/** The ship of each Herdr status; a status with no ship (`unknown`) draws none. */
export const SHIPS = {
  idle: "anchor",
  working: "sail",
  blocked: "flag",
  done: "port",
};
/** The motions of a ship by status: only a working ship moves (pitch, waves under its hull); a blocked one is still, its red sail says it, so a panel with none runs no `.loop` (Q20). */
export const MOTION = {
  idle: Object.freeze([]),
  working: Object.freeze(["bob", "waves"]),
  blocked: Object.freeze([]),
  done: Object.freeze([]),
};

/** The motions of a ship in this status; `[]` for an unknown status. */
export function shipMotion(status) {
  return Object.hasOwn(MOTION, status) ? MOTION[status] : [];
}

/** Loop periods in ms. The only animations the views play (CPU bound, Q16); Herdr's minimum is 100. */
export const ANIM = { bob: 2400, waves: 3000, spark: 800 };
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
