// Screenshot seed of the Run screen (--view run): a live simulated run started from the Start panel
// (--workflow, --pipeline, --then, --input), its gates approved as they come but the one of --stop-at,
// where it captures, with demo screenshots (not with --no-demo-shots) and a scratch workspace (#201).
// `live`: no finished run is recorded, the default --wait is longer, --stop-at and --input apply.
// --workflow backlog-refresh.yaml: the project is a clone of a local folder with no remote (#63), so
// --stop-at no_platform_repo shows the gate that stops the run before the review.
// --mode ci-wait (#184): a simulated Remote Feature run whose PR has no check registered yet
// (mockSequences.probes: every pr_checks poll of the step ci answers none), captured once its Merge
// station says "waiting for the PR's checks (none yet)"; started with api.startRun, as the E2E steps do,
// since the Start panel has no probe scenario.
// --workflow release.yaml (#224): the project is a repository with one product tagged v1.0.0 and three
// merged issues since, so --stop-at ship shows the Ship gate with the drafted release notes.

const fs = require('fs');
const path = require('path');
const { demoEvidence, gitRepo, writeDemoPackage } = require('../helpers');

// #63: the project's folder as a clone whose `origin` is a local folder that is on no platform
function demoLocalOrigin(ws, folder) {
  const source = path.join(ws.root, 'my-projects', 'demo-app');
  gitRepo(source)(['init', '-q', '-b', 'main']);
  const git = gitRepo(folder);
  git(['init', '-q', '-b', 'main']);
  git(['remote', 'add', 'origin', source]);
}

// #166: --stop-at dependency_gate shows the "New dependency" gate with demo facts (the simulation-only hook
// CRAFTORIO_E2E_DEPENDENCY_CHANGES, engine/simulation.js): a clean new direct package, a typosquat with an
// install script and few downloads, and a clean version bump (listed with no warning)
const clean = { publishedDaysAgo: 2000, weeklyDownloads: 2000000, maintainerChangedDaysAgo: null, signatures: 'valid', advisories: [], installScript: null };
const DEMO_DEPENDENCY_CHANGES = [
  { name: 'zod', version: '3.23.8', from: null, direct: true, reason: 'validate the /health endpoint\'s query parameters', registry: clean, alternatives: [] },
  { name: 'lodahs', version: '1.0.2', from: null, direct: true, reason: 'deep-merge the config objects',
    registry: { ...clean, publishedDaysAgo: 6, weeklyDownloads: 41, maintainerChangedDaysAgo: 3, installScript: 'node setup.js' }, alternatives: ['lodash', 'structuredClone'] },
  { name: 'express', version: '4.21.2', from: '4.19.2', direct: true, reason: 'bump express to 4.21.2', registry: clean, alternatives: [] },
];

// #224: --workflow release.yaml --stop-at ship shows the Ship gate with the release notes the notes step
// drafted: the project declares one product (`app`, with an English changelog and its pt-BR translation),
// tagged v1.0.0, then three merged issues since, one with a changeset and two without (the gate lists them)
const RELEASE_MANIFEST = [
  'version: 1', 'products:',
  '  - id: app', '    folder: .', '    tag_prefix: "v"', '    version_command: node bump.js',
  '    changelog: [CHANGELOG.md, CHANGELOG.pt-BR.md]', '',
].join('\n');
const RELEASE_COMMITS = [
  ['Health endpoint for the load balancer (#41)', { 'server.js': '// health\n', '.changeset/health-41.md': '---\n"demo-app": minor\n---\n\nA /health endpoint the load balancer can poll.\n' }],
  ['Dark mode keeps the chosen accent colour (#42)', { 'theme.js': '// accent\n' }],
  ['Fix the date filter of the orders list (#43)', { 'orders.js': '// filter\n' }],
];

