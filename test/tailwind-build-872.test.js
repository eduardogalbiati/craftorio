// #872 scripts/build-tailwind.js: the theme follows style.css's tokens, the app's breakpoints, no
// Preflight, the collision list never generated, and the committed tailwind.css is current.
const test = require('node:test');
const assert = require('node:assert/strict');
const { build, candidates, classNames, compileCss, markupClassNames, sourceFiles } = require('../scripts/build-tailwind');

const compile = (html) => compileCss({ files: { 'x.html': html } });

test('#872 the tokens are utilities: bg-panel, text-muted, border-border write the :root variables', async () => {
  const { css } = await compile('<div class="bg-panel text-muted border-border rounded-md font-mono">');
  assert.match(css, /\.bg-panel\s*\{\s*background-color:\s*var\(--panel\)/);
  assert.match(css, /\.text-muted\s*\{\s*color:\s*var\(--muted\)/);
  assert.match(css, /\.border-border\s*\{\s*border-color:\s*var\(--border\)/);
  assert.match(css, /\.rounded-md\s*\{\s*border-radius:\s*var\(--radius\)/);
  assert.match(css, /font-family:\s*var\(--mono\)/);
});

test('#872 the breakpoints are the app\'s: md 1100, nav 1200, lg 1366, xl 1600', async () => {
  const { css } = await compile('<div class="flex md:grid nav:hidden lg:block xl:flex">');
  for (const w of [1100, 1366, 1600]) assert.match(css, new RegExp(`@media \\(width >= ${w}px\\)`), `no ${w}px breakpoint`);
  assert.match(css, /@media \(width >= 1100px\)\s*\{\s*\.md\\:grid\s*\{\s*display:\s*grid/);
  assert.doesNotMatch(css, /width >= 40rem|width >= 48rem/, 'Tailwind\'s default breakpoints are still on');
});

test('#872 no Preflight, and the colliding names are never generated', async () => {
  const { css } = await compile('<div class="hidden block grow sr-only fixed visible flex">');
  assert.doesNotMatch(css, /box-sizing:\s*border-box;\s*margin:\s*0/, 'Preflight\'s reset is in the output');
  const names = classNames(css);
  for (const c of ['hidden', 'block', 'grow', 'sr-only', 'fixed', 'visible']) assert.ok(!names.includes(c), `.${c} was generated`);
  assert.ok(names.includes('flex'));
});

test('#872 the scanner finds whole names only, also among punctuation', () => {
  const found = candidates("el.className = 'flex md:grid'; x(`gap-${n}`) (bg-panel),");
  for (const c of ['flex', 'md:grid', 'bg-panel']) assert.ok(found.has(c), c);
  assert.ok(![...found].some((c) => /^gap-\d/.test(c)));
  assert.deepEqual(markupClassNames('<a class="pill ${tone} x-1">'), ['pill', 'x-1']);
});

test('#872 a bracket group with a space is not one candidate; _ stands for the space', () => {
  const found = candidates('el.className = "grid-cols-[1fr 2fr] grid-cols-[1fr_2fr]";');
  assert.ok(!found.has('grid-cols-[1fr 2fr]'));
  assert.ok(found.has('grid-cols-[1fr_2fr]'));
});

test('#872 the 3D views\' .jsx sources are scanned', () => {
  const files = sourceFiles();
  for (const f of ['packages/ui-kit/run3d/hud.jsx', 'fronts/analyser/city3d/main.jsx']) assert.ok(files.includes(f), `${f} is not scanned`);
});

test('#872 the scanned files are the renderer\'s pages, and the committed tailwind.css is current', async () => {
  const files = sourceFiles();
  assert.ok(files.includes('apps/desktop/renderer/index.html'));
  assert.ok(files.includes('apps/desktop/renderer/connection/connection.html'));
  assert.ok(files.some((f) => f.startsWith('fronts/build/views/')));
  const r = await build({ write: false });
  assert.ok(r.current, 'packages/ui-kit/tailwind/tailwind.css is not current: node scripts/build-tailwind.js');
});
