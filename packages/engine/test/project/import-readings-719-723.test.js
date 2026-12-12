// #719 and #723: the deterministic import readings and the project's proposed commands.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const rules = require('@craftorio/shared/import-rules');
const { missingCommandTools } = require('../../engine/check-tools');
const { read } = require('../../domains/project/import-readings');
const { parseManifest } = require('../../domains/project/project-manifest');
const { importCommandsOf } = require('../../domains/project/project-run-defaults');

function fixture(t, files) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'import-readings-719-723-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
    fs.writeFileSync(path.join(folder, rel), body);
  }
  return folder;
}

function history(folder) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(folder, 'absent.gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: folder, env, stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  return {
    git,
    commit(name, email, subject, body) {
      git('-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '--allow-empty', '-qm', subject, ...(body ? ['-m', body] : []));
    },
  };
}

const facts = async (id, folder, options) => (await read(id, { folder, ...options })).facts;
const values = (facts) => Object.fromEntries(facts.map(({ key, value }) => [key, value]));

test('#719 a missing Go toolchain is found in the root and in a monorepo command', async (t) => {
  const files = { 'go.mod': 'module example.test/app\n', 'app.go': 'package app\n', 'test/README.md': '# Tests\n' };
  for (const [dir, structure] of [['.', files], ['api', { 'api/go.mod': files['go.mod'], 'ui/package.json': JSON.stringify({ scripts: { test: 'node --test' } }) }]]) {
    const folder = fixture(t, structure);
    const command = importCommandsOf(folder).test_command;
    assert.match(command, /go test \.\/\.\.\./);
    if (dir === 'api') assert.match(command, /cd api/);
    assert.deepEqual(missingCommandTools(folder, command, { installed: (tool) => tool !== 'go' }), [{ tool: 'go', install: 'https://go.dev/dl/' }]);
    assert.equal(values(await facts('tests', folder)).tests, 'none');
  }
});

test('#719 an actual Go test source counts, and an exit-zero script is reported', async (t) => {
  const go = fixture(t, { 'go.mod': 'module example.test/app\n', 'app_test.go': 'package app\n' });
  assert.equal(values(await facts('tests', go)).tests, 'unit');
  const js = fixture(t, { 'package.json': '{"scripts":{"test":"exit 0"}}' });
  const result = values(await facts('tests', js));
  assert.equal(result.tests, 'none');
  assert.deepEqual(result.tests_pass_empty, ['exit 0']);
});

test('#719 Node discovers test/price.js and Vitest ignores support files without test names', async (t) => {
  const folder = fixture(t, {
    'package.json': '{"scripts":{"test":"vitest run --passWithNoTests"}}',
    'tests/setup.ts': 'export {};', 'test/utils.js': 'module.exports = {};',
  });
  const out = values(await facts('tests', folder));
  assert.equal(out.tests, 'none');
  assert.deepEqual(out.tests_pass_empty, ['vitest run --passWithNoTests']);
  const node = fixture(t, {
    'backend/package.json': '{"scripts":{"test":"node --test"}}',
    'backend/test/price.js': "require('node:test')('price', () => {});",
  });
  assert.equal(values(await facts('tests', node)).tests, 'unit');
});

test('#719 Windows resolves Maven and Gradle wrappers from the project folder', (t) => {
  const folder = fixture(t, { 'mvnw.cmd': '@echo off\n', 'gradlew.bat': '@echo off\n' });
  const machine = { env: { Path: '', Pathext: '.CMD;.BAT;.EXE' }, platform: 'win32', installed: () => false };
  assert.deepEqual(missingCommandTools(folder, 'mvnw.cmd -B test && gradlew.bat test', machine), []);
  assert.deepEqual(missingCommandTools(folder, 'missing-wrapper.cmd test', machine).map(({ tool }) => tool), ['missing-wrapper.cmd']);
});

