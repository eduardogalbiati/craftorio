// #606: Settings › Advanced › the new project import's switch is seen only with Developer mode on. On the whole page
// (agent-chat-page-harness.js), whose DOM knows no CSS: the row as the page leaves it is then read through the sheets
// (test/css-layout.js), since a `display` of the row's own class wins over the browser's rule for `hidden`.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage, settle } = require('../agent-chat-page-harness');
const { parseHtml, styleSheet, elements } = require('../css-layout.js');

const ROW = 'settings-new-project-import-row';
const SHEETS = ['style.css', 'views/settings/settings.css'];

async function settingsPage(developerMode) {
  let saved = { setupDone: true, developerMode, newProjectImport: false, language: { interface: 'en' } };
  const page = await loadPage({
    api: {
      getSettings: async () => ({ ...saved }),
      setSettings: async (patch) => { saved = { ...saved, ...patch }; return { ...saved }; },
    },
  });
  page.run("showView('settings')");
  await settle(20);
  return page;
}

// whether the row is drawn: the sheets' display when they declare one, else the `hidden` attribute's
function rowSeen(page) {
  const card = page.$(`[data-testid="${ROW}"]`)?.parentNode;
  assert.equal(!!card, true, 'Settings has the new import\'s row');
  const row = elements(parseHtml(card.outerHTML)).find((el) => el.attrs['data-testid'] === ROW);
  const display = styleSheet(SHEETS).declared(row, 'display');
  return display ? display !== 'none' : !('hidden' in row.attrs);
}

test('#606 Developer mode off: the new import\'s switch is not seen in Settings', { timeout: 30000 }, async () => {
  assert.equal(rowSeen(await settingsPage(false)), false);
});

test('#606 Developer mode on: the new import\'s switch is seen in Settings', { timeout: 30000 }, async () => {
  assert.equal(rowSeen(await settingsPage(true)), true);
});

test('#606 turning Developer mode on shows the new import\'s switch at once', { timeout: 30000 }, async () => {
  const page = await settingsPage(false);
  const dev = page.$('[data-testid="settings-developer-mode"]');
  dev.checked = true;
  await dev.onchange?.({ target: dev });
  await settle(20);
  assert.equal(page.$(`[data-testid="${ROW}"]`).hidden, false);
  assert.equal(rowSeen(page), true);
});
