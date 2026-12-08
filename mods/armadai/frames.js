// Pure: which image each view shows, and how far a working ship has drifted. No clock, no host import.
import { LOOT } from "./labels.js";

/** The ship of each Herdr status; a status with no ship (`unknown`) draws none. */
export const SHIPS = {
  idle: "anchor",
  working: "sail",
  blocked: "flag",
  done: "port",
};
/** Loop periods in ms. The only animations the views play (CPU bound, Q16); Herdr's minimum is 100. */
export const ANIM = { fade: 1600, bob: 2400, waves: 3000, spark: 800 };
/** A working ship drifts from the port to DRIFT_MAX_PX, which it reaches after DRIFT_FULL_MS in the state. */
export const DRIFT_MAX_PX = 20;
export const DRIFT_FULL_MS = 600000;
/** The single-image files by role. The loot name comes from labels.js, which alone holds that word. */
export const ICONS = {
  gauge: "gauge.svg",
  loot: `${LOOT}.svg`,
  waves: "waves.svg",
  port: "port.svg",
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

/** How far from port a working ship has drifted: 0 at 0 ms, DRIFT_MAX_PX from DRIFT_FULL_MS on, null -> 0. */
export function drift(inStateMs) {
  if (inStateMs == null) return 0;
  return DRIFT_MAX_PX * Math.min(1, Math.max(0, inStateMs) / DRIFT_FULL_MS);
}
