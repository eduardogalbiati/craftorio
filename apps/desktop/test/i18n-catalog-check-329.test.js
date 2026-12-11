// #329 the untranslated-text check (a permanent guard, written before the code). It fails when:
// (a) code uses a key missing from packages/shared/i18n/en.json: every `t('a.key')` / `I18n.t('a.key')` with a
//     literal dotted first argument in src/ (.js, .jsx; node_modules and vendor folders left out);
// (b) a catalog of packages/shared/i18n/ has keys en.json does not (the message lists them), a plural has no
//     `other` form, or a translation's {placeholders} differ from the English ones;
// (c) a file already moved to the catalog (MOVED_FILES) shows visible text outside t() in its HTML
//     templates: a text node `>Some words<` or a literal title= / placeholder= / aria-label= / alt=
//     value with letters. `${...}` content, entities, symbols and whitespace are not text; a line ending
//     with `// i18n-ignore` opts out (a product name, a code sample);
// (d) #243 a key of en.json is in a namespace (the prefix before its first dot) no module of
//     fronts/modules.json owns (`namespaces`), naming the key and asking for an owner.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { report, sourceFiles, untranslated } = require('./untranslated-text');

const ROOT = path.join(__dirname, '..', '..', '..');
const CATALOGS = path.join(ROOT, 'packages', 'shared', 'i18n');

// The files whose visible text lives in the catalog (a folder: every .js in it). #330 grows this list.
const MOVED_FILES = [
  'packages/ui-kit/setup.js',
  'packages/ui-kit/views/settings/',
];

// #654: the catalog rules live in scripts/i18n-catalogs.js, which the check command runs too
const catalogRules = require('../../../scripts/i18n-catalogs');
const { badValue, placeholders, repeatedKeys, statusLabelsTooLong } = catalogRules;
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const english = () => readJson(path.join(CATALOGS, 'en.json'));
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');

test('#654 the check command\'s i18n-catalogs rule finds nothing on this checkout', () => {
  assert.deepEqual(catalogRules.checkI18nCatalogs(ROOT).map((p) => p.message), []);
});

// ---- (a) keys used in code ----------------------------------------------------------------------
test('#329 (a) every key the code passes to t() exists in en.json', () => {
  const en = english();
  const used = catalogRules.usedKeys(ROOT);
  assert.ok(used.size > 0, 'the code uses the catalog through t()');
  const missing = [...used].filter(([k]) => !(k in en)).map(([k, where]) => `${k} (${where})`);
  assert.deepEqual(missing, [], `keys missing from en.json:\n${missing.join('\n')}`);
});

// ---- (b) the catalogs ---------------------------------------------------------------------------
const catalogFiles = () => catalogRules.catalogFiles(ROOT);

test('#329 (b) every catalog has only keys en.json has (the extra ones listed)', () => {
  const en = english();
  const files = catalogFiles();
  assert.ok(files.includes('en.json') && files.includes('pt-BR.json'), `catalogs: ${files.join(', ')}`);
  for (const f of files) {
    const extra = Object.keys(readJson(path.join(CATALOGS, f))).filter((k) => !(k in en));
    assert.deepEqual(extra, [], `${f} has keys en.json does not:\n${extra.join('\n')}`);
  }
});

test('#329 (b) every value is a text or a plural with an "other" form', () => {
  for (const f of catalogFiles()) {
    const bad = Object.entries(readJson(path.join(CATALOGS, f))).filter(([, v]) => badValue(v)).map(([k]) => k);
    assert.deepEqual(bad, [], `${f}: values that are neither a text nor a plural with "other":\n${bad.join('\n')}`);
  }
});

test('#329 (b) a translation uses the same {placeholders} as its English text', () => {
  const en = english();
  for (const f of catalogFiles().filter((x) => x !== 'en.json')) {
    const cat = readJson(path.join(CATALOGS, f));
    const bad = Object.keys(cat).filter((k) => k in en && placeholders(cat[k]).join(',') !== placeholders(en[k]).join(','));
    assert.deepEqual(bad, [], `${f}: placeholders differ from en.json:\n${bad.join('\n')}`);
  }
});

// #346: JSON.parse keeps the last of two equal keys, so a repeated key silently drops a text. The raw
// file is scanned: each top-level key (depth 1, outside strings) is counted (scripts/i18n-catalogs.js).
test('#346 the repeated-key rule itself: a key twice at the top is reported, the same name inside a plural or a value is not', () => {
  assert.deepEqual(repeatedKeys('{\n  "a.b": "x",\n  "c": "y",\n  "a.b": "z"\n}'), ['a.b']);
  assert.deepEqual(repeatedKeys('{\n  "n": { "one": "1", "other": "{n}" },\n  "one": "\\"one\\": no",\n  "m": { "one": "x", "other": "y" }\n}'), []);
});

