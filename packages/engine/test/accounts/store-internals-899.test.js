// #899: internal details of the accounts store (packages/engine/domains/accounts/store.js) the acceptance
// tests (store.test.js) leave out: refused values, files edited by hand and what a refusal leaves behind.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { layout } = require('../../domains/workspace/workspace');
const { readConfig, readState, writeConfig, writeState } = require('../../domains/accounts/store');

const KEY = 'sk-test-899-never-shown';

function newWorkspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-internals-899-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return layout(dir);
}
const accountsDir = (ws) => path.join(ws.root, 'accounts');
function saveByHand(ws, name, data) {
  fs.mkdirSync(accountsDir(ws), { recursive: true });
  fs.writeFileSync(path.join(accountsDir(ws), name), typeof data === 'string' ? data : JSON.stringify(data));
}

for (const [what, patch, message] of [
  ['an unknown strategy', { strategy: KEY }, /strategy/],
  ['an unknown policy', { policy: KEY }, /policy/],
  ['a threshold out of the steps', { threshold: 72 }, /threshold/],
  ['an amount JSON cannot hold', { limits: { a1: { dailyUsd: Infinity } } }, /limits\.a1\.dailyUsd/],
  ['a negative amount', { limits: { a1: { minBalanceUsd: -1 } } }, /limits\.a1\.minBalanceUsd/],
  ['its own revision', { revision: 9 }, /revision/],
  ['the strategy in force', { strategyInForce: 'smart' }, /strategyInForce/],
  ['no object', [], /object/],
]) {
  test(`#899 a change with ${what} is refused without repeating the value, and creates no folder`, async (t) => {
    const ws = newWorkspace(t);
    await assert.rejects(writeConfig(ws, patch, { revision: 0 }), (e) => {
      assert.match(e.message, message);
      assert.equal(e.message.includes(KEY), false);
      return true;
    });
    assert.equal(fs.existsSync(accountsDir(ws)), false);
  });
}

test('#899 an undefined key in a change keeps what was saved', async (t) => {
  const ws = newWorkspace(t);
  await writeConfig(ws, { threshold: 75 }, { revision: 0 });
  const config = await writeConfig(ws, { threshold: undefined, reserve: true }, { revision: 1 });
  assert.equal(config.threshold, 75);
  assert.equal(config.reserve, true);
});

test('#899 a key typed into the file by hand is reported by its name, never its value', (t) => {
  const ws = newWorkspace(t);
  saveByHand(ws, 'config.json', { revision: 1, apiKey: KEY });
  assert.throws(() => readConfig(ws), (e) => /config\.json.*apiKey/.test(e.message) && !e.message.includes(KEY));
  saveByHand(ws, 'config.json', `{ "apiKey": ${KEY}`);
  assert.throws(() => readConfig(ws), (e) => /config\.json/.test(e.message) && !e.message.includes(KEY));
});

test('#899 a file with no revision is damaged, and a damaged state.json is never replaced', async (t) => {
  const ws = newWorkspace(t);
  saveByHand(ws, 'config.json', {});
  assert.throws(() => readConfig(ws), /revision/);
  saveByHand(ws, 'state.json', '{ "accounts"');
  assert.throws(() => readState(ws), /state\.json/);
  await assert.rejects(writeState(ws, { accounts: {} }, { revision: 0 }), /state\.json/);
  assert.equal(fs.readFileSync(path.join(accountsDir(ws), 'state.json'), 'utf8'), '{ "accounts"');
});

test('#899 two writes at once in one process: one saved, one refused, and no lock is left', async (t) => {
  const ws = newWorkspace(t);
  const results = await Promise.allSettled([70, 80].map((threshold) => writeConfig(ws, { threshold }, { revision: 0 })));
  assert.deepEqual(results.map((r) => (r.status === 'fulfilled' ? 'saved' : r.reason.code)).sort(), ['STALE_REVISION', 'saved']);
  assert.deepEqual(fs.readdirSync(accountsDir(ws)), ['config.json']);
});

const imported = (fields) => /** @type {any} */ ({ id: 'a1', name: 'System default', provider: 'claude', dir: null, ...fields });

test('#902 an account whose type is to be confirmed is saved with type null', async (t) => {
  const ws = newWorkspace(t);
  await writeConfig(ws, { accounts: [imported({ type: null })] }, { revision: 0 });
  assert.deepEqual(readConfig(ws).accounts, [imported({ type: null })]);
});

for (const [what, fields] of /** @type {[string, object][]} */ ([['no type', {}], ['an empty type', { type: '' }], ['an unknown type', { type: KEY }]])) {
  test(`#902 an account with ${what} is still refused`, async (t) => {
    const ws = newWorkspace(t);
    await assert.rejects(writeConfig(ws, { accounts: [imported(fields)] }, { revision: 0 }), (e) => /type/.test(e.message) && !e.message.includes(KEY));
    assert.equal(fs.existsSync(accountsDir(ws)), false);
  });
}

test('#902 importedAt is absent until an import records it, and later changes keep it', async (t) => {
  const ws = newWorkspace(t);
  const importedAt = '2026-12-16T10:00:00.000Z';
  assert.equal('importedAt' in readConfig(ws), false);
  await writeConfig(ws, /** @type {any} */ ({ importedAt }), { revision: 0 });
  await writeConfig(ws, { threshold: 75 }, { revision: 1 });
  assert.equal(/** @type {any} */ (readConfig(ws)).importedAt, importedAt);
  await assert.rejects(writeConfig(ws, /** @type {any} */ ({ importedAt: 5 }), { revision: 2 }), /importedAt/);
});

const BALANCE = { usd: 5, updatedAt: '2026-12-16T10:00:00.000Z' };

test('#905 state.json keeps the balance of an account next to when it returns', async (t) => {
  const ws = newWorkspace(t);
  const accounts = { a1: { blockedUntil: null, balance: BALANCE }, a2: { balance: { ...BALANCE, usd: 0 } } };
  await writeState(ws, /** @type {any} */ ({ accounts }), { revision: 0 });
  assert.deepEqual(readState(ws).accounts, accounts);
});

for (const [what, balance, field] of /** @type {[string, object, RegExp][]} */ ([
  ['an unknown field', { ...BALANCE, apiKey: KEY }, /balance\W+apiKey/],
  ['a negative amount', { ...BALANCE, usd: -1 }, /balance\.usd/],
  ['an amount that is not a number', { ...BALANCE, usd: KEY }, /balance\.usd/],
  ['no amount', { updatedAt: BALANCE.updatedAt }, /balance\W+usd/],
  ['no time', { usd: 5 }, /balance\W+updatedAt/],
])) {
  test(`#905 a balance with ${what} is refused by its name, never its value, and creates no folder`, async (t) => {
    const ws = newWorkspace(t);
    await assert.rejects(writeState(ws, /** @type {any} */ ({ accounts: { a1: { balance } } }), { revision: 0 }), (e) => {
      assert.match(e.message, field);
      assert.equal(e.message.includes(KEY), false);
      return true;
    });
    assert.equal(fs.existsSync(accountsDir(ws)), false);
  });
}

test('#899 the defaults handed out are copies: changing them does not change the next read', (t) => {
  const ws = newWorkspace(t);
  readConfig(ws).accounts.push(/** @type {any} */ ({ id: 'x' }));
  assert.deepEqual(readConfig(ws).accounts, []);
});
