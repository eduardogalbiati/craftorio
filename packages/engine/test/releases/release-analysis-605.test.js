// #605: a deploy of the main branch (#581 `publishes`) and how versions are cut are two facts. A main branch that
// deploys says what reaches the clients and when; the versions' own pace (a tag-triggered release at each milestone,
// a scheduled release, a release tool) still names the flow. With no version at all, a deploy of main is "each
// change" (per-merge); where work enters another branch first (develop goes up to main), somebody decides when it
// goes up, so a deploy of main is not "each change". `publishes` stays as #581 left it in every case.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { analyzeReleaseProcess } = require('../../domains/releases/release-analysis');
const { makeCase } = require('../fixtures/team-repos');

function tmp(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

function folderWith(t, files = {}) {
  const dir = tmp(t, 'ra-605-');
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const DEPLOY = '.github/workflows/deploy.yml';
// an image pushed on each push to main, its line 11
const DEPLOY_MAIN = [
  'name: deploy',
  'on:',
  '  push:',
  '    branches: [main]',
  'jobs:',
  '  ship:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - run: docker build -t ghcr.io/acme/app .',
  '      - run: docker push ghcr.io/acme/app',
].join('\n') + '\n';

const RELEASE = '.github/workflows/release.yml';
const releaseOn = (...on) => [
  'name: release',
  'on:',
  ...on,
  'jobs:',
  '  release:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - run: gh release create "$GITHUB_REF_NAME" --generate-notes',
].join('\n') + '\n';

const at = (out) => (out.publishes || []).map((p) => `${p.file}:${p.line}`);

test('#605 deploy only: main deploys and no version is cut, each change reaches the clients (per-merge)', async (t) => {
  const out = await analyzeReleaseProcess(folderWith(t, { [DEPLOY]: DEPLOY_MAIN }), { tags: [] });
  assert.equal(out.flow, 'per-merge');
  assert.deepEqual(at(out), [`${DEPLOY}:11`]);
});

test('#605 deploy and milestones: main deploys, a version is cut by a tag at each milestone (milestone)', async (t) => {
  const dir = folderWith(t, { [DEPLOY]: DEPLOY_MAIN, [RELEASE]: releaseOn('  push:', "    tags: ['v*']") });
  const out = await analyzeReleaseProcess(dir, { tags: ['v1.0.0', 'v1.1.0', 'v2.0.0'] });
  assert.equal(out.flow, 'milestone', 'the versions\' own pace wins over the deploy of main');
  assert.deepEqual(at(out), [`${DEPLOY}:11`], 'what reaches the clients stays as #581 left it');
});

test('#605 deploy and a schedule: main deploys, a version is cut every two weeks (train)', async (t) => {
  const dir = folderWith(t, { [DEPLOY]: DEPLOY_MAIN, [RELEASE]: releaseOn('  schedule:', "    - cron: '0 9 1,15 * *'") });
  const out = await analyzeReleaseProcess(dir, { tags: ['v1.0.0', 'v1.1.0'] });
  assert.equal(out.flow, 'train', 'the schedule wins over the deploy of main');
  assert.equal(out.pieces.schedule, true);
  assert.deepEqual(at(out), [`${DEPLOY}:11`]);
});

test('#605 a tool that cuts the versions: main deploys and semantic-release tags each change (per-merge)', async (t) => {
  const dir = folderWith(t, { [DEPLOY]: DEPLOY_MAIN, '.releaserc.json': '{ "branches": ["main"] }\n' });
  const out = await analyzeReleaseProcess(dir, { tags: ['v1.0.0', 'v1.0.1', 'v1.1.0'] });
  assert.equal(out.flow, 'per-merge');
  assert.deepEqual(at(out), [`${DEPLOY}:11`]);
});

for (const [name, file, line] of [['git-flow', DEPLOY, 11], ['git-flow-other-names', '.github/workflows/ship.yml', 10]]) {
  test(`#605 ${name}: work enters another branch first and goes up to the one that deploys, not each change`, async (t) => {
    const dir = tmp(t, `ra-605-${name}-`);
    makeCase(name, dir, { cfgDir: tmp(t, 'ra-605-gitcfg-') });
    const out = await analyzeReleaseProcess(dir);
    assert.notEqual(out.flow, 'per-merge', 'somebody decides when the work branch goes up to production');
    assert.equal(at(out).includes(`${file}:${line}`), true, `publishes: ${JSON.stringify(at(out))}`);
  });
}
