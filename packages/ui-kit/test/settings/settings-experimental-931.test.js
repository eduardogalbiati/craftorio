// #931 acceptance (written before the code): Settings › Advanced gets an "Experimental features" group with three
// switches, Accounts v2, Alternating and Smart, all off by default (packages/ui-kit/views/settings/settings-experimental.js,
// a page global like settings-accounts-v2.js). Seam: the whole page in the mini DOM (agent-chat-page-harness.js, loaded
// inside each test so a missing piece fails each test on its own), on a fake engine: settings:get (api.getSettings),
// settings:set (api.setSettings, which merges the patch, tells every window by settings:changed and answers the
// settings, or rejects with the service's message as packages/engine/service/channels/app.js does when Accounts v2 is
// turned off during exclusive use), settings:changed (api.onSettingsChanged) and accounts:list (api.listAccounts, whose
// exclusiveUse says exclusive use is on).
// The contract this file pins (names the issue leaves open are assumptions; the developer implements them):
// - data-testid settings-experimental: the group, inside the Advanced section ([data-spage="advanced"]), its heading
//   "Experimental features" (t(...) keys of packages/shared/i18n/en.json and pt-BR.json; key names are free);
// - data-testid settings-experimental-accounts-v2, settings-experimental-alternating, settings-experimental-smart: the
//   switches, checkbox inputs (.checked, .disabled), each in its own .s-row like the other settings;
// - data-testid settings-experimental-reason-<id> (<id> = accounts-v2 | alternating | smart): the written reason a switch
//   is disabled, shown while it is (Alternating and Smart: Accounts v2 is off; Accounts v2: exclusive use);
// - a Beta badge (class or data-testid settings-experimental-beta) in the rows of Alternating and Smart only;
// - data-testid settings-experimental-error: the service's message after a refused save, next to the switches;
// - data-testid settings-experimental-note: runs in progress keep the value they started with;
// - a save sends one settings:set with only the flag changed; while it is pending the switch is busy (disabled or
//   aria-busy="true") and a second press sends nothing; a refusal puts back the saved value;
// - exclusive use is known from accounts:list's exclusiveUse (and again on accounts:changed);
// - the Settings search (data-testid settings-search, results settings-search-result) finds the group by its name in
//   English and pt-BR and opens Advanced.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const I18n = require('@craftorio/shared/i18n');

const harness = () => require('../agent-chat-page-harness');
const REPO = path.join(__dirname, '..', '..', '..', '..');
const FLAGS = ['accountsV2', 'accountsAlternating', 'accountsSmart'];
const IDS = ['accounts-v2', 'alternating', 'smart'];
const REFUSAL = 'Accounts v2 cannot be turned off during exclusive use: end it or wait for it to expire first.';

test.afterEach(() => I18n.setLanguage('en'));

const shown = (el) => !!el && el.isConnected !== false && !el.closest('.hidden, [hidden]');
const words = (el) => (el.childNodes.length ? Array.from(el.childNodes).map(words).join(' ') : el.textContent || '').replace(/\s+/g, ' ').trim();
const leaves = (el) => (el.childNodes.length ? Array.from(el.childNodes).flatMap(leaves) : [String(el.textContent || '').replace(/\s+/g, ' ').trim()]).filter(Boolean);
const settle = (n = 30) => harness().settle(n);

