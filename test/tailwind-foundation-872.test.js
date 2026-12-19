// #872 acceptance: the Tailwind foundation as the issue states it. Every page loads the generated
// stylesheet after its own, `npm start` / `npm run build` produce it, the theme follows style.css's
// :root tokens, the app's breakpoints and container queries, no rule outside a cascade layer (so no
// screen changes), and the collision list is documented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TAILWIND = 'packages/ui-kit/tailwind/tailwind.css';
const loadBuild = () => require('../scripts/build-tailwind');

// the stylesheets a page links, in order, resolved to repository paths
function stylesheets(page) {
  const html = read(page);
  return [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map((m) => {
    const href = /href="([^"]+)"/.exec(m[0])[1];
    return path.relative(ROOT, path.resolve(path.dirname(path.join(ROOT, page)), href)).split(path.sep).join('/');
  });
}

test('#872 the desktop, web and connection pages load tailwind.css after every other stylesheet', () => {
  for (const page of ['apps/desktop/renderer/index.html', 'apps/web/renderer/index.html', 'apps/desktop/renderer/connection/connection.html']) {
    const sheets = stylesheets(page);
    assert.ok(sheets.length > 1, `${page} links no other stylesheet`);
    assert.equal(sheets[sheets.length - 1], TAILWIND, `${page}: tailwind.css is not the last stylesheet`);
    assert.equal(sheets.filter((s) => s === TAILWIND).length, 1, `${page} links tailwind.css twice`);
  }
});

test('#872 the Agents window is the desktop page, so it loads the stylesheet too', () => {
  // apps/desktop/host/ → ../renderer/index.html, opened with ?window=agents
  const src = read('apps/desktop/host/agents-window.js');
  assert.match(src, /loadFile\([^;]*path\.join\(\s*dirname,\s*'\.\.',\s*'renderer',\s*'index\.html'\s*\)[^;]*window:\s*'agents'/);
});

test('#872 class names with brackets are found whole and generated', async () => {
  const { candidates, classNames, compileCss } = loadBuild();
  const names = ['grid-cols-[repeat(auto-fill,minmax(180px,1fr))]', 'data-[state=open]:flex', '[&>li]:p-2', "content-['']"];
  const found = candidates(`el.className = "${names.join(' ')}";`);
  for (const n of names) assert.ok(found.has(n), `the scanner split ${n}`);
  const { css } = await compileCss({ files: { 'x.js': `el.className = "${names.join(' ')}";` } });
  const generated = classNames(css);
  for (const n of names) assert.ok(generated.includes(n), `${n} was not generated`);
});

test('#872 no CDN and no runtime JIT: no page loads Tailwind as a script or from the network', () => {
  for (const page of ['apps/desktop/renderer/index.html', 'apps/web/renderer/index.html', 'apps/desktop/renderer/connection/connection.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /<script[^>]*tailwind/i, `${page} loads a Tailwind script`);
    assert.doesNotMatch(html, /https?:\/\/[^"']*tailwind/i, `${page} loads Tailwind from the network`);
  }
});

test('#872 npm start and npm run build regenerate the stylesheet, with tailwindcss a dev dependency only', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const hook of ['prestart', 'prebuild']) assert.match(pkg.scripts[hook] || '', /scripts\/build-tailwind\.js/, `${hook} does not build tailwind.css`);
  assert.ok(pkg.devDependencies && pkg.devDependencies.tailwindcss, 'tailwindcss is not a dev dependency');
  assert.ok(!(pkg.dependencies && pkg.dependencies.tailwindcss), 'tailwindcss is a runtime dependency');
});

test('#872 the build script\'s --check says the committed stylesheet is current', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-tailwind.js'), '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, `exit ${r.status}: ${(r.stderr || r.stdout || '').slice(0, 400)}`);
});

