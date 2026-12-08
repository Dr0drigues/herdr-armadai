// Test double of "gpui-kit" and "gpui-base" that records: `.when` honours its condition and every `.loop(prop)`
// is pushed to globalThis.__loops (and, with its policy, to __calls), so a test can say which animations a render asks for. Any other call is
// pushed to globalThis.__calls (when a test sets it) as [name, ...args], so a test can read the layout.
const builder = () =>
  new Proxy(() => {}, {
    get: (_t, k) => {
      if (k === "when")
        return (cond, f) => {
          if (cond) f(builder());
          return builder();
        };
      if (k === "loop")
        return (prop, policy) => {
          globalThis.__loops.push(prop);
          globalThis.__calls?.push(["loop", prop, policy]);
          return builder();
        };
      return (...args) => {
        globalThis.__calls?.push([k, ...args]);
        return builder();
      };
    },
    apply: () => builder(),
  });
export const div = builder;
export const image = (...args) => {
  globalThis.__calls?.push(["image", ...args]);
  return builder();
};
export const h_flex = builder;
export const v_flex = builder;
export class View {}