test('#346 no catalog repeats a key (JSON.parse would keep only the last text)', () => {
  for (const f of catalogFiles()) {
    const repeated = repeatedKeys(fs.readFileSync(path.join(CATALOGS, f), 'utf8'));
    assert.deepEqual(repeated, [], `${f} repeats keys:\n${repeated.join('\n')}`);
  }
});

// #437: a status pill's label (status_pill.status_*) of any language fits a pill on one line: at most
// STATUS_LABEL_MAX characters, so pt-BR reads as short as English ("Rodando", not "Em execução"); #797:
// status_pill.status_waiting_merge is the one exception (scripts/i18n-catalogs.js).
const { STATUS_LABEL_MAX } = catalogRules;

test('#437 the length rule itself: a status pill label over 16 characters is reported, 16 or fewer is not', () => {
  assert.deepEqual(statusLabelsTooLong({ 'status_pill.status_success': 'Concluído com sucesso', 'status_pill.status_running': 'Rodando', 'status_pill.status_waiting': 'Esperando você 16' }),
    ['status_pill.status_success: "Concluído com sucesso" (21 > 16)', 'status_pill.status_waiting: "Esperando você 16" (17 > 16)']);
  assert.deepEqual(statusLabelsTooLong({ 'status_pill.status_parked': 'Parado no gate', 'other.key': 'A long text that is not a status pill label' }), []);
});

test('#437 every status pill label (status_pill.status_*) of every catalog has at most 16 characters', () => {
  const files = catalogFiles();
  assert.ok(files.includes('pt-BR.json'), `catalogs: ${files.join(', ')}`);
  for (const f of files) {
    const cat = readJson(path.join(CATALOGS, f));
    assert.ok(Object.keys(cat).some((k) => k.startsWith('status_pill.status_')), `${f} has no status pill labels`);
    const long = statusLabelsTooLong(cat);
    assert.deepEqual(long, [], `${f}: status pill labels longer than ${STATUS_LABEL_MAX} characters:\n${long.join('\n')}`);
  }
});

// ---- (c) visible text outside t() in the moved files ---------------------------------------------
// the checker itself lives in test/untranslated-text.js (#330 runs it over the whole renderer)

function movedFiles() {
  return MOVED_FILES.flatMap((p) => {
    const abs = path.join(ROOT, ...p.split('/'));
    return p.endsWith('/') ? sourceFiles(abs) : [abs];
  });
}

test('#329 (c) the check itself: catches >Time zone< and literal labels, lets ${...}, entities and opted-out lines through', () => {
  assert.equal(untranslated('const a = `<div class="s-label"><b>Time zone</b></div>`;').length, 1);
  assert.equal(untranslated('const a = `<select aria-label="Time zone"></select>`;').length, 1);
  assert.equal(untranslated('const a = `<input placeholder="Search runs" />`;').length, 1);
  assert.equal(untranslated('const a = `<b>${t(\'settings.tabs.general\')}</b>`;').length, 0);
  assert.equal(untranslated('const a = `<b>${esc(x)}</b> <span>&nbsp;&middot;</span> <i>▶ </i>`;').length, 0);
  assert.equal(untranslated('const a = `<b title="${t(\'a.b\')}" aria-label="${esc(label)}">  </b>`;').length, 0);
  assert.equal(untranslated('const a = `<b>Claude Code</b>`; // i18n-ignore').length, 0);
  assert.equal(untranslated('// <b>Time zone</b> in a comment').length, 0);
  assert.equal(untranslated('const a = `<b>${ok ? `<i>${t(\'a.b\')}</i>` : \'\'}</b>`;').length, 0);
});

test('#329 (c) the files moved to the catalog show no visible text outside t()', () => {
  const files = movedFiles();
  assert.ok(files.length >= 4, `moved files: ${files.map(rel).join(', ')}`);
  const found = files.flatMap((f) => untranslated(fs.readFileSync(f, 'utf8'), rel(f)));
  assert.deepEqual(found, [], report(found));
});

// ---- (d) #243 every catalog namespace has an owner in fronts/modules.json ------------------------
// A key's namespace is the prefix before its first dot; a module declares the namespaces it owns in
// its `namespaces` list, the common ones under base/i18n (docs/agents/renderer/interface-language.md).
const { namespaceOf } = catalogRules;
const owners = () => catalogRules.namespaceOwners(ROOT); // namespace → [module]