test('#872 every theme colour is a :root token of style.css', () => {
  const src = read('packages/ui-kit/tailwind/tailwind.src.css');
  const style = read('packages/ui-kit/style.css');
  const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(style)[1];
  const tokens = [...src.matchAll(/--color-[\w-]+:\s*var\((--[\w-]+)\)/g)].map((m) => m[1]);
  for (const t of ['--bg', '--panel', '--panel-2', '--border', '--text', '--muted', '--accent', '--green', '--red', '--yellow']) {
    assert.ok(tokens.includes(t), `the theme has no colour for ${t}`);
  }
  for (const t of tokens) assert.match(rootBlock, new RegExp(`${t}\\s*:`), `${t} is not a :root token of style.css`);
});

test('#872 a screen can write flex md:grid bg-panel text-muted and nav: at 1200 px', async () => {
  const { css } = await loadBuild().compileCss({ files: { 'x.html': '<div class="flex md:grid nav:flex bg-panel text-muted">' } });
  assert.match(css, /\.flex\s*\{\s*display:\s*flex/);
  assert.match(css, /@media \(width >= 1100px\)\s*\{\s*\.md\\:grid\s*\{\s*display:\s*grid/);
  assert.match(css, /@media \(width >= 1200px\)\s*\{\s*\.nav\\:flex\s*\{\s*display:\s*flex/);
  assert.match(css, /\.bg-panel\s*\{\s*background-color:\s*var\(--panel\)/);
  assert.match(css, /\.text-muted\s*\{\s*color:\s*var\(--muted\)/);
});

test('#872 cards and panels can use container queries', async () => {
  const { css } = await loadBuild().compileCss({ files: { 'x.html': '<div class="@container"><p class="@md:grid"></p></div>' } });
  assert.match(css, /\.\\@container\s*\{\s*container-type:\s*inline-size/);
  assert.match(css, /@container \(width >= \d+px\)\s*\{\s*\.\\@md\\:grid\s*\{\s*display:\s*grid/);
});

// top-level statements of a stylesheet, comments removed: '@layer a, b;' or 'selector-or-at-rule {'
function topLevel(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const heads = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') { if (depth === 0) heads.push(text.slice(start, i).trim()); depth++; }
    else if (c === '}') { depth--; if (depth === 0) start = i + 1; }
    else if (c === ';' && depth === 0) { heads.push(text.slice(start, i + 1).trim()); start = i + 1; }
  }
  return heads.filter(Boolean);
}

test('#872 no screen changes: every generated rule sits in a cascade layer, so the app\'s stylesheets win', () => {
  const heads = topLevel(read(TAILWIND));
  assert.ok(heads.length > 0);
  const outside = heads.filter((h) => !/^@layer\b/.test(h) && !/^@property\b/.test(h));
  assert.deepEqual(outside, [], 'rules outside @layer in tailwind.css');
  assert.doesNotMatch(read(TAILWIND), /@layer\s+base\s*\{/, 'Preflight (the base layer) is in tailwind.css');
});

test('#872 every colliding name left out of the utilities is in the documented collision list', () => {
  const src = read('packages/ui-kit/tailwind/tailwind.src.css');
  const doc = read('docs/agents/renderer/tailwind.md');
  const names = [...src.matchAll(/@source not inline\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(names.includes('hidden'), 'the collision list misses hidden');
  for (const n of names) assert.match(doc, new RegExp(`^\\| \`${n}\` \\|`, 'm'), `${n} has no row in the collision table`);
});

test('#872 the decision and the styling rules are documented', () => {
  assert.match(read('docs/agents/decisions.md'), /\(#872\)[\s\S]{0,200}Tailwind/);
  for (const f of ['docs/agents/renderer/ui-conventions.md', 'skills/design-system/SKILL.md']) {
    const text = read(f);
    assert.match(text, /Tailwind/, `${f} does not say screens use Tailwind`);
    assert.match(text, /@apply/, `${f} does not name @apply for repeated patterns`);
    assert.match(text, /no new (per-screen )?`?\.css/i, `${f} does not forbid a new per-screen .css`);
  }
});