// The page with Settings › Advanced open. saved: the saved settings; exclusive: what accounts:list says of exclusive use;
// answer: replaces what settings:set does (a function of the patch)
async function open({ saved: own = {}, exclusive = null, answer = null, lang = 'en' } = {}) {
  const { loadPage } = harness();
  const saved = { setupDone: true, ...own };
  let page;
  const tell = (next) => { for (const fn of page.handlers.onSettingsChanged || []) fn(structuredClone(next)); };
  const engine = {
    saved,
    exclusive,
    answer,
    // a change saved by another window: settings:changed with the new settings
    async elsewhere(patch) { Object.assign(saved, patch); tell(saved); await settle(); },
  };
  page = await loadPage({
    api: {
      getSettings: async () => structuredClone(saved),
      setSettings: async (patch) => {
        if (engine.answer) return engine.answer(patch);
        Object.assign(saved, patch);
        tell(saved);
        return structuredClone(saved);
      },
      accountStatus: async () => ({ signedIn: true, loginCommand: null }),
      listAccounts: async () => structuredClone({ ok: true, revision: 1, exclusiveUse: engine.exclusive, waiting: [], accounts: [], connectionTypes: [], distribution: { strategy: 'priority', strategyInForce: 'priority', order: [] } }),
      nextRunAccount: async () => ({ ok: true, next: null }),
    },
  });
  if (lang !== 'en') { page.run(`InterfaceLanguage.apply({ language: { interface: '${lang}' } })`); await settle(); }
  page.sandbox.Settings.open('advanced', {});
  await settle();
  const doc = page.document;
  const byId = (id) => Array.from(doc.querySelectorAll(`[data-testid="${id}"]`)).find(shown) || null;
  const must = (id) => { const el = byId(id); assert.equal(!!el, true, `[data-testid="${id}"] is shown`); return el; };
  const s = {
    page, engine, doc,
    group: () => must('settings-experimental'),
    has: (id) => !!byId(id),
    part: must,
    switch: (id) => must(`settings-experimental-${id}`),
    // [checked, disabled] of the three switches, in order
    states: () => IDS.map((id) => [s.switch(id).checked, s.switch(id).disabled]),
    reason: (id) => byId(`settings-experimental-reason-${id}`),
    // the patches of settings:set that touch the three flags
    sent: () => page.callsTo('setSettings').map(([patch]) => patch).filter((p) => p && FLAGS.some((k) => k in p)).map((p) => JSON.parse(JSON.stringify(p))),
    async press(id) { s.switch(id).click(); await settle(); },
    async language(code) { page.run(`InterfaceLanguage.apply({ language: { interface: '${code}' } })`); await settle(); page.sandbox.Settings.open('advanced', {}); await settle(); },
  };
  return s;
}

const busy = (el) => el.disabled === true || el.getAttribute('aria-busy') === 'true' || !!el.closest('[aria-busy="true"]');
const rowOf = (el) => el.closest('.s-row');
const betaIn = (row) => !!row && !!row.querySelector('[data-testid="settings-experimental-beta"], .settings-experimental-beta');

// ---- the group and its defaults -------------------------------------------------------------------------------

test('#931 Settings › Advanced shows the Experimental features group', async () => {
  const s = await open();
  // the harness opened Advanced (its existing Developer mode switch is shown): a failure below is the group's
  assert.deepEqual([openSections(s), shown(s.doc.querySelector('[data-testid="settings-developer-mode"]'))], [['advanced'], true]);
  const group = s.group();
  assert.equal(!!group.closest('[data-spage="advanced"]'), true, 'the group is inside Advanced');
  assert.match(words(group), /experimental features/i);
});

test('#931 the three switches are off in a workspace that never saved them', async () => {
  const s = await open();
  assert.deepEqual(IDS.map((id) => s.switch(id).checked), [false, false, false]);
});

test('#931 Accounts v2 off: Alternating and Smart are disabled and say why', async () => {
  const s = await open();
  assert.deepEqual(s.states(), [[false, false], [false, true], [false, true]]);
  for (const id of ['alternating', 'smart']) {
    const reason = s.reason(id);
    assert.equal(!!reason, true, `the reason of ${id} is shown`);
    assert.match(words(reason), /accounts v2/i, `the reason of ${id} names Accounts v2`);
  }
});

test('#931 Accounts v2 on: Alternating and Smart can be pressed and show no reason', async () => {
  const s = await open({ saved: { accountsV2: true } });
  assert.deepEqual([s.states(), !!s.reason('alternating'), !!s.reason('smart')], [[[true, false], [false, false], [false, false]], false, false]);
});

test('#931 Alternating and Smart carry a Beta badge, Accounts v2 does not', async () => {
  const s = await open();
  assert.deepEqual(IDS.map((id) => betaIn(rowOf(s.switch(id)))), [false, true, true]);
});

