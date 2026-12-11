// #329 the reviewer's verdict and its notes in the Documents editor (Plan & Design › Documents,
// fronts/plan/views/docs/): the review score as its own element coloured by quality (never amber) with a verdict in
// words, the open notes pinned to the sections, old reviews (no anchor, or an anchor matching no section) under
// "Geral". Acceptance tests written before the code, for the pure module fronts/plan/views/docs/docs-review.js and
// its i18n keys.
//
// The contract (the developer implements exactly this):
// Export: like docs-sections.js, an IIFE over `typeof window !== 'undefined' ? window : globalThis` that sets
//   module.exports = { quality, group } under Node and window.DocsReview = { quality, group, ... } in the page.
//
// quality(score) → 'good' (score >= 9) | 'acceptable' (7 <= score < 9) | 'weak' (score < 7);
//   null when score is not a finite number (undefined, null, NaN).
//
// group(notes, sections, doc) → a plain object { [section id]: [note, ...], general: [note, ...] }
// - only the keys that have notes; each list keeps the notes' input order, the notes themselves (or equal copies);
// - sections: DocsSections.split(markdown)'s entries; doc: the document ('intent' | 'spec' | 'plan');
// - a note's `anchor` (a leading '#' ignored) pins it to a section when it equals the section's id
//   ('requirements'), or `<doc>-<section id>` ('spec-requirements'), or names a requirement inside the section:
//   `<doc>-r<n>` / `r<n>` (case-insensitive) → the section whose text holds a line starting with `**R<n>.`;
//   likewise a decision: `<doc>-d<n>` / `d<n>` (case-insensitive) → the section holding the decision row `**D<n>.`;
//   and a `###` (or deeper) subheading: its slug or `<doc>-<slug>` → the `##` section holding it;
// - a note without anchor, with an empty anchor, or with an anchor matching no section → 'general';
// - notes undefined or empty → {}; group does not modify its arguments.
//
// i18n (packages/shared/i18n/en.json and pt-BR.json, flat keys): docs.verdict_good, docs.verdict_acceptable,
//   docs.verdict_weak, docs.notes_general; pt-BR exactly "Pronto para aceitar", "Bom · com ressalvas",
//   "Precisa de ajustes", "Geral"; en non-empty and different from the pt-BR ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = path.join(__dirname, '..', '..', 'views', 'docs', 'docs-review.js');
const SECTIONS_FILE = path.join(__dirname, '..', '..', 'views', 'docs', 'docs-sections.js');
const I18N = path.join(__dirname, '..', '..', '..', '..', 'packages', 'shared', 'i18n');
const load = () => require(FILE);
const split = (md) => require(SECTIONS_FILE).split(md);
const catalog = (lang) => JSON.parse(fs.readFileSync(path.join(I18N, `${lang}.json`), 'utf8'));

const DOC = [
  '# Spec: demo', //                                         1
  '', //                                                     2
  '## Requirements', //                                      3
  '', //                                                     4
  '**R1. List.** The screen lists the items.', //           5
  '', //                                                     6
  '**R2. Export.** The list exports CSV.', //               7
  '', //                                                     8
  '## Design', //                                            9
  '', //                                                    10
  'The editor draws one section at a time.', //             11
  '', //                                                    12
  '## Delivery', //                                         13
  '', //                                                    14
  '**R3. Offline.** The list works offline.', //           15
  '', //                                                    16
].join('\n');

const note = (anchor, text) => (anchor === undefined ? { severity: 'minor', text } : { anchor, severity: 'minor', text });
const texts = (grouped) => Object.fromEntries(Object.entries(grouped).map(([k, list]) => [k, list.map((n) => n.text)]));

// ---- quality --------------------------------------------------------------------------------------------
test('#329 quality: 9 and above is good, 7 up to 9 acceptable, below 7 weak (the boundaries)', () => {
  const { quality } = load();
  const cases = [[10, 'good'], [9, 'good'], [8.99, 'acceptable'], [7, 'acceptable'], [6.99, 'weak'], [0, 'weak']];
  assert.deepEqual(cases.map(([s]) => [s, quality(s)]), cases);
});

test('#329 quality: no score (undefined, null, NaN) has no quality', () => {
  const { quality } = load();
  assert.deepEqual([undefined, null, NaN].map((s) => quality(s)), [null, null, null]);
});

// ---- group ----------------------------------------------------------------------------------------------
test('#329 group: an anchor naming the section\'s id or <doc>-<id> pins the note to it, a leading # ignored', () => {
  const { group } = load();
  const notes = [note('requirements', 'a'), note('#design', 'b'), note('spec-delivery', 'c'), note('#spec-design', 'd')];
  assert.deepEqual(texts(group(notes, split(DOC), 'spec')), { requirements: ['a'], design: ['b', 'd'], delivery: ['c'] });
});

