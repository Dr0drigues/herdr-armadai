// Test stub of "gpui-kit" and "gpui-base": a builder that accepts any chain, so main.js loads in node.
const builder = () =>
  new Proxy(() => {}, {
    get: (_t, k) =>
      k === "when"
        ? (_c, f) => {
            f(builder());
            return builder();
          }
        : () => builder(),
    apply: () => builder(),
  });
export const div = builder;
export const image = builder;
export const h_flex = builder;
export const v_flex = builder;
export class View {}
