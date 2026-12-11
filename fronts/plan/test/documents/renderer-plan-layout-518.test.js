// #518 small layout breaks of the plan front, in the renderer harness (packages/ui-kit/test/renderer-app-harness.js,
// a fake DOM with a fake window.api):
// - Documents › Compare versions with no change yet: the changes list (#docs-changes, DocsDiff.cards) and the
//   change's page (#docs-diff, docs.js renderDiff) both wrote "No change yet: select a passage and ask the
//   writer.", so the empty state showed twice. It shows once.
// - Mockups with no kit: "Generate the project's UI kit" and "Draw a draft without a kit" are a .btn holding an
//   icon and a label; without .btn-icon (style.css: inline-flex with a 6 px gap) the icon touched its label.
// - The editor's item head (docs.css .docs-itemhead) wraps a long name above the six steps, but a short name keeps
//   its 240 px column: the editor's visual baselines (features/__screenshots__/671-editor, 329-review, 1126 px wide)
//   were drawn with it, and a narrower column moved the steps left (the e2e job failed on them). #622: the bar of
//   areas leaves the editor 1070 px in a 1400 px window, and the steps stay on the name's line there too.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const PROJECT = { id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' };
const ITEMS = [{ item: 'write-doc', stage: 'design', docs: [{ doc: 'spec', file: 'docs/work/write-doc/spec.md', status: 'draft' }] }];
const SPEC_MD = '# Write doc\n\n## Requirements\n\n**R1. Documents screen.** The list of the work items.\n';
const SPEC_DOC = { item: 'write-doc', doc: 'spec', status: 'draft', source: { file: 'docs/work/write-doc/spec.md', markdown: SPEC_MD }, translation: null };

async function appOn(view, api) {
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: { listProjects: async () => [PROJECT], getSettings: async () => ({ lastProject: 'p1' }), ...api },
  });
  await app.boot();
  app.run(`showView('${view}')`);
  await app.settle(10);
  return app;
}

const count = (s, part) => s.split(part).length - 1;

test('#518 Compare versions with no change yet says "No change yet" once', async () => {
  const app = await appOn('docs', {
    listDocItems: async () => ITEMS,
    readDoc: async () => SPEC_DOC,
    listDocChanges: async () => ({ changes: [], unreviewed: [], base: 'abc123' }),
  });
  await app.run("DocsActions.openDoc('write-doc', 'spec')");
  await app.settle(10);
  await app.click('#t-docs-tab-diff', { dataset: { docsTab: 'diff' }, attrs: { 'data-docs-tab': 'diff' }, within: ['#docs-editor'] });
  await app.settle(10);
  const page = `${text(app.el('#docs-changes').innerHTML)} ${text(app.el('#docs-diff').innerHTML)}`;
  assert.equal(count(page, 'No change yet'), 1, `the Compare versions page: ${page.replace(/\s+/g, ' ').trim()}`);
});

test('#518 the Mockups empty state\'s icon buttons keep a gap between icon and label (.btn-icon)', async () => {
  const app = await appOn('mockups', { listMockups: async () => [], readMockupKit: async () => null });
  const html = String(app.el('#mockups-body').innerHTML || '');
  for (const id of ['mockups-build-kit', 'mockups-kit-sketch']) {
    const tag = new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`).exec(html)?.[0];
    assert.ok(tag, `the ${id} button is drawn: ${text(html).replace(/\s+/g, ' ').slice(0, 200)}`);
    assert.match(/class="([^"]*)"/.exec(tag)[1], /\bbtn-icon\b/, `${id}: ${tag}`);
  }
});

// a declaration of docs.css: the last one of the rules whose selector is exactly `selector` (comments stripped)
function docsDecl(selector, prop) {
  const css = fs.readFileSync(path.join(__dirname, '..', '..', 'views', 'docs', 'docs.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const bodies = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].trim() === selector).map((m) => m[2]);
  const values = bodies.flatMap((b) => b.split(';').map((d) => d.split(':')).filter(([p]) => p.trim() === prop).map(([, ...v]) => v.join(':').trim()));
  return values.at(-1) ?? '';
}
// a length of these rules in px: "240px", "0", "min(240px, 100%)" in a `width` px wide box
function lengthPx(value, width) {
  const min = /^min\((.+),(.+)\)$/.exec(value);
  if (min) return Math.min(lengthPx(min[1].trim(), width), lengthPx(min[2].trim(), width));
  const pct = /^(\d+(?:\.\d+)?)%$/.exec(value);
  if (pct) return (Number(pct[1]) / 100) * width;
  const n = /^(\d+(?:\.\d+)?)(px)?$/.exec(value);
  return n ? Number(n[1]) : 0;
}

// 1126: the editor in 671-editor-linux.png and 329-review-linux.png; 1070: beside the bar of areas and its menu (#622),
// where steps on a second line left the document no height once the writer's drawer opened
for (const WIDTH of [1126, 1070]) test(`#518 the editor's item head keeps a short name's 240 px column and the steps on its line at ${WIDTH} px`, () => {
  const SHORT = 'docs/work/export-runs-as-csv/'.length * 7; // the baselines' item: its folder is the name's widest line
  const name = Math.max(SHORT, lengthPx(docsDecl('.docs-itemhead-name', 'min-width'), WIDTH));
  const gaps = docsDecl('.docs-itemhead', 'gap').split(/\s+/);
  const columnGap = lengthPx(gaps.at(-1), WIDTH);
  const stepsBasis = lengthPx(docsDecl('.docs-stepper', 'flex').split(/\s+/)[2] || '0', WIDTH);
  assert.equal(name, 240, `a short name's column is ${name}px, not the 240 px the baselines were drawn with: the steps move`);
  assert.ok(name + columnGap + stepsBasis <= WIDTH, `the name (${name}), the gap (${columnGap}) and the steps (${stepsBasis}) pass the ${WIDTH}px editor: the steps wrap below the name`);
});
