// #202 acceptance (written before the code): the Architecture facts (packages/engine/domains/project/architecture-facts.js
// readFacts) say which code files stay unmeasured and that lizard would measure them, so the screen can ask to install it.
// lizard is made unavailable (or replaced by a fake one) by stubbing packages/engine/engine/providers.js
// resolveCommand / resolveCommandAsync for 'lizard' only and loading architecture-facts.js afresh, as
// apps/desktop/test/architecture-complexity-385.test.js does. No real lizard runs.
// The contract this file pins (assumptions, the developer implements them):
// - facts.model.complexity.unmeasured_code = {
//     count,             // the code files not measured that lizard would measure
//     extensions,        // their extensions, sorted, lower case, with the dot ('.rs', '.tsx')
//     languages,         // their display names by extension, for the prompt ('Rust', 'TSX')
//     lizard_installed,  // whether resolveCommand('lizard') found it on the engine's machine
//     install,           // the engine machine's lizard install command (install-commands.js installCommand('lizard')) or null
//     files: [{ file, extension, lizard, reason }],  // every code file not measured; lizard: whether lizard reads it;
//                                                    // reason: why it is not measured (a sentence), e.g. an HTML file's inline scripts
//   }
//   present on every facts read (count 0 when every code file is measured).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const JS = 'function check(a, b) {\n  if (a && b) return 1;\n  return 0;\n}\nmodule.exports = { check };\n';
const TS = 'export function size(xs: string[]): number {\n  return xs.length > 0 ? xs.length : 0;\n}\n';
const TSX = 'export function App(props: { ok: boolean }) {\n  return props.ok ? <b>ok</b> : <i>no</i>;\n}\n';
const JSX = 'export function Button({ on }) {\n  return on ? <button>on</button> : null;\n}\n';
const RS = 'pub fn odd(n: u32) -> bool {\n    if n % 2 == 1 { true } else { false }\n}\n';
const HTML = '<!doctype html>\n<html><body>\n<script>\nfunction go(x) { if (x) { return 1; } return 2; }\n</script>\n</body></html>\n';

