// #202 review: the Architecture facts (packages/engine/domains/project/architecture-facts.js readFacts / readCity)
// and the "install lizard?" prompt's data.
// - lizard's install (unmeasured_code.install, install_hint_key) is added to every answer from this machine's Python
//   state at that moment (withLizardInstall), never kept with the commit's cached reads: the Python state changing
//   between two reads changes the command, without a refresh.
// - readCity keeps one city per facts read: two reads in a row give the same cached city, also on a project with
//   unmeasured files and no lizard.
// - an HTML file's data blocks (<script type="application/ld+json">, "text/template") are not inline code; a
//   type="module" script, a JavaScript type or no type is.
// Boundaries faked as architecture-lizard-prompt-202.test.js does: packages/engine/engine/providers.js resolveCommand
// (lizard: not installed) and resolveCommandAsync (nothing resolves: python-probe.js finds no Python, so no
// `-m pip --version` runs), architecture-facts.js loaded afresh; the Python state is then set through
// install-commands.js setPythonLookup (the seam python-probe.js registers its answer with). Real git on temp repos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const JS = 'function check(a, b) {\n  if (a && b) return 1;\n  return 0;\n}\nmodule.exports = { check };\n';
const TSX = 'export function App(props: { ok: boolean }) {\n  return props.ok ? <b>ok</b> : <i>no</i>;\n}\n';
const RS = 'pub fn odd(n: u32) -> bool {\n    if n % 2 == 1 { true } else { false }\n}\n';
const page = (script) => `<!doctype html>\n<html><head>\n${script}\n</head><body><p>hi</p></body></html>\n`;

function makeRepo(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch202r-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const git = (args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, windowsHide: true, stdio: 'pipe' });
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'fixture']);
  return dir;
}

const PROBE = require.resolve('../../domains/machine/python-probe');
const installs = require('../../domains/machine/install-commands');

// architecture-facts.js loaded afresh with no lizard and nothing resolved asynchronously; restored afterwards (the
// probe module reloaded too: it registers its own lookup again)
function facts(t) {
  const providers = require('../../engine/providers');
  const { resolveCommand, resolveCommandAsync } = providers;
  const asyncLookups = [];
  providers.resolveCommand = (cmd, ...rest) => (/^lizard/i.test(String(cmd)) ? null : resolveCommand(cmd, ...rest));
  providers.resolveCommandAsync = async (cmd) => { asyncLookups.push(String(cmd)); return null; };
  const id = require.resolve('../../domains/project/architecture-facts');
  delete require.cache[id];
  delete require.cache[PROBE];
  const mod = require('../../domains/project/architecture-facts');
  t.after(() => {
    providers.resolveCommand = resolveCommand;
    providers.resolveCommandAsync = resolveCommandAsync;
    delete require.cache[id];
    delete require.cache[PROBE];
    installs.setPythonLookup(null);
  });
  return { ...mod, asyncLookups };
}

const NO_PYTHON = { python: null, pipx: false, pkg: null };
const WITH_PYTHON = { python: installs.pythonCommandsOf(process.platform)[0], pipx: false, pkg: null };
const ucOf = (answer) => {
  assert.equal(answer.state, 'ok');
  const uc = answer.model.complexity && answer.model.complexity.unmeasured_code;
  assert.ok(uc && typeof uc === 'object', 'unmeasured_code is reported');
  return uc;
};

// ---- lizard's install on every answer, from the machine's state now -----------------------------------------

test('#202 review: readFacts fills install and install_hint_key on every answer, the cached one too, from the Python state at that read', async (t) => {
  const dir = makeRepo(t, { 'src/a.js': JS, 'src/App.tsx': TSX, 'src/lib.rs': RS });
  const { readFacts } = facts(t);
  installs.setPythonLookup(() => ({ ...NO_PYTHON }));
  const first = ucOf(await readFacts(dir, { refresh: true }));
  assert.equal(first.count, 2);
  assert.equal(first.lizard_installed, false);
  assert.ok('install' in first && 'install_hint_key' in first, `both fields present: ${Object.keys(first).join(', ')}`);
  assert.equal(first.install, installs.installCommand('lizard'));
  assert.equal(first.install_hint_key, installs.installHintKey('lizard'));

  // Python installed by hand since: the next read (cached commit, no refresh) gives the pip --user command
  installs.setPythonLookup(() => ({ ...WITH_PYTHON }));
  const second = ucOf(await readFacts(dir));
  const withPython = installs.installCommand('lizard');
  assert.match(String(withPython), /-m pip install --user lizard/);
  assert.equal(second.install, withPython);
  assert.equal(second.install_hint_key, null);
  assert.notEqual(second.install, first.install, 'the command changed with the machine');

  // back to no Python: the cached facts kept nothing of the second read
  installs.setPythonLookup(() => ({ ...NO_PYTHON }));
  const third = ucOf(await readFacts(dir));
  assert.equal(third.install, first.install);
  assert.equal(third.install_hint_key, first.install_hint_key);
});

