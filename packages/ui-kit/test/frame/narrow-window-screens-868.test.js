// #868: the screens that broke at the window's minimum width (1100 px) or at 1366 px with the area menu open.
// There is no layout engine in node:test, so these are source-level checks of what keeps each one inside
// its card (the menu's own fold: narrow-window-menu-868.test.js; screenshots at 1100x736 and 1366x700
// checked them by eye).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// the declarations of the rule whose selector list is exactly `selector`, inside `text` (the first one)
function decls(text, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[}\\n])\\s*${esc}\\s*\\{([^}]*)\\}`).exec(text);
  assert.ok(m, `a rule for ${selector}`);
  return m[1];
}
// the body of the first block opened by `prelude` (an @media or @container rule)
function block(text, prelude) {
  const at = text.indexOf(prelude);
  assert.ok(at >= 0, `${prelude} is there`);
  let depth = 0;
  for (let i = text.indexOf('{', at); i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(text.indexOf('{', at) + 1, i);
  }
  throw new Error(`${prelude} is not closed`);
}

test('Night watch: the nights table scrolls inside its card, not the whole page', () => {
  const src = fs.readFileSync(path.join(root, 'fronts/ai/views/nightwatch/nightwatch.js'), 'utf8');
  assert.match(src, /<div class="table-wrap"><table class="u-table nw-nights">/);
  assert.match(decls(read('packages/ui-kit/style.css'), '.table-wrap'), /overflow-x:\s*auto/);
});

test('Roadmap: in a narrow card the lane takes 4 parts, Progress 120px, and the stations\' names wrap between words', () => {
  const narrow = block(read('fronts/build/views/backlog/backlog.css'), '@container rm-card (max-width: 1041px)');
  assert.match(decls(narrow, '.rm-row'), /grid-template-columns:\s*minmax\(0, 2fr\) minmax\(0, 4fr\) 120px 44px/);
  const head = decls(narrow, '.rm-cols > .rm-lane > span');
  assert.match(head, /white-space:\s*normal/);
  assert.match(head, /letter-spacing:\s*0/);
  assert.match(head, /overflow-wrap:\s*normal/, 'a station\'s name never breaks inside a word');
});

test('Agents: the card\'s footer wraps, and with chips its summary takes its own line', () => {
  const css = read('packages/ui-kit/style.css');
  assert.match(decls(css, '.agent-card .card-actions'), /flex-wrap:\s*wrap/);
  assert.match(decls(css, '.agent-card .card-actions:has(> .badge) > .agent-card-summary'), /flex:\s*1 0 100%/);
  const src = fs.readFileSync(path.join(root, 'fronts/ai/views/agents/agents.js'), 'utf8');
  assert.match(src, /class="muted small agent-card-summary"/);
});

test('Pull requests: a pill of a list item ends with "…" inside its card, its full text on hover', () => {
  const css = read('fronts/build/views/pulls/pulls-preview.css');
  const pill = decls(css, '.pulls-item-meta > .pulls-pill');
  for (const d of [/min-width:\s*0/, /overflow:\s*hidden/, /text-overflow:\s*ellipsis/]) assert.match(pill, d);
  const src = fs.readFileSync(path.join(root, 'fronts/build/views/pulls/pulls-preview.js'), 'utf8');
  assert.match(src, /'pull-auto-merge-state', \[text, a\.reason\]/, 'the auto-merge pill\'s title carries its text');
});

test('Backlog: up to 1280px the title takes two thirds of the room it shares with the run column', () => {
  const narrow = block(read('fronts/build/views/backlog/backlog.css'), '@media (max-width: 1280px)');
  assert.match(decls(narrow, '.bl-row, .bl-list-head'), /minmax\(160px, 2fr\) minmax\(0, 1fr\)/);
});

test('Findings: up to 1280px the status line shrinks before the actions wrap', () => {
  const narrow = block(read('packages/ui-kit/findings.css'), '@media (max-width: 1280px)');
  assert.match(decls(narrow, '.fd-status'), /flex:\s*1 1 0/);
  assert.match(decls(narrow, '.fd-status'), /max-width:\s*none/);
});

test('an empty state\'s title has its own line, so its action sits under it', () => {
  const css = read('packages/ui-kit/style.css');
  assert.match(decls(css, '.empty-state > b'), /display:\s*block/);
});
