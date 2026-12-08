// Test stub of the "herdr" module: every function forwards to the object the bench installs in globalThis.__host.
const h = () => globalThis.__host;
export const agents = () => h().agents();
export const checking = () => false;
export const closeOverlay = () => {};
export const exec = (...a) => h().exec(...a);
export const hc = (...a) => h().hc(...a);
export const home = () => h().home;
export const openOverlay = () => {};
export const panes = () => h().panes();
export const props = () => ({});
export const readTextFile = (...a) => h().readTextFile(...a);
export const run = () => {};
export const settings = () => ({ dark: globalThis.__dark === true });
export const terminals = () => h().terminals();
export const theme = () => ({});
export const watchFolder = (...a) => h().watchFolder(...a);
export const window = () => ({ visible: true });
