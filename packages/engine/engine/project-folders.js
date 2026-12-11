// @ts-check
// The engine's one door to the project domain's folder readers (npm-workspaces.js, a utility): the engine may not
// require the domain's entry (scripts/layers.js), and each deep import into it is counted (scripts/deep-imports.json).
// - subfolders(dir, keep): a folder's project subfolders, one level down (dot folders and node_modules aside).
// - workspaceFolders(dir, pkg): the folders an npm workspaces root names (#141).
// - projectSubfolders(dir, keep), isDependencyFolder(name) (#575): subfolders without the dependency ones (vendor/).
// Read by deps-cache.js (#510, #599), test-commands.js and python-deps.js (#575).

const {
  isDependencyFolder,
  projectSubfolders,
  subfolders,
  workspaceFolders,
} = require('../domains/project/npm-workspaces');

module.exports = {
  isDependencyFolder,
  projectSubfolders,
  subfolders,
  workspaceFolders,
};
