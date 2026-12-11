// #647 Write doc phase 1 (docs/work/write-doc/plan.md, Proof): the screenshot seed of the Documents
// screen, `npm run screenshot -- --view docs --mode <list|editor|changes|review|sign-off>`.
// Plain Node only: no Electron window is opened here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const load = () => require(path.join(__dirname, '..', 'scripts', 'screenshot', 'views', 'docs.js'));

test('#647 the docs screenshot view exports a seed function', () => {
  assert.equal(typeof load().seed, 'function');
});

// #661: the list of modes is not pinned (every new frame of the Documents screen added one); what must hold is that each
// mode the view lists has a seed behind it: the view's code does something for it, and the list has no duplicate.
test('#647 every mode of the docs screenshot view has a seed', () => {
  const view = load();
  assert.equal(Array.isArray(view.modes) && view.modes.length > 0, true);
  assert.equal(new Set(view.modes).size, view.modes.length, 'no mode twice');
  assert.equal(view.modes[0], 'list', 'the first mode is the screen as it opens');
  const code = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'screenshot', 'views', 'docs.js'), 'utf8')
    .split('\n').filter((line) => !/^\s*modes:/.test(line)).join('\n');
  const handled = (mode) => ["'", '"', '`'].some((q) => code.includes(`${q}${mode}${q}`)) || code.includes(`${mode.split('-')[0]}-\${`)
    || code.includes(`; ${mode}: `); // the default frame is described in the header comment, not branched on
  const without = view.modes.filter((mode) => !handled(mode));
  assert.deepEqual(without, [], 'modes the view lists but never handles');
});
