// Steps of features/142-project-wizard-repository-workflows.feature (#142): a repository with its own workflows
// (.craftorio/workflows/*.yaml, declared by file in .craftorio/project.yaml) uses them, and the wizard's step 3 does
// not ask which of the app's workflows to use. Acceptance tests, written before the code. Reuses the wizard's steps
// (onboarding.steps.js), the Definitions page's acceptance (fronts/build/features/steps/workflows-repository.steps.js:
// "the workflow {string} is (not) accepted", "I accept the workflow {string}"), "I open {string} in the sidebar"
// (app.steps.js) and "I continue the onboarding of the project {string} from the Projects screen" (projects.steps.js).
// Locators are roles and data-testid only (skills/ui-conventions).
//
// What the screens expose (NEW, to be added by #142):
// - step 3 (wizard-analysis), a repository with workflows of its own:
//   - data-testid="wizard-repo-workflows": the "Repository workflows" ("Workflows do repositório") section, its
//     heading (role heading) saying so, shown instead of the two ways in (wizard-workflows-choice-analyze /
//     -manual) and the app's workflow rows (wizard-workflow, wizard-workflow-tile);
//   - data-testid="wizard-repo-workflow": one row per repository workflow, data-file="<name>.yaml" (the file's
//     basename, what workflows:accept takes), data-accepted="true|false" (accepted at the checkout's HEAD), holding
//     its name and, when not accepted, a role="button" "Review and accept" ("Revisar e aceitar",
//     data-act="review-accept" data-file, as in fronts/build/test/project-wizard/project-wizard-repo-workflows-142.test.js): it
//     leads to Workflows › Definitions on that workflow of the imported project, as #40's wizard-default-review-accept does;
//   - data-testid="wizard-also-app-workflows": the option "Also use the app's workflows" ("Usar também os do app"),
//     a role="checkbox" (or "switch") named so, not checked by default;
//   - with no repository workflow, no wizard-repo-workflows at all: the two ways in as today.
// - the review (wizard-review), inside its project card: one data-testid="wizard-review-workflow" per repository
//   workflow, data-file and
//   data-accepted as on step 3, its text naming the workflow and saying "Accepted" or that it needs review
//   ("Needs review" / "Review and accept").
//
// The repository: a local git repository under the scenario's scratch folder (file:// URL, as onboarding.steps.js's),
// its manifest declaring only its own workflows by file, each a copy of the bundled feature.yaml under its name
// (as project-workflow-kinds.steps.js's #40 repository does), one commit, no `default`. A repository workflow is
// accepted per project and per commit (projects/<id>.json acceptedWorkflows), so a scenario accepts one the
// owner's way: Review and accept on step 3, Accept on Definitions, then Continue on the Projects screen.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('./fixtures');
const { fileOf } = require('../support/workflows');

const root = path.join(__dirname, '..', '..');
const LOAD_TIMEOUT = 30000;
// the access check (git ls-remote, up to 30 s in the engine) and a local clone
const IMPORT_TIMEOUT = 45000;

const visible = (locator) => locator.filter({ visible: true });
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// a git repository with one commit holding `files` (fixed identity, no machine config)
function makeRepository(scratch, name, files) {
  const folder = path.join(scratch, 'folders', name);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
    fs.writeFileSync(path.join(folder, rel), text);
  }
  const config = path.join(scratch, 'empty.gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_AUTHOR_DATE: '2026-10-01T10:00:00Z', GIT_COMMITTER_DATE: '2026-10-01T10:00:00Z' };
  const git = (args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: folder, env, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'Declare the repository workflows']);
  return pathToFileURL(folder).href;
}

// the repository's own copy of the bundled feature.yaml under `own`
const ownCopy = (own) => fs.readFileSync(path.join(root, 'workflows', 'feature.yaml'), 'utf8').replace(/^(\s*name:\s*)feature\s*$/m, `$1${own}`);

Given('a local git repository whose manifest declares its own workflows {string} and {string} is ready to import', async ({ e2e }, a, b) => {
  if (!e2e.scratch) throw new Error('no scratch folder: open the app first');
  const stems = [a, b].map((n) => fileOf(n).replace(/\.yaml$/, ''));
  e2e.localRepo = makeRepository(e2e.scratch, 'repo-flows', {
    'README.md': '# repo-flows\n',
    'package.json': JSON.stringify({ name: 'repo-flows', private: true, scripts: { test: 'node -e ""' } }, null, 2),
    '.craftorio/project.yaml': [
      'version: 1',
      'workflows:',
      ...stems.flatMap((s) => [`  - name: ${s}`, `    file: workflows/${s}.yaml`, '    category: solo']),
      '',
    ].join('\n'),
    ...Object.fromEntries(stems.map((s) => [`.craftorio/workflows/${s}.yaml`, ownCopy(s)])),
  });
});
