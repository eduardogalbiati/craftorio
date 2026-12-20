// #868: the main window must maximize on a 1366×768 screen. Under GNOME the work area left by its top
// bar (32 px) and the window's own title bar (37 px) is 768 − 32 − 37 = 699 px, so a larger
// minHeight makes the window manager refuse to maximize and pushes the bottom of the window
// (Settings, Oracle) off-screen. The frame options live in apps/desktop/host/main.js (not in an
// Electron-free module), so this reads its source like main-agents-window-navigate-263.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'host', 'main.js'), 'utf8');
const WORK_AREA_1366x768_GNOME = 768 - 32 - 37;

function windowOption(name) {
  const block = /const WINDOW = \{([\s\S]*?)\n\};/.exec(mainSrc);
  assert.ok(block, 'apps/desktop/host/main.js declares `const WINDOW = { ... };`');
  const m = new RegExp(`\\b${name}:\\s*(\\d+)`).exec(block[1]);
  assert.ok(m, `WINDOW has a numeric ${name}`);
  return Number(m[1]);
}

test('the main window\'s minimum height fits a 1366×768 screen under GNOME (699 px of work area)', () => {
  const minHeight = windowOption('minHeight');
  assert.ok(minHeight <= WORK_AREA_1366x768_GNOME,
    `minHeight ${minHeight} > ${WORK_AREA_1366x768_GNOME}: the window cannot maximize on a 1366×768 screen`);
});

test('the main window keeps its minimum width of 1100 px (the narrow layout is designed for it)', () => {
  assert.equal(windowOption('minWidth'), 1100);
});
