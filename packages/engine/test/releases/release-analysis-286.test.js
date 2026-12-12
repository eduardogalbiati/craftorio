// #286: on import, the project's release process is analysed from its files (tags, .github/workflows, .gitlab-ci.yml,
// .changeset, package.json, semantic-release / release-please configs): the flow it follows, its pieces, and findings
// each with a suggested change. Acceptance tests written before the code: the module
// (packages/engine/domains/releases/release-analysis.js) is required inside each test.
// Contract assumed by these tests:
// - async analyzeReleaseProcess(folder, { tags } = {}) → { flow, pieces, findings }; `tags` the tag names (read from the
//   folder's git repository when omitted). Read-only: nothing in the folder is written. An empty folder does not throw.
// - flow: 'rc-stable' when the tags have `-rc.N` prereleases (wins); 'per-merge' when semantic-release (.releaserc*,
//   release.config.js, a "release" key in package.json) or release-please (release-please-config.json) is configured,
//   or a CI job publishes/tags on push to the main branch; 'train' when a CI release workflow runs on `schedule`;
//   'milestone' when a CI job runs on tag pushes (GitHub `on: push: tags`, GitLab `$CI_COMMIT_TAG`); else 'manual'.
// - pieces: { ci: 'github'|'gitlab'|null, ciOnTag, versioning: 'changesets'|'semantic-release'|'release-please'|'manual',
//   changelog: 'CHANGELOG.md' | the tool writing it | null, signing: checksums/signatures in a release job }.
// - findings [{ id, title, suggestion: { title, body } }], ids: no-tag-build, no-changelog, versions-out-of-sync
//   (package.json version ≠ newest stable tag, `v` ignored), prerelease-latest (rc tags and `npm publish` without --tag).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { commit, fixture, git } = require('../worktree-helpers');

const load = () => require('../../domains/releases/release-analysis');

// a temp folder holding `files` ({ relative path: text }), removed after the test
function folderWith(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const pkg = (version, extra = {}) => JSON.stringify({ name: 'demo', version, ...extra }, null, 2);

const TAG_WORKFLOW = (steps = '      - run: npm ci && npm run build\n') => `name: release
on:
  push:
    tags: ['v*']
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
${steps}`;

const MAIN_PUBLISH_WORKFLOW = `name: publish
on:
  push:
    branches: [main]
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npm publish
`;

const SCHEDULE_WORKFLOW = `name: release
on:
  schedule:
    - cron: '0 3 * * 1'
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npm publish
`;

const GITLAB_TAG = `stages: [build]
build:
  stage: build
  script:
    - npm ci
    - npm run build
  rules:
    - if: $CI_COMMIT_TAG
`;

const ids = (a) => a.findings.map((f) => f.id).sort();

// the finding `id`, with its non-empty title and suggested change
function findingOf(a, id) {
  const f = a.findings.find((x) => x.id === id);
  assert.ok(f, `finding ${id} in ${JSON.stringify(ids(a))}`);
  assert.equal(typeof f.title, 'string');
  assert.ok(f.title.trim().length > 0, `${id} has a title`);
  assert.ok(f.suggestion && typeof f.suggestion.title === 'string' && f.suggestion.title.trim().length > 0, `${id} has a suggestion title`);
  assert.ok(typeof f.suggestion.body === 'string' && f.suggestion.body.trim().length > 0, `${id} has a suggestion body`);
  return f;
}

// every file of a folder, recursively, with its contents
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return JSON.stringify(out);
}

test('#286 a GitHub workflow on tag pushes: the milestone flow, CI on tags, no finding when changelog and version agree', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(), 'package.json': pkg('1.1.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0', 'v1.1.0'] });
  assert.equal(a.flow, 'milestone');
  assert.equal(a.pieces.ci, 'github');
  assert.equal(a.pieces.ciOnTag, true);
  assert.equal(a.pieces.versioning, 'manual');
  assert.equal(a.pieces.changelog, 'CHANGELOG.md');
  assert.equal(a.pieces.signing, false);
  assert.deepEqual(ids(a), []);
});

test('#286 semantic-release configured (.releaserc.json): the per-merge flow, versioning and changelog by semantic-release, no no-tag-build', async (t) => {
  const { analyzeReleaseProcess } = load();
  const releaserc = JSON.stringify({ branches: ['main'], plugins: ['@semantic-release/commit-analyzer', '@semantic-release/release-notes-generator', '@semantic-release/changelog', '@semantic-release/npm'] });
  const dir = folderWith(t, { '.releaserc.json': releaserc, 'package.json': pkg('1.0.0') });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'per-merge');
  assert.equal(a.pieces.versioning, 'semantic-release');
  assert.equal(a.pieces.changelog, 'semantic-release');
  assert.equal(ids(a).includes('no-tag-build'), false);
  assert.equal(ids(a).includes('no-changelog'), false);
});

