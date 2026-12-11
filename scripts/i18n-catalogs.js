// The translation catalogs' rules (issues #329, #243, #346, #437; a rule of the check command since #654):
// every key the code passes to t() exists in packages/shared/i18n/en.json; a catalog has only keys en.json
// has, each value a text or a plural with an `other` form, the same {placeholders} as the English text, no
// key twice (JSON.parse would keep only the last), status pill labels (status_pill.status_*) of at most 16
// characters; a translated catalog has every key of en.json (#330 d) and pt-BR.json says one word per thing
// (#23: "Caixa de entrada" in the onboarding, "Jeito de trabalhar", "Oracle"); every key's namespace (the prefix before its first dot) has an owner module in
// fronts/modules.json, and no module owns a namespace en.json lacks. One finding per line, saying what to
// do. `npm run check` runs it (rule i18n-catalogs, scripts/check.js); the same code is asserted by
// apps/desktop/test/i18n-catalog-check-329.test.js.
//
//   node scripts/i18n-catalogs.js   report, exit 1 on a finding

const fs = require('fs');
const path = require('path');
const { sourceFiles } = require('./source-tree');

const ROOT = path.join(__dirname, '..');
const catalogsDir = (root) => path.join(root, 'packages', 'shared', 'i18n');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const KEY_CALL = /(?:\bI18n\.t|(?<![\w$.])t)\(\s*(['"`])([a-z][\w-]*(?:\.[\w-]+)+)\1/g;

const catalogFiles = (root = ROOT) => (fs.existsSync(catalogsDir(root)) ? fs.readdirSync(catalogsDir(root)).filter((f) => f.endsWith('.json')).sort() : []);
const readCatalog = (root, file) => readJson(path.join(catalogsDir(root), file));
const namespaceOf = (key) => key.split('.')[0];

// key → first 'file:line' of every t('a.key') with a literal dotted key in root's sources
function usedKeys(root = ROOT) {
  const used = new Map();
  for (const f of sourceFiles(root)) {
    fs.readFileSync(path.join(root, ...f.split('/')), 'utf8').split(/\r?\n/).forEach((line, i) => {
      for (const m of line.matchAll(KEY_CALL)) if (!used.has(m[2])) used.set(m[2], `${f}:${i + 1}`);
    });
  }
  return used;
}

const placeholders = (v) => [...new Set([...(typeof v === 'string' ? [v] : Object.values(v || {}))]
  .flatMap((s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();

// a value that is neither a text nor a plural with "other"
const badValue = (v) => {
  if (typeof v === 'string') return false;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return true;
  return typeof v.other !== 'string' || Object.entries(v).some(([c, s]) => !PLURAL_CATEGORIES.includes(c) || typeof s !== 'string');
};

// the top-level keys a raw catalog text repeats (each key at depth 1, outside strings, is counted)
function repeatedKeys(text) {
  const seen = new Map();
  let depth = 0;
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (depth === 1 && expectKey) {
        const key = JSON.parse(text.slice(i, j + 1));
        seen.set(key, (seen.get(key) || 0) + 1);
        expectKey = false;
      }
      i = j;
    } else if (c === '{' || c === '[') { depth++; expectKey = depth === 1; }
    else if (c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 1) expectKey = true;
  }
  return [...seen].filter(([, n]) => n > 1).map(([k]) => k).sort();
}

// #437: a status pill's label fits a pill on one line; #797: the one longer label, drawn on its own line
const STATUS_LABEL_MAX = 16;
const STATUS_LABEL_LONGER = new Set(['status_pill.status_waiting_merge']);
const statusLabelsTooLong = (catalog) => Object.entries(catalog)
  .filter(([k]) => k.startsWith('status_pill.status_') && !STATUS_LABEL_LONGER.has(k))
  .flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : Object.values(v || {}).map((s) => [k, s])))
  .filter(([, s]) => [...String(s)].length > STATUS_LABEL_MAX)
  .map(([k, s]) => `${k}: "${s}" (${[...String(s)].length} > ${STATUS_LABEL_MAX})`);

// namespace → [owner module] from fronts/modules.json's `namespaces`
function namespaceOwners(root = ROOT) {
  const file = path.join(root, 'fronts', 'modules.json');
  const out = new Map();
  if (!fs.existsSync(file)) return out;
  for (const [name, m] of Object.entries(readJson(file).modules || {})) {
    for (const ns of m.namespaces || []) out.set(ns, [...(out.get(ns) || []), name]);
  }
  return out;
}

// ['<key>: the namespace "<ns>" has no owner: …'], one per namespace (its first key)
function orphanNamespaces(en, owners) {
  const orphan = new Map();
  for (const key of Object.keys(en)) {
    const ns = namespaceOf(key);
    if (!owners.has(ns) && !orphan.has(ns)) orphan.set(ns, key);
  }
  return [...orphan].map(([ns, key]) => `${key}: the namespace "${ns}" has no owner: add it to the \`namespaces\` of the module that uses it in fronts/modules.json (base/i18n when common)`);
}

// the namespaces fronts/modules.json declares without a key in en.json
const staleNamespaces = (en, owners) => {
  const present = new Set(Object.keys(en).map(namespaceOf));
  return [...owners.keys()].filter((ns) => !present.has(ns)).sort();
};

// #330 (d): the keys of en.json a translated catalog lacks (the screen falls back to English)
const untranslatedKeys = (en, cat) => Object.keys(en).filter((k) => !(k in cat));

// #23: one word per thing in pt-BR: [{ word, scope(key), say }], `say` what to write instead
const PT_BR_WORDS = [
  { word: /\bInbox\b/, scope: (k) => k.startsWith('onboarding.'), say: 'the onboarding says "Caixa de entrada", never "Inbox"' },
  { word: /Formas de trabalho/i, scope: () => true, say: 'the profile is "Jeito de trabalhar"' },
  { word: /Oráculo/i, scope: () => true, say: 'the Oracle keeps its name, "Oracle"' },
];
const textsOf = (value) => (value && typeof value === 'object' ? Object.values(value) : [value]).map(String);
// the keys of a catalog in `scope` whose text (any plural form) matches `re`
const keysSaying = (cat, re, scope = () => true) => Object.keys(cat).filter((k) => scope(k) && textsOf(cat[k]).some((s) => re.test(s)));
const ptBrWords = (pt) => PT_BR_WORDS.flatMap(({ word, scope, say }) => keysSaying(pt, word, scope).map((k) => `${k} says ${word.source.replace(/\\b/g, '')}: ${say}`));

// [{ message }] for root's catalogs
function checkI18nCatalogs(root = ROOT) {
  const files = catalogFiles(root);
  if (!files.includes('en.json')) return [];
  const en = readCatalog(root, 'en.json');
  const out = [...usedKeys(root)].filter(([k]) => !(k in en)).map(([k, where]) => `${where}: t('${k}') has no text: add the key to packages/shared/i18n/en.json`);
  for (const f of files) {
    const at = `packages/shared/i18n/${f}`;
    const cat = readCatalog(root, f);
    for (const k of Object.keys(cat).filter((x) => !(x in en))) out.push(`${at}: ${k} is not in en.json: remove it or add it to en.json`);
    for (const [k] of Object.entries(cat).filter(([, v]) => badValue(v))) out.push(`${at}: ${k} is neither a text nor a plural with an "other" form`);
    if (f !== 'en.json') {
      for (const k of untranslatedKeys(en, cat)) out.push(`${at}: ${k} has no translation: add it (en.json says ${JSON.stringify(en[k])})`);
      if (f === 'pt-BR.json') for (const line of ptBrWords(cat)) out.push(`${at}: ${line}`);
      for (const k of Object.keys(cat).filter((x) => x in en && placeholders(cat[x]).join(',') !== placeholders(en[x]).join(','))) out.push(`${at}: ${k} uses other {placeholders} than en.json: use {${placeholders(en[k]).join('}, {')}}`);
    }
    for (const k of repeatedKeys(fs.readFileSync(path.join(catalogsDir(root), f), 'utf8'))) out.push(`${at}: ${k} is twice: keep one (JSON.parse keeps only the last)`);
    for (const line of statusLabelsTooLong(cat)) out.push(`${at}: ${line}: shorten the status pill label`);
  }
  const owners = namespaceOwners(root);
  if (owners.size) {
    out.push(...orphanNamespaces(en, owners));
    for (const ns of staleNamespaces(en, owners)) out.push(`fronts/modules.json: the namespace "${ns}" has no key in en.json: remove it from its module's namespaces`);
  }
  return out.map((message) => ({ message }));
}

if (require.main === module) {
  const problems = checkI18nCatalogs();
  for (const p of problems) console.log(p.message);
  if (problems.length) process.exitCode = 1;
}

module.exports = {
  badValue,
  catalogFiles,
  checkI18nCatalogs,
  keysSaying,
  namespaceOf,
  namespaceOwners,
  orphanNamespaces,
  placeholders,
  PT_BR_WORDS,
  ptBrWords,
  repeatedKeys,
  staleNamespaces,
  STATUS_LABEL_MAX,
  statusLabelsTooLong,
  untranslatedKeys,
  usedKeys,
};
