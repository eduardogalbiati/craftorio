// A test helper (not a test): gives a bare vm sandbox the kit's icon set (#503, packages/ui-kit/icons.js), which
// the page loads early, before the kit's other scripts and the views: `Icons` on the sandbox and on its `window`.
// Usage: vm.createContext(withIcons(sandbox)) (with withI18n too: withIcons(withI18n(sandbox))).
const Icons = require('../icons.js');

function withIcons(sandbox) {
  sandbox.Icons = Icons;
  if (sandbox.window && typeof sandbox.window === 'object' && sandbox.window !== sandbox) sandbox.window.Icons = Icons;
  return sandbox;
}

module.exports = {
  Icons,
  withIcons,
};
