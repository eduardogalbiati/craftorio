// #261 the Documents editor's stage strip (fronts/plan/views/docs/docs.js, the editor head's steps;
// fronts/plan/views/docs/docs.css, .docs-step): the six steps keep one fixed size, the current one does
// not grow to fit its status. The current document's status is shown in full outside the steps (the
// head's doc-status, with the full status as its tooltip), a done step stays clickable, the arrows stay
// and the current step keeps aria-current="step". Acceptance tests written before the code: the real page
// in the renderer harness (packages/ui-kit/test/renderer-app-harness.js) with a fake window.api; the
// markup is read from #docs-editor-head, and the step size from the rules docs.css gives .docs-step.
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp, text } = require('@craftorio/ui-kit/test/renderer-app-harness');

const ITEM = '2026-12-03-craftorio-docs';
// a long status like the owner's screenshot (no '#': #264 already cuts an inline YAML comment)
const LONG = 'proposed: the decisions of 2026-12-03 are recorded and the open questions wait for the owner';

async function editorOn(status) {
  const app = loadApp({
    storage: { 'craftorio.currentProject': 'p1' },
    api: {
      listProjects: async () => [{ id: 'p1', name: 'Project One', repo: 'https://github.com/o/r', folder: 'C:/repo' }],
      getSettings: async () => ({ lastProject: 'p1', developerMode: true }),
      listDocItems: async () => [{
        item: ITEM, stage: 'design', title: 'Craftorio docs',
        docs: [
          { doc: 'intent', file: `docs/work/${ITEM}/intent.md`, status: 'accepted', translation: null },
          { doc: 'spec', file: `docs/work/${ITEM}/spec.md`, status, translation: null },
        ],
      }],
      readDoc: async () => ({ item: ITEM, doc: 'spec', status, source: { file: `docs/work/${ITEM}/spec.md`, markdown: '# Spec: Craftorio docs\n' }, translation: null }),
      listDocChanges: async () => ({ changes: [], unreviewed: [], base: 'abc123' }),
    },
  });
  await app.boot();
  app.run("showView('docs')");
  await app.settle(10);
  await app.run(`DocsActions.openDoc(${JSON.stringify(ITEM)}, 'spec')`);
  await app.settle(10);
  return String(app.el('#docs-editor-head').innerHTML || '');
}

// each step of the strip: its opening tag and its inner markup
const stepsOf = (html) => [...html.matchAll(/<li\b([^>]*data-testid="doc-step"[^>]*)>([\s\S]*?)<\/li>/g)]
  .map((m) => ({ tag: m[1], inner: m[2], text: text(m[2]) }));
// the doc-status elements of the head: their opening tag and the text up to their closing tag
const statusesOf = (html) => [...html.matchAll(/<(\w+)\b([^>]*data-testid="doc-status"[^>]*)>([\s\S]*?)<\/\1>/g)]
  .map((m) => ({ tag: m[2], text: text(m[3]) }));
const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
const unescape = (s) => text(s || '');

test('#261 no step of the strip holds the current document\'s status, short or long', async () => {
  for (const status of ['draft', LONG]) {
    const steps = stepsOf(await editorOn(status));
    assert.equal(steps.length, 4, `steps: ${steps.map((s) => s.text).join(' | ')}`); // #566: four steps (Intent, Spec, Plan, Roadmap)
    for (const s of steps) {
      assert.equal(s.inner.includes('data-testid="doc-status"'), false, `a step holds the status badge: ${s.text}`);
      if (status === LONG) assert.equal(s.text.includes('open questions'), false, `a step shows the status: ${s.text}`);
    }
  }
});

test('#261 the head shows the long status once, in full, with the full status as its tooltip', async () => {
  const statuses = statusesOf(await editorOn(LONG));
  assert.equal(statuses.length, 1, `doc-status elements: ${statuses.length}`);
  assert.equal(statuses[0].text.includes(LONG), true, `status text: ${statuses[0].text}`);
  assert.equal(unescape(attr(statuses[0].tag, 'title')), LONG, `status title: ${attr(statuses[0].tag, 'title')}`);
});

test('#261 a done step stays clickable, the arrows stay and only the current step is aria-current', async () => {
  const html = await editorOn(LONG);
  const steps = stepsOf(html);
  assert.deepEqual(steps.map((s) => attr(s.tag, 'aria-current') || ''), ['', 'step', '', '']); // #566: four steps
  assert.equal(steps[1].text.includes('Spec') && !steps[1].text.includes('spec.md'), true, `current step: ${steps[1].text}`); // #566: the file name only in a step button's title
  assert.equal(steps[0].inner.includes('data-docs-step-open="intent"'), true, `the Intent step: ${steps[0].inner}`);
  assert.equal((html.match(/class="docs-step-arrow"/g) || []).length, 3); // #566: three arrows between four steps
});

// the declarations docs.css gives selectors that are exactly `.docs-step` (and `.docs-step.current`)
const CSS = () => fs.readFileSync(path.join(__dirname, '..', '..', 'views', 'docs', 'docs.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rulesOf = (css, selector) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
  .filter((m) => m[1].split(',').map((s) => s.trim()).includes(selector)).map((m) => m[2]).join(';');

test('#261 .docs-step has a fixed, equal size and may shrink instead of growing with its content', () => {
  const decl = rulesOf(CSS(), '.docs-step');
  const fixed = /(^|;)\s*(width|flex-basis)\s*:/.test(decl) || /(^|;)\s*flex\s*:\s*\d+(\s+\d+)?\s+0(px|%)?\s*(;|$)/.test(decl) || /(^|;)\s*flex\s*:\s*1\s*(;|$)/.test(decl);
  assert.equal(fixed, true, `.docs-step declares no fixed width or flex basis: ${decl}`);
  assert.equal(/(^|;)\s*flex-shrink\s*:\s*0\b/.test(decl), false, `.docs-step must not refuse to shrink: ${decl}`);
  assert.equal(/(^|;)\s*min-width\s*:\s*0\b/.test(decl) || /(^|;)\s*overflow\s*:\s*hidden\b/.test(decl), true, `.docs-step can't shrink below its content: ${decl}`);
});

test('#261 the current step changes its border or colour, not its size', () => {
  const decl = rulesOf(CSS(), '.docs-step.current');
  assert.equal(/(^|;)\s*(width|min-width|max-width|flex|flex-basis|flex-grow|padding)\s*:/.test(decl), false, `.docs-step.current changes the size: ${decl}`);
});

test('#261 the head\'s long status is cut with an ellipsis (a class of its doc-status is cut in docs.css)', async () => {
  const [status] = statusesOf(await editorOn(LONG));
  const classes = (attr(status.tag, 'class') || '').split(/\s+/).filter(Boolean);
  const css = CSS();
  const cut = classes.some((c) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .some((m) => m[1].split(',').map((s) => s.trim()).includes(`.${c}`) && /text-overflow\s*:\s*ellipsis/.test(m[2]) && /overflow\s*:\s*hidden/.test(m[2])));
  assert.equal(cut, true, `no rule of doc-status's classes (${classes.join(' ')}) cuts it with an ellipsis`);
});

test('#261 a step\'s text is cut with an ellipsis', () => {
  const css = CSS();
  const cut = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .some((m) => /\.docs-step\b/.test(m[1]) && /text-overflow\s*:\s*ellipsis/.test(m[2]));
  assert.equal(cut, true, 'no .docs-step rule declares text-overflow: ellipsis');
});