test('#286 semantic-release configured by a "release" key in package.json: the per-merge flow', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { 'package.json': pkg('1.0.0', { release: { branches: ['main'] } }) });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'per-merge');
  assert.equal(a.pieces.versioning, 'semantic-release');
});

test('#286 release-please configured: the per-merge flow, versioning and changelog by release-please', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, {
    'release-please-config.json': JSON.stringify({ packages: { '.': { 'release-type': 'node' } } }),
    '.release-please-manifest.json': JSON.stringify({ '.': '1.0.0' }),
    'package.json': pkg('1.0.0'),
  });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'per-merge');
  assert.equal(a.pieces.versioning, 'release-please');
  assert.equal(a.pieces.changelog, 'release-please');
});

test('#286 a CI job publishing on push to main (no tag job): the per-merge flow, and no no-tag-build (the release is built in CI)', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/publish.yml': MAIN_PUBLISH_WORKFLOW, 'package.json': pkg('1.0.0') });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'per-merge');
  assert.equal(a.pieces.ci, 'github');
  assert.equal(a.pieces.ciOnTag, false);
  assert.equal(ids(a).includes('no-tag-build'), false, JSON.stringify(ids(a)));
});

test('#286 changesets published by changesets/action on push to main: the per-merge flow, versioning by changesets, no no-tag-build', async (t) => {
  const { analyzeReleaseProcess } = load();
  const workflow = `name: release
on:
  push:
    branches: [main]
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - uses: changesets/action@v1
        with:
          publish: npm run release
`;
  const dir = folderWith(t, {
    '.github/workflows/release.yml': workflow,
    '.changeset/config.json': JSON.stringify({ changelog: '@changesets/cli/changelog', baseBranch: 'main' }),
    'package.json': pkg('1.0.0', { scripts: { release: 'changeset publish' } }),
  });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'per-merge');
  assert.equal(a.pieces.versioning, 'changesets');
  assert.equal(a.pieces.ciOnTag, false);
  assert.equal(ids(a).includes('no-tag-build'), false, JSON.stringify(ids(a)));
});

test('#286 a release workflow on a schedule: the train flow, and no no-tag-build (the release is built in CI)', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/release.yml': SCHEDULE_WORKFLOW, 'package.json': pkg('1.0.0') });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'train');
  assert.equal(ids(a).includes('no-tag-build'), false, JSON.stringify(ids(a)));
});

test('#286 -rc.N prerelease tags: the rc-stable flow, over a tag workflow', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(), 'package.json': pkg('1.0.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0-rc.1', 'v1.0.0-rc.2', 'v1.0.0'] });
  assert.equal(a.flow, 'rc-stable');
});

test('#286 tags and no release automation: the manual flow, no CI, and the no-tag-build finding', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { 'package.json': pkg('1.0.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.flow, 'manual');
  assert.equal(a.pieces.ci, null);
  assert.equal(a.pieces.ciOnTag, false);
  assert.equal(a.pieces.versioning, 'manual');
  findingOf(a, 'no-tag-build');
});

test('#286 an empty folder: the manual flow, no CI, no changelog, no throw', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t);
  const a = await analyzeReleaseProcess(dir, { tags: [] });
  assert.equal(a.flow, 'manual');
  assert.equal(a.pieces.ci, null);
  assert.equal(a.pieces.changelog, null);
  assert.equal(a.pieces.versioning, 'manual');
});

test('#286 a .gitlab-ci.yml job on $CI_COMMIT_TAG: GitLab CI on tags, the milestone flow', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.gitlab-ci.yml': GITLAB_TAG, 'package.json': pkg('1.0.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.pieces.ci, 'gitlab');
  assert.equal(a.pieces.ciOnTag, true);
  assert.equal(a.flow, 'milestone');
  assert.equal(ids(a).includes('no-tag-build'), false);
});

test('#286 changesets (.changeset/config.json): versioning and changelog by changesets, no no-changelog', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, {
    '.changeset/config.json': JSON.stringify({ changelog: '@changesets/cli/changelog', commit: false, baseBranch: 'main' }),
    '.changeset/README.md': '# Changesets\n',
    'package.json': pkg('1.0.0'),
  });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.pieces.versioning, 'changesets');
  assert.equal(a.pieces.changelog, 'changesets');
  assert.equal(ids(a).includes('no-changelog'), false);
});

test('#286 checksums in the release job: signing true', async (t) => {
  const { analyzeReleaseProcess } = load();
  const steps = '      - run: npm run build\n      - run: sha256sum dist/* > SHA256SUMS\n';
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(steps), 'package.json': pkg('1.0.0') });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.pieces.signing, true);
});

