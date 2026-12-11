// #215 the Findings button (packages/ui-kit/findings.js) is a lab screen: shown only in Developer mode. In the
// packaged app the rest of the rule stays Settings › General › "Findings button": Developer mode on with the
// switch off keeps it hidden, with the switch on shows it. The Ctrl+Shift+F shortcut follows the button: without
// Developer mode it opens nothing. The button and the overlay run in a mini DOM (test/mini-dom.js), as in
// findings-overlay-361.test.js, fed app:info and the settings through the fake api.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox');
const { createDom } = require('../mini-dom');
const { withIcons } = require('../kit-icons');

const RENDERER = path.join(__dirname, '..', '..');

async function loadFindings({ appInfo, settings }) {
  const sandbox = {
    console, setTimeout, clearTimeout, innerWidth: 1000, innerHeight: 500,
    getComputedStyle: () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px', getPropertyValue: () => '' }),
    state: { view: 'dashboard' },
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
    errMsg: (e) => String(e?.message || e),
    api: {
      appInfo: async () => ({ ...appInfo }),
      getSettings: async () => ({ ...settings }),
      captureWindow: async () => null,
    },
  };
  const dom = createDom({ window: sandbox });
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.document = dom.document;
  Object.assign(sandbox, dom.classes);
  dom.classes.Element.prototype.getContext = () => null;
  withI18n(sandbox);
  vm.createContext(withIcons(sandbox));
  for (const file of ['../shared/findings-model.js', 'findings.js']) {
    vm.runInContext(fs.readFileSync(path.join(RENDERER, file), 'utf8'), sandbox, { filename: file });
  }
  await sandbox.Findings.refresh();
  return { sandbox, dom, document: dom.document };
}

const buttonShown = ({ document }) => {
  const b = document.querySelector('[data-testid="findings-button"]');
  return b !== null && !b.classList.contains('hidden') && !b.hasAttribute('hidden');
};

async function pressShortcut(o) {
  const ev = new o.dom.classes.Event('keydown', { bubbles: true, cancelable: true });
  Object.assign(ev, { key: 'F', ctrlKey: true, shiftKey: true, altKey: false });
  o.document.dispatchEvent(ev);
  await new Promise((r) => setTimeout(r, 20));
  return o.sandbox.Findings.isOpen();
}

const PACKAGED = { isPackaged: true };

test('#215 packaged app, Developer mode on, Findings button switch off: the button stays hidden', async () => {
  const o = await loadFindings({ appInfo: PACKAGED, settings: { developerMode: true, findingsButton: false } });
  assert.equal(buttonShown(o), false);
});

test('#215 packaged app, Developer mode on, Findings button switch on: the button is shown', async () => {
  const o = await loadFindings({ appInfo: PACKAGED, settings: { developerMode: true, findingsButton: true } });
  assert.equal(buttonShown(o), true);
});

test('#215 packaged app, Developer mode off, Findings button switch on: the button stays hidden', async () => {
  const o = await loadFindings({ appInfo: PACKAGED, settings: { developerMode: false, findingsButton: true } });
  assert.equal(buttonShown(o), false);
});

test('#215 Developer mode off: Ctrl+Shift+F opens no Findings overlay', async () => {
  const o = await loadFindings({ appInfo: { isPackaged: false }, settings: { developerMode: false, findingsButton: true } });
  assert.equal(await pressShortcut(o), false);
});

test('#215 Developer mode on (from source): Ctrl+Shift+F opens the Findings overlay', async () => {
  const o = await loadFindings({ appInfo: { isPackaged: false }, settings: { developerMode: true } });
  assert.equal(await pressShortcut(o), true);
});
