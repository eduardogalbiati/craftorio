// #872 scripts/tailwind-classes.js (npm run check rule `tailwind`): no class name built by concatenation
// in a migrated file, no new screen .css, no utility named like an app class.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const load = () => require('../scripts/tailwind-classes');

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-872-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
  return root;
}

test('#872 a class name built by concatenation is found, a whole one is not', () => {
  const { dynamicClasses } = load();
  const text = [
    "el.className = 'pill-' + tone;",
    'return `<span class="gap-${n} flex">`;',
    'return `<span class="${size}-4">`;',
    "el.classList.add(`bg-${tone}`);",
    'return `<span class="flex ${open ? \'md:grid\' : \'\'}">`;',
    "el.className = 'flex md:grid';",
    "el.className = 'pill-' + tone; // tailwind: inline",
  ].join('\n');
  assert.deepEqual(dynamicClasses(text).map((d) => d.line), [1, 2, 3, 4]);
});

test('#872 checkDynamicClasses reads only the migrated files', () => {
  const { checkDynamicClasses } = load();
  const root = tree({ 'fronts/x/views/a/a.js': "el.className = 'pill-' + tone;", 'fronts/x/views/b/b.js': "el.className = 'pill-' + tone;" });
  const found = checkDynamicClasses(root, ['fronts/x/views/a/a.js']);
  assert.equal(found.length, 1);
  assert.match(found[0].message, /a\.js:1 builds a class name by concatenation/);
  assert.match(checkDynamicClasses(root, ['fronts/x/gone.js'])[0].message, /does not exist/);
});

test('#872 a new .css under fronts/*/views/ is a finding; the frozen list only shrinks', () => {
  const { checkViewCss } = load();
  const root = tree({ 'fronts/x/views/a/a.css': '', 'fronts/x/views/b/b.css': '', 'fronts/x/test/views/t.css': '' });
  assert.deepEqual(checkViewCss(root, ['fronts/x/views/a/a.css', 'fronts/x/views/b/b.css']), []);
  const found = checkViewCss(root, ['fronts/x/views/a/a.css', 'fronts/x/views/c/c.css']);
  assert.deepEqual(found.map((p) => p.file), ['fronts/x/views/b/b.css', 'fronts/x/views/c/c.css']);
  assert.match(found[0].message, /new screen stylesheet/);
  assert.match(found[1].message, /remove it from VIEW_CSS/);
});

test('#872 the frozen lists are sorted and match the repository', () => {
  const { checkViewCss, MIGRATED, VIEW_CSS } = load();
  assert.deepEqual(VIEW_CSS, [...VIEW_CSS].sort());
  assert.deepEqual(MIGRATED, [...MIGRATED].sort());
  assert.deepEqual(checkViewCss(), []);
});

test('#872 a utility named like an app class is a collision', () => {
  const { collisions } = load();
  const found = collisions('@layer utilities { .flex { display: flex } .row { display: x } }', new Set(['row', 'card']));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /\.row has the name of an app class/);
});

test('#872 a project without the app\'s screens or Tailwind entry has no tailwind findings', async () => {
  const { checkTailwind } = load();
  const root = tree({ 'package.json': '{"name":"other"}', 'README.md': '# other\n' });
  assert.deepEqual((await checkTailwind(root)).map((p) => p.message), []);
});

test('#872 the rule passes on this checkout', async () => {
  const { checkTailwind } = load();
  assert.deepEqual((await checkTailwind()).map((p) => p.message), []);
});
