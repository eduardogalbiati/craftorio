// @ts-check
// #579: a run's git_platform input from its project, apart from areas/runs.js (code-health.md, 'File size
// ratchet'). projectPlatformInputs(project, file, inputs): the project's platform is its linked repository's, else
// its `origin` host's (project module's projectPlatformOf); a run whose start left git_platform empty takes it (a
// GitLab origin is never GitHub by the workflow's default), when the workflow's git_platform input accepts it.
// #39: the issue workflow's run on a project with no repository uses no platform and records `local` (an older
// copy of the workflow that does not name it keeps its own value); resumed once the project has a repository,
// it takes that one's platform. Called by runs.js as a run starts.

const path = require('path');
const { namesOf } = require('@craftorio/shared/default-workflow');
const { fits } = require('@craftorio/shared/run-inputs');
const { loadWorkflow } = require('../engine/workflow');
const { projectPlatformOf } = require('../domains/project');

// Whether the workflow has a git_platform input to fill (true when it cannot be read: the caller reports that)
function takesPlatform(file) {
  try { return !!loadWorkflow(file).inputs?.git_platform; } catch { return true; }
}

/**
 * @param {any} project
 * @param {string} file
 * @param {Record<string, any>} inputs
 * @returns {Promise<Record<string, any>>}
 */
async function projectPlatformInputs(project, file, inputs) {
  if (!project) return inputs;
  // a project with no linked repository reads its platform from git (`origin`), only for a workflow that takes
  // one: that read happens before the run is registered, so every start would wait for it (and a second start of
  // the same work in that window would not see the first)
  if (!project.repo && !takesPlatform(file)) return inputs;
  const issueRun = namesOf('issue.yaml').includes(path.basename(file, '.yaml'));
  const platform = await projectPlatformOf(project).catch(() => null);
  if (platform) {
    const asked = inputs?.git_platform;
    if (issueRun && project.repo && asked === 'local') return { ...inputs, git_platform: platform.short };
    if (asked && asked !== 'local') return inputs;
    let def = null;
    try { def = loadWorkflow(file).inputs?.git_platform; } catch { return inputs; }
    return def && fits(def, platform.short) && (!asked || issueRun) ? { ...inputs, git_platform: platform.short } : inputs;
  }
  if (!issueRun) return inputs;
  if (project.repo) return inputs?.git_platform === 'local' ? { ...inputs, git_platform: undefined } : inputs;
  const def = loadWorkflow(file).inputs?.git_platform;
  return def && fits(def, 'local') ? { ...inputs, git_platform: 'local' } : inputs;
}

module.exports = { projectPlatformInputs };