test('#243 (d) every key of en.json is in a namespace a module of fronts/modules.json owns', () => {
  const lines = catalogRules.orphanNamespaces(english(), owners());
  assert.deepEqual(lines, [], lines.join('\n'));
  assert.equal(catalogRules.orphanNamespaces({ 'nobody.key': 'x' }, owners()).length, 1);
});

test('#243 (d) a namespace not common (base/i18n) has one to three owner modules, and backlog. is build/backlog\'s', () => {
  const byNs = owners();
  const wrong = [...byNs].filter(([, mods]) => !mods.includes('base/i18n') && (mods.length < 1 || mods.length > 3))
    .map(([ns, mods]) => `${ns}: ${mods.join(', ')}`);
  assert.deepEqual(wrong, [], `namespaces with more than three owners: list them under base/i18n as common\n${wrong.join('\n')}`);
  assert.equal((byNs.get('backlog') || []).includes('build/backlog'), true, `backlog: ${(byNs.get('backlog') || []).join(', ')}`);
});

// The namespaces a code text names: a quoted literal that is a key of en.json (`'backlog.title'`), or an
// open prefix of keys followed by an interpolation (`backlog.status_${s}`, `backlog.${k}`).
const LITERAL = /(['"`])([a-z][\w-]*\.[\w.-]*?)(?=\1|\$\{)/g;
function namedNamespaces(text, keys) {
  const out = new Set();
  for (const m of text.matchAll(LITERAL)) {
    const s = m[2];
    const open = text.startsWith('${', m.index + m[0].length);
    if (keys.has(s) || (open && [...keys].some((k) => k.startsWith(s)))) out.add(namespaceOf(s));
  }
  return out;
}
const keySet = () => new Set(Object.keys(english()));
// namespace → Set(front module whose code names it); base/i18n (the catalogs' own module) left out
function frontUsers() {
  const { frontSourceFiles, frontModules, frontModulesOf } = require('../../../scripts/source-tree');
  const map = frontModules(ROOT);
  const keys = keySet();
  const users = new Map();
  for (const f of frontSourceFiles(ROOT).filter((x) => /\.(js|jsx|html)$/.test(x))) {
    const mods = frontModulesOf(map, f).filter((m) => m !== 'base/i18n');
    if (!mods.length) continue;
    for (const ns of namedNamespaces(fs.readFileSync(path.join(ROOT, f), 'utf8'), keys)) {
      for (const m of mods) users.set(ns, new Set([...(users.get(ns) || []), m]));
    }
  }
  return users;
}

test('#243 (d) the owners of a namespace are the front modules naming its keys; more than three users: common (base/i18n)', () => {
  const byNs = owners();
  const users = frontUsers();
  const wrong = [];
  for (const [ns, mods] of byNs) {
    const used = [...(users.get(ns) || [])].sort();
    if (mods.includes('base/i18n')) continue;
    if (used.length > 3) wrong.push(`${ns}: used by ${used.length} modules (${used.join(', ')}): common, list it under base/i18n`);
    const missing = used.filter((m) => !mods.includes(m));
    if (used.length <= 3 && missing.length) wrong.push(`${ns}: used by ${missing.join(', ')}, not among its owners (${mods.join(', ')})`);
    const unused = mods.filter((m) => !used.includes(m));
    if (unused.length) wrong.push(`${ns}: owned by ${unused.join(', ')}, whose code names none of its keys`);
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('#243 (d) engine_namespaces lists exactly the namespaces packages/engine names', () => {
  const map = readJson(path.join(ROOT, 'fronts', 'modules.json'));
  const keys = keySet();
  const used = new Set();
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'test'].includes(e.name)) walk(p); } else if (/\.js$/.test(e.name)) {
      for (const ns of namedNamespaces(fs.readFileSync(p, 'utf8'), keys)) used.add(ns);
    }
  });
  walk(path.join(ROOT, 'packages', 'engine'));
  const declared = new Set(map.engine_namespaces || []);
  assert.deepEqual([...used].filter((ns) => !declared.has(ns)).sort(), [], 'namespaces packages/engine names, missing from engine_namespaces');
  assert.deepEqual([...declared].filter((ns) => !used.has(ns)).sort(), [], 'engine_namespaces not named by packages/engine');
});

test('#243 (d) fronts/modules.json declares no namespace en.json lacks', () => {
  const stale = catalogRules.staleNamespaces(english(), owners());
  assert.ok(owners().size > 0, 'no module of fronts/modules.json declares `namespaces`');
  assert.deepEqual(stale, [], `namespaces declared in fronts/modules.json without a key in en.json: ${stale.join(', ')}`);
});