test('#202 review: readFacts asks the probe (python-probe.js) only when lizard\'s command is needed', async (t) => {
  const measured = makeRepo(t, { 'src/a.js': JS });
  const { readFacts, asyncLookups } = facts(t);
  const none = ucOf(await readFacts(measured, { refresh: true }));
  assert.equal(none.count, 0);
  assert.deepEqual(asyncLookups.filter((c) => !/^lizard/i.test(c)), [], 'every file measured: no probe');
  const unmeasured = makeRepo(t, { 'src/a.js': JS, 'src/lib.rs': RS });
  ucOf(await readFacts(unmeasured, { refresh: true }));
  assert.ok(asyncLookups.includes('pipx'), `files unmeasured, no lizard: the probe looked up pipx: ${JSON.stringify(asyncLookups)}`);
});

// ---- readCity keeps its city ---------------------------------------------------------------------------------

test('#202 review: two readCity reads in a row give the same cached city on a project whose files are all measured', async (t) => {
  const dir = makeRepo(t, { 'src/a.js': JS, 'src/b.js': JS });
  const { readCity } = facts(t);
  const a = await readCity(dir);
  const b = await readCity(dir);
  assert.equal(a.state, 'ok');
  assert.equal(b.state, 'ok');
  assert.equal(a.model === b.model, true, 'the same city object');
});

test('#202 review: two readCity reads in a row give the same cached city on a project with unmeasured files and no lizard', async (t) => {
  const dir = makeRepo(t, { 'src/a.js': JS, 'src/App.tsx': TSX, 'src/lib.rs': RS });
  const { readCity } = facts(t);
  installs.setPythonLookup(() => ({ ...NO_PYTHON }));
  const a = await readCity(dir);
  const b = await readCity(dir);
  assert.equal(a.state, 'ok');
  assert.equal(b.state, 'ok');
  assert.equal(a.model === b.model, true, 'the same city object (cached per facts read), not rebuilt on every read');
});

// ---- HTML inline scripts -------------------------------------------------------------------------------------

test('#202 review: data blocks (ld+json, text/template) are not inline scripts; type="module", a JavaScript type and no type are', async (t) => {
  const dir = makeRepo(t, {
    'src/a.js': JS,
    'web/ld.html': page('<script type="application/ld+json">{"@context": "https://schema.org", "@type": "Thing"}</script>'),
    'web/template.html': page('<script type="text/template">Hello {{name}}, you have {{count}} items</script>'),
    'web/external.html': page('<script src="app.js"></script>'),
    'web/module.html': page('<script type="module">import { go } from "./go.js"; go(1);</script>'),
    'web/inert.html': page('<template><script>function inert(){}</script></template><!-- <script>function ignored(){}</script> -->'),
    'web/empty.html': page('<script> </script><script src="lib.js">function ignored(){}</script>'),
    'web/plain.html': page('<script>\nfunction go(x) { if (x) { return 1; } return 2; }\n</script>'),
    'web/typed.html': page('<script type="text/javascript">var x = 1; if (x) { x++; }</script>'),
    'web/mixed.html': page('<script type="application/ld+json">{"a": 1}</script>\n<script>console.log(1);</script>'),
  });
  const { readFacts } = facts(t);
  const answer = await readFacts(dir, { refresh: true });
  const uc = ucOf(answer);
  const measured = answer.model.files.filter((f) => f.file.endsWith('.html') && f.complexity !== null);
  assert.deepEqual(measured.map((f) => f.file).sort(), ['web/mixed.html', 'web/module.html', 'web/plain.html', 'web/typed.html']);
  assert.deepEqual(uc.files, []);
  assert.equal(uc.count, 0, 'lizard would measure none of them');
});