test('#931 turning Accounts v2 off saves only that flag and keeps the saved Alternating and Smart', async () => {
  const s = await open({ saved: { accountsV2: true, accountsAlternating: true, accountsSmart: false } });
  await s.press('accounts-v2');
  assert.deepEqual([s.sent(), s.states()], [[{ accountsV2: false }], [[false, false], [true, true], [false, true]]]);
});

test('#931 pressing Alternating saves it through settings:set', async () => {
  const s = await open({ saved: { accountsV2: true } });
  await s.press('alternating');
  assert.deepEqual([s.sent(), s.engine.saved.accountsAlternating, s.switch('alternating').checked], [[{ accountsAlternating: true }], true, true]);
});

// ---- exclusive use -----------------------------------------------------------------------------------------------

test('#931 during exclusive use the Accounts v2 switch is disabled with the reason written', async () => {
  const s = await open({ saved: { accountsV2: true }, exclusive: { accountId: 'a', since: '2030-01-10T15:00:00.000Z', until: null } });
  const reason = s.reason('accounts-v2');
  assert.deepEqual([s.switch('accounts-v2').checked, s.switch('accounts-v2').disabled, !!reason], [true, true, true]);
  assert.match(words(reason), /exclusive/i);
});

// ---- saving --------------------------------------------------------------------------------------------------------

test('#931 while saving the switch is busy and a second press sends no second settings:set', async () => {
  const { deferred } = harness();
  const pending = deferred();
  const s = await open({ answer: () => pending.promise });
  await s.press('accounts-v2');
  const during = busy(s.switch('accounts-v2'));
  await s.press('accounts-v2');
  const sentWhileBusy = s.sent().length;
  Object.assign(s.engine.saved, { accountsV2: true });
  pending.resolve(structuredClone(s.engine.saved));
  await settle();
  assert.deepEqual([during, sentWhileBusy, s.switch('accounts-v2').checked, busy(s.switch('accounts-v2'))], [true, 1, true, false]);
});

test('#931 a refused save puts Accounts v2 back on and shows the service\'s message next to the switch', async () => {
  const s = await open({ saved: { accountsV2: true }, answer: async () => { throw new Error(REFUSAL); } });
  await s.press('accounts-v2');
  const error = s.part('settings-experimental-error');
  assert.deepEqual([s.sent(), s.switch('accounts-v2').checked, s.group().contains(error)], [[{ accountsV2: false }], true, true]);
  assert.match(words(error), /cannot be turned off during exclusive use/);
});

// ---- other windows and the note ----------------------------------------------------------------------------------

test('#931 a settings:changed from another window redraws the group', async () => {
  const s = await open();
  await s.engine.elsewhere({ accountsV2: true, accountsSmart: true });
  assert.deepEqual(s.states(), [[true, false], [false, false], [true, false]]);
});

test('#931 a note says runs in progress keep the value they started with', async () => {
  const s = await open();
  const note = s.part('settings-experimental-note');
  assert.equal(s.group().contains(note), true);
  assert.match(words(note), /\bruns?\b/i);
  assert.match(words(note), /start/i);
});

// ---- language and search -------------------------------------------------------------------------------------------

test('#931 in pt-BR the group shows no untranslated text and no catalog key', async () => {
  const s = await open();
  const en = leaves(s.group());
  await s.language('pt-BR');
  const pt = leaves(s.group());
  const same = pt.filter((text) => en.includes(text) && !/^(beta|accounts v2)$/i.test(text));
  const keys = pt.filter((text) => /^[a-z_]+(\.[a-z0-9_]+)+$/i.test(text));
  assert.deepEqual([same, keys], [[], []]);
});

test('#931 the catalogs name the group in English and translate it in pt-BR', () => {
  const en = require('@craftorio/shared/i18n/en.json');
  const pt = require('@craftorio/shared/i18n/pt-BR.json');
  const flat = (v) => (typeof v === 'string' ? v : Object.values(v || {}).join(' '));
  const keys = Object.keys(en).filter((k) => /^experimental features$/i.test(flat(en[k]).trim()));
  assert.notEqual(keys.length, 0, 'en.json has a key whose text is "Experimental features"');
  for (const key of keys) assert.deepEqual([key in pt, flat(pt[key]) !== flat(en[key])], [true, true], `pt-BR translates ${key}`);
});