function makeRepo(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch202-'));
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

// architecture-facts.js loaded afresh with lizard resolved as `lizard` (null: not installed); restored afterwards
function factsWith(t, lizard) {
  const providers = require('../../engine/providers');
  const { resolveCommand, resolveCommandAsync } = providers;
  providers.resolveCommand = (cmd, ...rest) => (/^lizard/i.test(String(cmd)) ? lizard : resolveCommand(cmd, ...rest));
  providers.resolveCommandAsync = async (cmd, ...rest) => (/^lizard/i.test(String(cmd)) ? lizard : resolveCommandAsync(cmd, ...rest));
  const id = require.resolve('../../domains/project/architecture-facts');
  delete require.cache[id];
  const facts = require('../../domains/project/architecture-facts');
  t.after(() => {
    providers.resolveCommand = resolveCommand;
    providers.resolveCommandAsync = resolveCommandAsync;
    delete require.cache[id];
  });
  return facts;
}

async function readWith(t, files, lizard = null) {
  const dir = makeRepo(t, files);
  const facts = await factsWith(t, lizard).readFacts(dir, { refresh: true });
  assert.equal(facts.state, 'ok');
  return facts.model;
}

const unmeasuredOf = (model) => {
  const u = model.complexity && model.complexity.unmeasured_code;
  assert.ok(u && typeof u === 'object', `complexity.unmeasured_code is reported: ${JSON.stringify(model.complexity)}`);
  return u;
};

test('#202 without lizard: the .tsx and .rs files are reported unmeasured, counted, by extension, and lizard would measure them', async (t) => {
  const model = await readWith(t, { 'src/a.js': JS, 'src/App.tsx': TSX, 'src/lib.rs': RS, 'crates/core/src/more.rs': RS, 'README.md': '# fixture\n' });
  const u = unmeasuredOf(model);
  assert.equal(u.count, 3);
  assert.deepEqual([...u.extensions].sort(), ['.rs', '.tsx']);
  assert.deepEqual([...u.languages].map((l) => String(l).toLowerCase()).sort(), ['rust', 'tsx']);
  assert.equal(u.lizard_installed, false);
  const lizardReads = u.files.filter((f) => f.lizard).map((f) => f.file).sort();
  assert.deepEqual(lizardReads, ['crates/core/src/more.rs', 'src/App.tsx', 'src/lib.rs']);
});

test('#202 without lizard: the facts carry the engine machine\'s lizard install command', async (t) => {
  const model = await readWith(t, { 'src/App.tsx': TSX, 'src/a.js': JS });
  const u = unmeasuredOf(model);
  const { installCommand } = require('../../domains/machine/install-commands');
  assert.match(String(u.install), /\blizard\b/, String(u.install));
  assert.equal(u.install, installCommand('lizard'));
});

test('#202 a project with only .js and .ts files: nothing unmeasured, nothing to ask', async (t) => {
  const model = await readWith(t, { 'src/a.js': JS, 'src/b.ts': TS, 'docs/notes.md': '# notes\n' });
  const u = unmeasuredOf(model);
  assert.equal(u.count, 0);
  assert.deepEqual([...u.extensions], []);
  assert.deepEqual(u.files.map((f) => f.file), []);
});

test('HTML scripts contribute functions at their original file and line, independently of lizard', async (t) => {
  const model = await readWith(t, { 'src/a.js': JS, 'web/index.html': HTML });
  const html = model.files.find((f) => f.file === 'web/index.html');
  assert.equal(html.functions, 1);
  assert.equal(html.complexity, 2);
  assert.equal(model.complexity.functions, 2);
  const fn = model.complexity.check.longest.find((f) => f.file === html.file);
  assert.equal(fn.name, 'go');
  assert.equal(fn.line, 4);
  assert.deepEqual(unmeasuredOf(model).files, []);
});

test('HTML alone: bad scripts leave valid siblings measured and do not suggest lizard', async (t) => {
  const source = [
    '<script>function bad(</script>',
    '<script type="module"',
    '  data-label=">">export function twice(x){return x ? 2*x : 0}</script>',
    '<script>function bad(</script>',
    '<script>\r\nfunction last() {}</script>',
  ].join('\r\n');
  const model = await readWith(t, { 'app.htm': source, 'invalid.html': '<script>function oops(</script>' });
  const app = model.files.find((f) => f.file === 'app.htm');
  assert.equal(app.complexity, 3);
  assert.equal(app.functions, 2);
  assert.equal(model.files.find((f) => f.file === 'invalid.html').complexity, null);
  const lines = model.complexity.check.longest.map((f) => f.line).sort();
  assert.deepEqual(lines, [3, 6]);
  const u = unmeasuredOf(model);
  assert.equal(u.count, 0);
  assert.deepEqual(u.files.map((f) => [f.file, f.lizard, f.partial]), [['app.htm', false, true], ['invalid.html', false, false]]);
  for (const f of u.files) assert.match(f.reason, /script/i);
});

// a fake lizard: prints lizard --csv lines for the .tsx and .jsx files (NLOC, CCN, token, PARAM, length, location,
// file, function, long name, start, end), whatever the arguments
function fakeLizard(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-lizard-202-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'lizard');
  const lines = [
    'NLOC,CCN,token,PARAM,length,location,file,function,long_name,start,end',
    '3,2,20,1,3,"App@1-3@./src/App.tsx","./src/App.tsx","App","App( props )",1,3',
    '3,2,18,1,3,"Button@1-3@./src/Button.jsx","./src/Button.jsx","Button","Button( on )",1,3',
  ];
  fs.writeFileSync(file, `#!/bin/sh\ncat <<'CSV'\n${lines.join('\n')}\nCSV\n`);
  fs.chmodSync(file, 0o755);
  return { file, shell: false };
}

test('#202 with lizard: .tsx and .jsx files get numbers and nothing is left to ask', { skip: process.platform === 'win32' && 'the fake lizard is a shell script' }, async (t) => {
  const model = await readWith(t, { 'src/a.js': JS, 'src/App.tsx': TSX, 'src/Button.jsx': JSX }, fakeLizard(t));
  const row = (file) => model.files.find((f) => f.file === file);
  assert.equal(row('src/App.tsx').complexity, 2);
  assert.equal(row('src/Button.jsx').complexity, 2);
  const u = unmeasuredOf(model);
  assert.equal(u.lizard_installed, true);
  assert.equal(u.count, 0);
});
