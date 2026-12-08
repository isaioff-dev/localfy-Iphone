const noop = () => {};
export const App = { addListener: () => Promise.resolve({ remove: noop }), getLaunchUrl: () => Promise.resolve(null), minimizeApp: noop, exitApp: noop };