test('#719 the executable scan respects shell quoting and file descriptor redirection', (t) => {
  const folder = fixture(t, {});
  const command = "echo 'example; text | inside quotes' 2>&1|missing-filter; missing-next";
  const tools = missingCommandTools(folder, command, { platform: 'linux', installed: () => false });
  assert.deepEqual(tools.map(({ tool }) => tool), ['missing-filter', 'missing-next']);
});

test('#719 only the Unix shell treats a semicolon as a command separator', (t) => {
  const folder = fixture(t, {});
  const opts = { installed: () => false };
  const command = 'echo alpha;beta';
  assert.deepEqual(missingCommandTools(folder, command, { ...opts, platform: 'linux' }).map(({ tool }) => tool), ['beta']);
  assert.deepEqual(missingCommandTools(folder, command, { ...opts, platform: 'win32' }), []);
});

test('#719 each lockfile supplies the test, lint, typecheck and optional build commands', (t) => {
  const pkg = JSON.stringify({ packageManager: 'npm@10', scripts: { test: 'node --test', lint: 'next lint', typecheck: 'tsc --noEmit', build: 'next build' } });
  for (const [lock, manager] of [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun']]) {
    const dir = fixture(t, { 'package.json': pkg, [lock]: '' });
    assert.deepEqual(importCommandsOf(dir), {
      test_command: manager === 'bun' ? 'bun run test' : `${manager} test`, check_command: `${manager} run lint && ${manager} run typecheck`, build_command: `${manager} run build`,
    });
  }
  const dir = fixture(t, { 'package.json': '{"scripts":{"check":"tsc","lint":"next lint"}}' });
  assert.equal(importCommandsOf(dir).check_command, 'npm run check');
  assert.deepEqual(missingCommandTools(dir, 'npm run check', { installed: (tool) => tool === 'npm' }), [{ tool: 'tsc', install: 'npm install' }]);
});

test('#719 the AI instructions can name a check command', async (t) => {
  const dir = fixture(t, { 'CLAUDE.md': '# Checks\n\nRun npm run lint.\n', 'pnpm-lock.yaml': '' });
  const lint = (await facts('docs', dir)).find(({ key }) => key === 'check_command');
  assert.equal(lint?.value, 'pnpm run lint');
  assert.equal(lint?.where, 'CLAUDE.md:3');
});

test('#723 solo pull requests, explicit previews and AI authors are read independently', async (t) => {
  const dir = fixture(t, { 'src/app.js': 'module.exports = 1;\n', '.github/workflows/preview.yml': 'on: pull_request\njobs:\n  deploy-preview:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo preview\n' });
  const { commit } = history(dir);
  commit('Ana', 'ana@example.test', 'Initial source');
  commit('Ana Lima', 'ana@example.test', 'Add preview (#2)', 'Co-authored-by: Codex <codex@openai.com>');
  commit('Claude', 'noreply@anthropic.com', 'Refine preview (#3)');
  commit('github-actions[bot]', 'actions@example.test', 'Update cache');
  const found = values(await facts('history', dir));
  assert.equal(found.people, 'one');
  assert.equal(found.landing, 'reviewed');
  assert.equal(found.uses_ai, 'yes');
  const ci = values(await facts('ci', dir));
  assert.equal(ci.previews, 'yes');
  const recs = rules.recommend({ ...found, ...ci, remote: 'platform' });
  assert.equal(recs.changes.option, 'solo-pr');
  assert.equal(recs.test_environment.option, 'preview');
  assert.equal(rules.toSettings({ changes: 'solo-pr' }).mode, 'remote');
});

test('#723 two people with the same name and different e-mails can work directly on main', async (t) => {
  const dir = fixture(t, { 'app.js': 'module.exports = true;\n' });
  const { commit } = history(dir);
  commit('Alex', 'alex.one@example.test', 'Initial source');
  commit('Alex', 'alex.two@example.test', 'Add application');
  const found = values(await facts('history', dir));
  assert.equal(found.people, 'many');
  assert.equal(found.landing, 'direct');
  assert.equal(rules.recommend({ ...found, remote: 'platform' }).changes.option, 'team-direct');
  assert.equal(rules.toSettings({ changes: 'team-direct' }).mode, 'local');
});

test('#723 Next.js with TypeScript, a static site, and a localized README have different readings', async (t) => {
  const next = fixture(t, { 'package.json': '{"dependencies":{"next":"1","typescript":"1"}}', 'app/page.tsx': 'export default () => null;\n' });
  const app = (await facts('tests', next)).find(({ key }) => key === 'languages');
  assert.equal(app?.value, 'js,ts');
  assert.equal(app?.framework, 'Next.js (React)');
  const site = fixture(t, { 'public/index.html': '<h1>Site</h1>' });
  const web = (await facts('tests', site)).find(({ key }) => key === 'languages');
  assert.equal(web?.value, 'js');
  assert.equal(web?.staticSite, true);
  const empty = fixture(t, { 'LEIA-ME.md': '# Project\n', 'readme.MD': '# English title\n' });
  history(empty).commit('Ana', 'ana@example.test', 'Start documentation');
  assert.equal(values(await facts('history', empty)).history, 'empty');
  const emptyFacts = values(await facts('tests', empty));
  assert.equal(emptyFacts.tests, 'none');
  assert.equal(emptyFacts.near_empty, 'yes');
  assert.equal(emptyFacts.languages, undefined);
  assert.deepEqual((await facts('docs', empty)).filter(({ key }) => key === 'readme').map(({ where }) => where).sort(), ['LEIA-ME.md', 'readme.MD']);
});

test('#723 an import-created commit does not supply a person or a history', async (t) => {
  const folder = fixture(t, { 'src/app.js': 'module.exports = true;\n' });
  assert.equal(values(await facts('history', folder)).history, 'empty');
  const { commit } = history(folder);
  commit('Machine user', 'machine@example.test', 'Import folder');
  const got = values(await facts('history', folder, { fromFiles: true }));
  assert.equal(got.history, 'empty');
  assert.equal(got.people, undefined);
  commit('Ana', 'ana@example.test', 'Change the imported project');
  const withChanges = values(await facts('history', folder, { fromFiles: true }));
  assert.equal(withChanges.history, 'yes');
  assert.equal(withChanges.people, 'one');
});

test('#723 config, payment and nested SQL paths appear and prompt for a decision', async (t) => {
  const folder = fixture(t, { 'includes/config.php': '<?php', 'pagamento/queries/create.sql': 'SELECT 1;', 'app/login/form.php': '<?php' });
  const flagged = (await facts('sensitive', folder)).filter(({ value }) => value === 'found');
  assert.deepEqual(flagged.map(({ where }) => where).sort(), ['app/login', 'includes/config.php', 'pagamento', 'pagamento/queries/create.sql']);
  const question = rules.recommend({ sensitive: 'found' }).ask_first;
  assert.equal(question.asked, true);
  assert.equal(question.option, 'marked');
});

test('#723 invalid manifest preferences name each field and keep the repository workflows', () => {
  const parsed = parseManifest('workflows: [{ name: custom, file: workflows/custom.yaml }]\ndefault: banana\nmode: nuvem\nauto_merge: talvez\n');
  assert.deepEqual(parsed.workflows.map(({ name }) => name), ['custom']);
  assert.equal(parsed.default, null);
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.preferenceErrors.some((issue) => /default .*custom/.test(issue)));
  assert.ok(parsed.preferenceErrors.some((issue) => /mode.*local, remote, fork/.test(issue)));
  assert.ok(parsed.preferenceErrors.some((issue) => /auto_merge.*true or false/.test(issue)));
});

test('#723 invalid auto-merge preferences preserve the manifest workflows', () => {
  const parsed = parseManifest('workflows: [{ name: custom, file: workflows/custom.yaml }]\ndefault: custom\nauto_merge: { enabled: perhaps }\n');
  assert.deepEqual(parsed.workflows.map(({ name }) => name), ['custom']);
  assert.equal(parsed.default, 'custom');
  assert.deepEqual(parsed.errors, []);
  assert.match(parsed.preferenceErrors[0], /auto_merge\.enabled.*true or false/);
});