test('#329 group: an anchor naming a requirement (r<n>, <doc>-r<n>, any case) pins the note to the section holding **R<n>.', () => {
  const { group } = load();
  const notes = [note('r1', 'a'), note('spec-r2', 'b'), note('#SPEC-R3', 'c'), note('R2', 'd')];
  assert.deepEqual(texts(group(notes, split(DOC), 'spec')), { requirements: ['a', 'b', 'd'], delivery: ['c'] });
});

// two decision rows in two sections (Open questions: D1, Risks: D2) after DOC's sections
const DECISIONS_DOC = [
  DOC,
  '## Open questions',
  '',
  '**D1. Offline list?** Should the list work offline? **Recommended:** yes.',
  '',
  '## Risks',
  '',
  '**D2. Cache size?** How much the list keeps. **Recommended:** 50 MB.',
  '',
].join('\n');

test('#329 group: an anchor naming a decision (d<n>, <doc>-d<n>, any case) pins the note to the section holding **D<n>.', () => {
  const { group } = load();
  const notes = [note('d1', 'a'), note('spec-d2', 'b'), note('#SPEC-D1', 'c'), note('D2', 'd')];
  assert.deepEqual(texts(group(notes, split(DECISIONS_DOC), 'spec')), { 'open-questions': ['a', 'c'], risks: ['b', 'd'] });
});

// a `###` subheading inside Design (DocModel's slug of its text, as its selection anchors name a heading)
const SUBHEADING_DOC = DOC.replace('The editor draws one section at a time.', 'The editor draws one section at a time.\n\n### Edge cases\n\nAn empty section shows its title only.');

test('#329 group: an anchor naming a ### subheading (<slug>, <doc>-<slug>) pins the note to the ## section holding it', () => {
  const { group } = load();
  const notes = [note('edge-cases', 'a'), note('#spec-edge-cases', 'b')];
  assert.deepEqual(texts(group(notes, split(SUBHEADING_DOC), 'spec')), { design: ['a', 'b'] });
});

test('#329 group: a note without anchor, with an empty anchor or an anchor matching no section goes under general', () => {
  const { group } = load();
  const notes = [note(undefined, 'a'), note('', 'b'), note('costs', 'c'), note('r9', 'd'), note('plan-design', 'e'), note('design', 'f')];
  assert.deepEqual(texts(group(notes, split(DOC), 'spec')), { general: ['a', 'b', 'c', 'd', 'e'], design: ['f'] });
});

test('#329 group: only the keys with notes, the notes themselves in their input order; none → {}', () => {
  const { group } = load();
  const notes = [note('design', 'a'), note(undefined, 'b'), note('design', 'c')];
  const out = group(notes, split(DOC), 'spec');
  assert.deepEqual(Object.keys(out).sort(), ['design', 'general']);
  assert.deepEqual(out.design.map((n) => JSON.stringify(n)), [notes[0], notes[2]].map((n) => JSON.stringify(n)));
  assert.deepEqual(out.general.map((n) => n.text), ['b']);
  assert.deepEqual({ ...group(undefined, split(DOC), 'spec') }, {});
  assert.deepEqual({ ...group([], split(DOC), 'spec') }, {});
});

test('#329 group does not modify the notes or the sections it is given', () => {
  const { group } = load();
  const sections = split(DOC);
  const notes = [note('#spec-r1', 'a'), note(undefined, 'b'), note('design', 'c')];
  const before = JSON.stringify([notes, sections]);
  group(notes, sections, 'spec');
  assert.equal(JSON.stringify([notes, sections]), before);
});

test('#329 in the page the module is window.DocsReview with quality and group', () => {
  const code = fs.readFileSync(FILE, 'utf8');
  const sandbox = {};
  sandbox.window = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'docs-review.js' });
  const api = sandbox.DocsReview || {};
  assert.deepEqual([typeof api.quality, typeof api.group], ['function', 'function']);
  assert.equal(api.quality(9.7), 'good');
});

// ---- i18n -----------------------------------------------------------------------------------------------
test('#329 i18n: the verdicts and the General group in pt-BR, and in English (translated, not the pt-BR words)', () => {
  const pt = catalog('pt-BR');
  const en = catalog('en');
  const want = {
    'docs.verdict_good': 'Pronto para aprovar', // #566: "aceitar" became "aprovar"
    'docs.verdict_acceptable': 'Bom · com ressalvas',
    'docs.verdict_weak': 'Precisa de ajustes',
    'docs.notes_general': 'Geral',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, pt[k]])), want);
  for (const k of Object.keys(want)) {
    assert.equal(typeof en[k] === 'string' && en[k].trim() !== '', true, `en has no ${k}`);
    assert.notEqual(en[k], want[k], `${k} is not translated in en`);
  }
});