test('#286 a cosign signature in the release job: signing true', async (t) => {
  const { analyzeReleaseProcess } = load();
  const steps = '      - run: npm run build\n      - run: cosign sign-blob --yes dist/app.tgz --output-signature dist/app.tgz.sig\n';
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(steps), 'package.json': pkg('1.0.0') });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.pieces.signing, true);
});

test('#286 no CHANGELOG and no tool writing one: the no-changelog finding', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(), 'package.json': pkg('1.0.0') });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0'] });
  assert.equal(a.pieces.changelog, null);
  findingOf(a, 'no-changelog');
});

test('#286 package.json behind the newest stable tag: the versions-out-of-sync finding', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(), 'package.json': pkg('1.0.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0', 'v1.2.0'] });
  findingOf(a, 'versions-out-of-sync');
});

test('#286 package.json at the newest stable tag (a newer rc ignored, the v prefix ignored): no versions-out-of-sync', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(), 'package.json': pkg('1.2.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0', 'v1.2.0', 'v1.3.0-rc.1'] });
  assert.equal(ids(a).includes('versions-out-of-sync'), false);
});

test('#286 rc tags and a release job running npm publish without --tag: the prerelease-latest finding', async (t) => {
  const { analyzeReleaseProcess } = load();
  const steps = '      - run: npm ci\n      - run: npm publish\n';
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(steps), 'package.json': pkg('1.0.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0-rc.1', 'v1.0.0'] });
  findingOf(a, 'prerelease-latest');
});

test('#286 rc tags and npm publish --tag next: no prerelease-latest', async (t) => {
  const { analyzeReleaseProcess } = load();
  const steps = '      - run: npm ci\n      - run: npm publish --tag next\n';
  const dir = folderWith(t, { '.github/workflows/release.yml': TAG_WORKFLOW(steps), 'package.json': pkg('1.0.0'), 'CHANGELOG.md': '# Changelog\n' });
  const a = await analyzeReleaseProcess(dir, { tags: ['v1.0.0-rc.1', 'v1.0.0-rc.2', 'v1.0.0'] });
  assert.equal(a.flow, 'rc-stable');
  assert.equal(ids(a).includes('prerelease-latest'), false);
});

// pieces.tagger: who creates the release tag — a release tool, a CI job publishing on push to main / on a schedule, else a person
test('#286 pieces.tagger: a release tool, a CI publishing on main or on a schedule, else a person (a tag workflow included)', async (t) => {
  const { analyzeReleaseProcess } = load();
  const tagger = async (files) => (await analyzeReleaseProcess(folderWith(t, files), { tags: ['v1.0.0'] })).pieces.tagger;
  assert.equal(await tagger({ '.releaserc.json': '{"branches":["main"]}', 'package.json': pkg('1.0.0') }), 'tool');
  assert.equal(await tagger({ 'release-please-config.json': '{"packages":{".":{}}}', 'package.json': pkg('1.0.0') }), 'tool');
  assert.equal(await tagger({ '.github/workflows/publish.yml': MAIN_PUBLISH_WORKFLOW, 'package.json': pkg('1.0.0') }), 'ci');
  assert.equal(await tagger({ '.github/workflows/release.yml': SCHEDULE_WORKFLOW, 'package.json': pkg('1.0.0') }), 'ci');
  assert.equal(await tagger({ '.github/workflows/release.yml': TAG_WORKFLOW(), 'package.json': pkg('1.0.0') }), 'person', 'a tag workflow builds the tag a person pushed');
  assert.equal(await tagger({}), 'person');
});

test('#286 the analysis writes nothing: the folder\'s files and contents unchanged', async (t) => {
  const { analyzeReleaseProcess } = load();
  const dir = folderWith(t, {
    '.github/workflows/release.yml': TAG_WORKFLOW('      - run: npm publish\n'),
    '.gitlab-ci.yml': GITLAB_TAG,
    '.changeset/config.json': '{}',
    'package.json': pkg('1.0.0'),
  });
  const before = snapshot(dir);
  await analyzeReleaseProcess(dir, { tags: ['v1.0.0-rc.1', 'v1.2.0'] });
  assert.equal(snapshot(dir), before);
});

test('#286 without tags given, the tags are read from the folder\'s git repository (rc tags: rc-stable)', async (t) => {
  const { analyzeReleaseProcess } = load();
  const f = fixture(t, 'canonical');
  if (!f) return t.skip('no canonical path spelling on this machine');
  git(f.repo, 'tag', 'v1.0.0-rc.1');
  git(f.repo, 'tag', 'v1.0.0-rc.2');
  commit(f.repo, 'b.txt', 'b\n', 'two');
  git(f.repo, 'tag', 'v1.0.0');
  const a = await analyzeReleaseProcess(f.repo);
  assert.equal(a.flow, 'rc-stable');
});
