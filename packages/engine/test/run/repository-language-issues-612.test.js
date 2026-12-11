// #612: without a saved language, the issues' text a run holds (inputs.task) counts with the README and the
// commits; the saved setting still wins over it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { contentLanguage, detectedLanguage } = require('../../engine/repository-language');

function repo(t, { readme = '', manifest = null } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'repo-lang-612-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...args], { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  if (readme) fs.writeFileSync(path.join(dir, 'README.md'), readme);
  if (manifest) {
    fs.mkdirSync(path.join(dir, '.craftorio'));
    fs.writeFileSync(path.join(dir, '.craftorio', 'project.yaml'), manifest);
  }
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  return dir;
}

const PT_ISSUE = 'O total não aceita o cupom quando o carrinho está vazio. Corrige o cálculo do frete para que o cupom seja usado também na compra com um item, como no app.';

test('#612 a repository with nothing to say takes its language from the run\'s issues', (t) => {
  const dir = repo(t);
  assert.equal(detectedLanguage(dir), null);
  assert.equal(detectedLanguage(dir, PT_ISSUE), 'pt-BR');
  assert.equal(contentLanguage(dir, PT_ISSUE), 'pt-BR');
});

test('#612 code blocks of an issue do not count', (t) => {
  const dir = repo(t);
  const onlyCode = '```\nthe and to of is for with that this when it in on\n```';
  assert.equal(detectedLanguage(dir, onlyCode), null);
});

test('#612 the saved setting wins over the issues\' text', (t) => {
  const dir = repo(t, { manifest: 'language: en\n' });
  assert.equal(contentLanguage(dir, PT_ISSUE), 'en');
});

test('#612 a missing or non-text issues argument changes nothing', (t) => {
  const dir = repo(t);
  assert.equal(detectedLanguage(dir, /** @type {any} */ (null)), null);
  assert.equal(detectedLanguage(dir, /** @type {any} */ ({})), null);
});