function demoReleaseRepo(ws, folder) {
  const origin = path.join(ws.root, 'my-projects', 'demo-app.git');
  gitRepo(path.dirname(origin))(['init', '-q', '--bare', '-b', 'main', origin]);
  const git = gitRepo(folder);
  git(['init', '-q', '-b', 'main']);
  git(['remote', 'add', 'origin', origin]);
  const write = (files) => Object.entries(files).forEach(([name, text]) => {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  });
  write({
    '.craftorio/project.yaml': RELEASE_MANIFEST,
    'bump.js': '// a simulation never runs it\n',
    'check.js': '\n',
    '.changeset/README.md': 'Pending changes, one file each.\n',
    'CHANGELOG.md': '---\ntranslation: CHANGELOG.pt-BR.md\n---\n\n# Changelog\n\n## [1.0.0] - 2026-11-01\n\nFirst release.\n\n### Added\n- Orders list (#1).\n',
    'CHANGELOG.pt-BR.md': '---\nsource: CHANGELOG.md (English)\n---\n\n# Changelog\n\n## [1.0.0] - 2026-11-01\n\nPrimeira release.\n\n### Adicionado\n- Lista de pedidos (#1).\n',
  });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: 'demo-app', private: true, version: '1.0.0', scripts: { start: 'node server.js' } }, null, 2));
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'Release 1.0.0'], '2026-11-01T10:00:00Z');
  git(['tag', 'v1.0.0']);
  RELEASE_COMMITS.forEach(([title, files], i) => {
    write(files);
    git(['add', '-A']);
    git(['commit', '-q', '-m', `${title}\n\nCloses #${41 + i}`], `2026-11-${10 + i}T10:00:00Z`);
  });
  git(['push', '-q', 'origin', 'main', 'v1.0.0']);
}

function seed({ args, project, ws }) {
  writeDemoPackage(project.folder);
  if (args.workflow === 'backlog-refresh.yaml') demoLocalOrigin(ws, project.folder);
  if (args.workflow === 'release.yaml' && project.folder) demoReleaseRepo(ws, project.folder);
  if (args.stopAt === 'dependency_gate') process.env.CRAFTORIO_E2E_DEPENDENCY_CHANGES = JSON.stringify(DEMO_DEPENDENCY_CHANGES);
}

// #184: the run polls its PR's checks with none registered; the capture waits for the station's words
const CI_WAIT_TEXT = "waiting for the PR's checks";

async function openCiWait(page) {
  const { args, js, pause, project } = page;
  await js(`
    await api.setSettings({ simulationMode: true });
    const out = await api.startRun({
      file: 'feature.yaml', mock: true, projectId: ${JSON.stringify(project.id)},
      inputs: { task: 'Add a /health endpoint', repo_path: ${JSON.stringify(project.folder)}, mode: 'remote' },
      mockSequences: { probes: { ci: ['none'] } },
    });
    if (!out?.runId) throw new Error('the run did not start: ' + JSON.stringify(out));
    // The start reply can arrive before the renderer receives the first run event.
    const end = Date.now() + 10000;
    while (!state.runs.has(out.runId) && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 100));
    if (!state.runs.has(out.runId)) throw new Error('the simulated run never appeared in the renderer');
    window.showRun(out.runId, { running: true });`);
  const approve = setInterval(() => js(`
    document.querySelector('#run-gates:not(.hidden) .run-gate button[data-gate-confirm]:not(:disabled), #run-gates:not(.hidden) .run-gate .run-gate-actions button[data-choice]:not(:disabled), #run-gates:not(.hidden) .run-gate .run-gate-actions button[data-answer="true"]:not(:disabled)')?.click();`).catch(() => {}), 1000);
  try {
    let shown = false;
    for (const end = Date.now() + Math.max(args.wait, 60000); !shown && Date.now() < end;) {
      await pause(1000);
      // A hidden capture window can defer the animation frame that paints the latest CI event.
      shown = await js(`window.renderRunScreen(); return [...document.querySelectorAll('[data-testid="run-station"]')].some((s) => s.textContent.includes(${JSON.stringify(CI_WAIT_TEXT)}))`);
    }
    if (!shown) throw new Error('the run never waited for its PR\'s checks');
    await pause(1000);
  } finally {
    clearInterval(approve);
  }
}