async function searchFor(s, query) {
  const field = s.doc.querySelector('[data-testid="settings-search"]');
  field.focus();
  s.page.dom.type(field, query);
  await settle();
  return Array.from(s.doc.querySelectorAll('[data-testid="settings-search-results"] button[data-testid="settings-search-result"]')).filter(shown);
}
const openSections = (s) => Array.from(s.doc.querySelectorAll('#view-settings [data-spage]')).filter(shown).map((el) => el.dataset.spage);

test('#931 the search finds Experimental features in English and opens Advanced', async () => {
  const s = await open();
  s.page.sandbox.Settings.open('general', {});
  await settle();
  // the harness's search works: an existing setting of Advanced is found there
  assert.deepEqual((await searchFor(s, 'Developer mode')).map(words), ['Advanced']);
  const results = await searchFor(s, 'Experimental features');
  const advanced = results.find((el) => words(el) === 'Advanced');
  assert.equal(!!advanced, true, `a result "Advanced" (got ${JSON.stringify(results.map(words))})`);
  advanced.click();
  await settle();
  assert.deepEqual([openSections(s), shown(s.doc.querySelector('[data-testid="settings-experimental"]'))], [['advanced'], true]);
});

test('#931 the search finds the group by its pt-BR name and opens Avançado', async () => {
  const s = await open();
  await s.language('pt-BR');
  const heading = s.group().querySelector('h1, h2, h3, h4, legend, .s-subtitle');
  assert.equal(!!heading, true, 'the group has a heading');
  const name = words(heading);
  assert.doesNotMatch(name, /experimental features/i, 'the heading is translated');
  s.page.sandbox.Settings.open('general', {});
  await settle();
  const results = await searchFor(s, name);
  const advanced = results.find((el) => words(el) === 'Avançado');
  assert.equal(!!advanced, true, `a result "Avançado" for "${name}" (got ${JSON.stringify(results.map(words))})`);
  advanced.click();
  await settle();
  assert.deepEqual(openSections(s), ['advanced']);
});

// ---- the files around the module -------------------------------------------------------------------------------------

test('#931 settings.js stays under 1000 lines', () => {
  const lines = fs.readFileSync(path.join(REPO, 'packages/ui-kit/views/settings/settings.js'), 'utf8').split('\n').length;
  assert.equal(lines < 1000, true, `settings.js has ${lines} lines`);
});

for (const file of ['packages/contract/page-globals.js', 'scripts/typecheck.js', 'apps/desktop/renderer/index.html', 'apps/web/renderer/index.html']) {
  test(`#931 ${file} names settings-experimental.js`, () => {
    assert.equal(fs.readFileSync(path.join(REPO, file), 'utf8').includes('settings/settings-experimental.js'), true, `${file} names settings/settings-experimental.js`);
  });
}

test('#931 the module file exists', () => {
  const file = path.join(REPO, 'packages/ui-kit/views/settings/settings-experimental.js');
  assert.equal(fs.existsSync(file), true, 'settings-experimental.js exists');
});

// ---- the saved defaults -------------------------------------------------------------------------------------------------

test('#931 readSettings: a new workspace and a settings.json without the flags read the three flags off', () => {
  const os = require('os');
  const { readSettings } = require('@craftorio/engine/domains/workspace-files/settings');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftorio-931-'));
  try {
    const ws = { settings: path.join(dir, 'settings.json') };
    const fresh = readSettings(ws);
    fs.writeFileSync(ws.settings, JSON.stringify({ setupDone: true, costUnit: 'dollars' }));
    const absent = readSettings(ws);
    assert.deepEqual([FLAGS.map((k) => fresh[k]), FLAGS.map((k) => absent[k])], [[false, false, false], [false, false, false]]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
