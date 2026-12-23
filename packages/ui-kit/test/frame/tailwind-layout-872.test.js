// #872 css-layout cascades the generated Tailwind stylesheet: `flex md:grid` is a grid from 1100 px on,
// and an app class without a layer (.hidden) still beats every utility.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compileCss } = require('../../../../scripts/build-tailwind');
const { parseHtml, styleSheet, layoutOf, elements } = require('../css-layout');

const HTML = '<div class="flex md:grid bg-panel text-muted" data-testid="box"></div><div class="flex hidden" data-testid="gone"></div>';

async function sheet() {
  const { css } = await compileCss({ files: { 'x.html': HTML } });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tw-layout-872-')), 'tailwind.css');
  fs.writeFileSync(file, css);
  return file;
}
const byTestId = (doc, id) => elements(doc).find((e) => e.attrs['data-testid'] === id);

test('#872 flex md:grid: a grid at 1366, a flex row at 1000', async () => {
  const file = await sheet();
  for (const [viewport, display] of [[1366, 'grid'], [1100, 'grid'], [1000, 'flex']]) {
    const L = layoutOf(styleSheet(['style.css', file], { viewport }));
    const doc = parseHtml(HTML);
    assert.equal(L.computed(byTestId(doc, 'box')).display, display, `at ${viewport}px`);
  }
});

test('#872 the tokens cascade, and the app\'s unlayered .hidden beats the layered flex', async () => {
  const file = await sheet();
  const S = styleSheet(['style.css', file], { viewport: 1366 });
  const L = layoutOf(S);
  const doc = parseHtml(HTML);
  assert.equal(S.declared(byTestId(doc, 'box'), 'background-color'), 'var(--panel)');
  assert.equal(S.declared(byTestId(doc, 'box'), 'color'), 'var(--muted)');
  assert.equal(L.computed(byTestId(doc, 'gone')).display, 'none');
});

test('#872 a utility beats an @apply component on the same element, whatever the source order and specificity', () => {
  // the order tailwind.src.css declares; the components block comes later in the file and is more specific
  const css = '@layer theme, components, utilities;\n'
    + '@layer utilities { .flex { display: flex; } }\n'
    + '@layer components { div.card-x { display: block; } }\n';
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tw-layers-872-')), 'layers.css');
  fs.writeFileSync(file, css);
  const html = '<div class="card-x flex" data-testid="both"></div><div class="card-x" data-testid="component"></div>';
  const L = layoutOf(styleSheet([file], { viewport: 1366 }));
  const doc = parseHtml(html);
  assert.equal(L.computed(byTestId(doc, 'both')).display, 'flex');
  assert.equal(L.computed(byTestId(doc, 'component')).display, 'block');
});
