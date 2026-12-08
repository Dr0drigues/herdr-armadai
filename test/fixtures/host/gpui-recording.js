// Test double of "gpui-kit" and "gpui-base" that records: `.when` honours its condition and every `.loop(prop)`
// is pushed to globalThis.__loops, so a test can say which animations a render asks for.
const builder = () =>
  new Proxy(() => {}, {
    get: (_t, k) => {
      if (k === "when")
        return (cond, f) => {
          if (cond) f(builder());
          return builder();
        };
      if (k === "loop")
        return (prop) => {
          globalThis.__loops.push(prop);
          return builder();
        };
      return () => builder();
    },
    apply: () => builder(),
  });
export const div = builder;
export const image = builder;
export const h_flex = builder;
export const v_flex = builder;
export class View {}
