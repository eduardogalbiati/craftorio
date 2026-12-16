// @ts-check
// The accounts of Accounts v2 (#907, packages/engine/service/areas/accounts.js): the list and the owner's changes.
// - Unlike the other channels', these arguments refuse a field they do not know, also inside `limits`: a credential
//   sent by mistake goes nowhere, and the refusal names the field and never its value. For the same reason a closed
//   text value is a pattern (an enum's refusal repeats the value), and `params` is always a list (a single name lets a
//   call without an argument skip the schema).
// - A change takes `revision`, config.json's from accounts:list, and answers { ok: true, revision } or a refusal
//   { ok: false, reason, message }; the reasons are in the area's header.
// - None of them is in packages/engine/control/allowlist.js: an outside session cannot read or change the accounts.

const {
  ACCOUNT_TYPE,
  POLICY,
  STRATEGY,
} = require('../../domains/accounts/store');
const {
  args,
  BOOL,
  described,
  INT,
  listOf,
  NUMBER,
  OBJECT,
  orNull,
  shape,
  STRING,
} = require('../schemas');

const ACCOUNT_ID = { type: 'string', minLength: 1, maxLength: 200, description: 'An account id, from accounts:list.' };
const NAME = { type: 'string', maxLength: 200, title: 'account name', pattern: '\\S', description: 'The name the owner gives the account.' };
const DIR = orNull({ type: 'string', maxLength: 4096, title: 'folder', pattern: '\\S', description: 'The CLI\'s config folder; null for its own default folder.' });
const REVISION = described(INT, 'The revision of the accounts this change is based on.');
// every one optional; the amounts and the threshold's steps are checked by the area, which says why
const LIMITS = {
  ...args({ threshold: NUMBER, minBalanceUsd: NUMBER, dailyUsd: NUMBER, weeklyUsd: NUMBER, monthlyUsd: NUMBER }),
  additionalProperties: false,
  description: 'The account\'s limits, replaced as a whole.',
};

const only = (/** @type {Record<string, any>} */ properties, /** @type {string[]} */ required = []) => ({ ...args(properties, required), additionalProperties: false });
const REFUSAL = { reason: STRING, message: STRING, reasons: listOf(STRING) };
const LISTED = described(shape({ ok: BOOL, revision: INT, distribution: OBJECT, accounts: listOf(OBJECT), ...REFUSAL }, ['ok']), 'The distribution { strategy, strategyInForce, threshold, reserve, policy, order } and the accounts in the owner\'s order { id, name, provider, type, dir, state, available, reasons, limits } with windows (a subscription) or balance and periods (an API account), or a refusal { ok: false, reason, message }.');
const CHANGED = described(shape({ ok: BOOL, revision: INT, ...REFUSAL }, ['ok']), 'The revision in force { ok: true, revision }, or a refusal { ok: false, reason, message } (cannot-resume: also the account\'s own reasons).');

module.exports = (/** @type {any} */ ctx) => {
  // a change: every field is required unless `optional`
  const change = (/** @type {string} */ channel, /** @type {string} */ method, /** @type {Record<string, any>} */ fields, /** @type {(data: any) => Promise<any>} */ fn, { optional = false } = {}) => {
    const params = ['revision', ...Object.keys(fields)];
    return { channel, method, params, schema: { params: only({ revision: REVISION, ...fields }, optional ? ['revision'] : params), result: CHANGED }, fn };
  };
  return [
    { channel: 'accounts:list', method: 'listAccounts', params: [], schema: { params: only({}), result: LISTED }, fn: async () => ctx.listAccounts() },
    change('accounts:add', 'addAccount', { name: NAME, provider: described(STRING, 'claude, codex or grok.'), type: ACCOUNT_TYPE, dir: DIR }, async (data) => ctx.addAccount(data)),
    change('accounts:pause', 'pauseAccount', { accountId: ACCOUNT_ID }, async (data) => ctx.pauseAccount(data)),
    // checks the sign-in, the quota and the balance first
    change('accounts:resume', 'resumeAccount', { accountId: ACCOUNT_ID }, async (data) => ctx.resumeAccount(data)),
    change('accounts:rename', 'renameAccount', { accountId: ACCOUNT_ID, name: NAME }, async (data) => ctx.renameAccount(data)),
    // keeps the profile folder; refused while a run is on the account
    change('accounts:remove', 'removeAccount', { accountId: ACCOUNT_ID }, async (data) => ctx.removeAccount(data)),
    change('accounts:confirmType', 'confirmAccountType', { accountId: ACCOUNT_ID, type: ACCOUNT_TYPE }, async (data) => ctx.confirmAccountType(data)),
    change('accounts:updateBalance', 'updateAccountBalance', { accountId: ACCOUNT_ID, usd: NUMBER }, async (data) => ctx.updateAccountBalance(data)),
    change('accounts:setLimits', 'setAccountLimits', { accountId: ACCOUNT_ID, limits: LIMITS }, async (data) => ctx.setAccountLimits(data)),
    // only the keys given are saved
    change('accounts:saveDistribution', 'saveAccountDistribution', { strategy: STRATEGY, threshold: NUMBER, reserve: BOOL, policy: POLICY, order: listOf(STRING) }, async (data) => ctx.saveDistribution(data), { optional: true }),
    // a saved change, a finished import or the check after a sign-in terminal closed (#910); no data: list again
    { event: 'accounts:changed', method: 'onAccountsChanged' },
  ];
};