async function open(page) {
  if (page.args.mode === 'ci-wait') return openCiWait(page);
  const { args, js, pause, project, runDirs } = page;
  // a live simulated run started from the Start panel; gates are approved as they come
  await js(`
    // a pipeline is the Start panel's option "pipe:<file>" (start-drawer.js); never an Electron
    // argument: one with a colon makes Electron exit before this script runs
    await api.setSettings({ simulationMode: true, lastWorkflow: ${JSON.stringify(args.pipeline ? `pipe:${args.pipeline}` : args.workflow)} });
    openDrawer(); // #412: Start left the top bar
    await new Promise((r) => setTimeout(r, 500));
    document.querySelector('#project-select').value = ${JSON.stringify(project.id)};
    // the workflow's main field: in-task, or another one (backlog-refresh's focus)
    document.querySelector('#inputs-form [data-testid="start-main-input"]').value = 'Add a /health endpoint';
    for (const [k, val] of Object.entries(${JSON.stringify(args.inputs)})) {
      const el = document.getElementById('in-' + k);
      if (!el) throw new Error('the workflow has no input ' + k);
      el.value = val;
    }
    document.querySelector('#mock-toggle').checked = true;
    if (${JSON.stringify(args.then || '')}) drawerChain().set({ action: 'workflow', workflow: ${JSON.stringify(args.then || '')} });
    if (!document.body.classList.contains('sim-mode')) throw new Error('simulation mode is off: refusing to start a real run');
    document.querySelector('#btn-start').click();`);
  // --stop-at: that step's gate stays open and the capture happens once it shows
  const approve = setInterval(() => js(`
    for (const card of document.querySelectorAll('#run-gates:not(.hidden) .run-gate')) {
      if (${JSON.stringify(args.stopAt || '')} && card.querySelector('.run-gate-head')?.textContent.includes(${JSON.stringify(`step: ${args.stopAt}`)})) continue;
      card.querySelector('button[data-gate-confirm]:not(:disabled), .run-gate-actions button[data-choice]:not(:disabled), .run-gate-actions button[data-answer="true"]:not(:disabled)')?.click();
      break;
    }`).catch(() => {}), 1000);
  try {
    if (args.stopAt) {
      let shown = false;
      for (const end = Date.now() + Math.max(args.wait, 45000); !shown && Date.now() < end;) {
        await pause(1000);
        shown = await js(`return [...document.querySelectorAll('#run-gates .run-gate-head')].some((h) => h.textContent.includes(${JSON.stringify(`step: ${args.stopAt}`)}))`);
      }
      if (!shown) throw new Error(`the run never waited at ${args.stopAt}`);
      // demo screenshots in the live run, for its gate's Artifacts panel and the viewer
      const live = runDirs()[0];
      if (live && args.demoShots) {
        await demoEvidence(page, live);
        await js(`ArtifactsPanel.refreshRun(${JSON.stringify(path.basename(live))}); window.mountGateScenarios?.(document)`);
      }
      // a live run with a worktree has a scratch workspace (#201; a simulated run has none): a few
      // demo files, for the Run screen's "Scratch workspace" line
      if (live) {
        for (const [rel, text] of [['workspace/skills/code-review/SKILL.md', '# Code review\n'], ['workspace/workflows/software-development.yaml', 'name: demo\n'], ['user-data/Local State', '{}']]) {
          fs.mkdirSync(path.dirname(path.join(live, 'scratch', rel)), { recursive: true });
          fs.writeFileSync(path.join(live, 'scratch', rel), text.repeat(400));
        }
        await js('scratchOfRun.clear(); renderRunSummary()');
      }
      await pause(2500); // the gate's Artifacts panel and changed files load
    } else await pause(args.wait);
  } finally {
    clearInterval(approve);
  }
}

module.exports = {
  live: true,
  modes: ['ci-wait'],
  open,
  seed,
};
