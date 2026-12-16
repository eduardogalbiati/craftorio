// @ts-check
// Which account takes the work, in the owner's order (#906). A run with Accounts v2 on gets its account from
// chooseAccount, through run-choice.js (#908), and so does a call outside a run (support-turn.js, #914), which also uses
// describeAccount and nextAttemptOf; service/areas/accounts.js uses describeAccount and inOrder (#907).
// chooseAccount(ws, { provider, model, runId, now, last }) looks only at the accounts of `provider` and answers with one of:
// - { account, reason, skipped }: the pick. Its reason:
//     below-threshold  a subscription with every known window under the account's threshold
//     unknown-quota    a subscription with no known figure, neither empty nor unlimited: the provider's notice stops it
//     reserve          a subscription at or above its threshold and under 100%, with the reserve on
//     within-limits    an API account under its own limits
//     next-in-turn     every pick made by Alternating, whatever its pass (#911)
// - { wait: { reason, nextAttempt }, skipped }: `no-accounts` of this provider, or `none-eligible`. nextAttempt (UTC
//   ISO) is the earliest known return among the accounts that only time holds back, null when none is known.
// skipped: the accounts passed over, [{ accountId, state, reasons }]: the ones before the pick in the owner's order (in
// the turn's under Alternating) and the ones an earlier pass tried; every account when the answer is a wait.
// describeAccount(ws, { accountId, now }) gives { state, available, reasons }. The choice starts from the same
// description, so the two cannot disagree. A reason with a state (the first one in this order is the account's):
//   paused           paused            the owner paused it
//   sign-in-again    session-expired
//   unavailable      provider-unavailable
//   quota            limit-reached     a block still in force, a window at 100%, or at the threshold with the reserve off
//   min-balance      protected-balance
//   daily-cap, weekly-cap, monthly-cap  cap-reached
// nextAttemptOf(ws, { accountId, reasons, now }) gives when one account returns, by the rule of `nextAttempt`.
// The others leave it `connected` and not available: `type-to-confirm`, `unknown-balance` and `no-limits` (limits.js).
// Only a choice gives these, and they never change the state:
//   model-not-supported  the model is known to be another provider's; an unrecognized name excludes nobody
//   unknown-price        an API account and a model with no known price
//   policy               an API account the policy leaves out, or keeps for after the subscriptions
//   quota                also a subscription above its threshold left for the reserve: available, but passed over
// - `out` (#912): the accounts a run knows are out, by id, and until when. Each counts as a block of its provider until
//   then, also for `nextAttempt`: a simulated run's limit is not in state.json.
// - Alternating starts at the account after `last`, the last one used (alternating.js, #911), which run-choice.js reads and
//   gives; the passes stay the same. With its flag off it chooses as Priority (`strategyInForce`).
// - Smart chooses as Priority, `exclusiveUse` is not read and `runId` is not used until their issues.
// - chooseAccount, describeAccount and nextAttemptOf only read: run-choice.js records a run's pick. A damaged file throws, never a pick or a wait.

const { resolve } = require('@craftorio/shared/providers');
const { priceOf, tokensCost } = require('@craftorio/shared/session-cost');
const { readSettings } = require('../workspace-files/settings');
const { inTurn } = require('./alternating');
const { CAPS, checkLimits } = require('./limits');
const { readAccount } = require('./readings');
const { readConfig } = require('./store');

/**
 * @typedef {import('./store').Workspace} Workspace
 * @typedef {import('./store').Account} Account
 * @typedef {import('./store').Config} Config
 * @typedef {import('./store').Policy} Policy
 * @typedef {'paused' | 'session-expired' | 'provider-unavailable' | 'limit-reached' | 'protected-balance' | 'cap-reached'
 *   | 'connected'} AccountStateName
 * @typedef {'paused' | 'sign-in-again' | 'unavailable' | 'quota' | 'type-to-confirm' | import('./limits').BlockReason} AccountReason
 * @typedef {AccountReason | 'model-not-supported' | 'unknown-price' | 'policy'} SkipReason
 * @typedef {{ state: AccountStateName, available: boolean, reasons: AccountReason[] }} Description
 * @typedef {{ accountId: string, state: AccountStateName, reasons: SkipReason[] }} Skipped
 * @typedef {'below-threshold' | 'unknown-quota' | 'reserve' | 'within-limits' | 'next-in-turn'} PickReason
 * @typedef {{ account: Account, reason: PickReason, skipped: Skipped[], wait?: undefined }} Pick
 * @typedef {{ wait: { reason: 'no-accounts' | 'none-eligible', nextAttempt: string | null }, skipped: Skipped[] }} Wait
 * @typedef {{ state: AccountStateName, reasons: AccountReason[], aboveThreshold: boolean, unknownQuota: boolean,
 *   returnsAt: number | null }} Evaluation returnsAt: when all its quota and caps have renewed (epoch ms), null when
 *   one is not known or there is none
 * @typedef {Omit<Evaluation, 'reasons'> & { account: Account, reasons: SkipReason[] }} Candidate
 * @typedef {{ types: Account['type'][], reserve?: boolean }} Pass reserve: subscriptions above their threshold too
 */

/** @type {Partial<Record<AccountReason, AccountStateName>>} */
const STATE_OF = {
  paused: 'paused',
  'sign-in-again': 'session-expired',
  unavailable: 'provider-unavailable',
  quota: 'limit-reached',
  'min-balance': 'protected-balance',
  ...Object.fromEntries(CAPS.map(({ reason }) => [reason, 'cap-reached'])),
};

/** @type {Set<SkipReason>} what goes away by itself */
const RENEWS = new Set(['quota', ...CAPS.map(({ reason }) => reason)]);

/** @type {Pass} */
const RESERVE = { types: ['subscription'], reserve: true };
/** @type {Record<Policy, Pass[]>} */
const PASSES = {
  'subscriptions-only': [{ types: ['subscription'] }, RESERVE],
  'api-reserve': [{ types: ['subscription'] }, RESERVE, { types: ['api'] }],
  'subscriptions-and-api': [{ types: ['subscription', 'api'] }, RESERVE],
};

/** @returns {Evaluation} */
function evaluate(/** @type {Workspace} */ ws, /** @type {Config} */ config, /** @type {Account} */ account, /** @type {number} */ now, /** @type {number} */ out = 0) {
  const { windows, blockedUntil: saved, signIn } = readAccount(ws, { accountId: account.id, now });
  // the later of the block in state.json and the one only the run knows (#912)
  const blockedUntil = out > Math.max(now, Date.parse(saved ?? '') || 0) ? new Date(out).toISOString() : saved;
  const threshold = config.limits[account.id]?.threshold ?? config.threshold;
  const limited = Object.values(windows).filter((w) => !w.noLimit);
  const at = (/** @type {number} */ percent) => limited.filter((w) => w.usedPercent !== null && w.usedPercent >= percent);
  const full = at(config.reserve ? 100 : threshold);
  const limits = account.type === 'api' ? checkLimits(ws, { accountId: account.id, now }) : null;
  const blockedBy = limits?.blockedBy ?? [];
  const caps = CAPS.filter(({ reason }) => blockedBy.includes(reason));

  // in the order of the states: the first one that has a state gives the account's
  /** @type {AccountReason[]} */
  const reasons = [];
  if (account.paused) reasons.push('paused');
  if (signIn === 'sign-in-again' || signIn === 'unavailable') reasons.push(signIn);
  if (blockedUntil || full.length) reasons.push('quota');
  reasons.push(...blockedBy);
  if (account.type === null) reasons.push('type-to-confirm');

  const renewals = [
    ...(blockedUntil ? [blockedUntil] : []),
    ...full.map((w) => w.end),
    ...caps.map(({ period }) => limits?.periods.find((p) => p.period === period)?.resetsAt),
  ].map((time) => Date.parse(time ?? ''));
  const last = Math.max(...renewals); // NaN when one is not known
  return {
    state: reasons.map((r) => STATE_OF[r]).find(Boolean) ?? 'connected',
    reasons,
    aboveThreshold: at(threshold).length > 0,
    unknownQuota: limited.length > 0 && limited.every((w) => w.usedPercent === null),
    returnsAt: Number.isFinite(last) ? last : null,
  };
}

// When an account held back by these reasons returns (epoch ms), null when one does not go away by itself or is not known
function backAt(/** @type {SkipReason[]} */ reasons, /** @type {Evaluation['returnsAt']} */ returnsAt) {
  return reasons.every((r) => RENEWS.has(r)) ? returnsAt : null;
}

// The rule of the ledger's costOf: a price that is not a number is not known
function hasPrice(/** @type {Workspace} */ ws, /** @type {string} */ model) {
  const price = priceOf(model, readSettings(ws).prices);
  return !!price && Number.isFinite(tokensCost({ input: 1, output: 1, cache_read: 1 }, price));
}

/**
 * The accounts in the owner's order, the ones missing from it last.
 * @param {{ accounts: Account[], order: string[] }} config
 * @returns {Account[]}
 */
function inOrder({ accounts, order }) {
  const place = (/** @type {Account} */ { id }) => (order.includes(id) ? order.indexOf(id) : order.length);
  return [...accounts].sort((a, b) => place(a) - place(b));
}

/** @returns {Skipped} */
function skippedEntry(/** @type {Candidate} */ { account, state, reasons }) {
  // available, but the policy or its threshold left it for a later pass
  /** @type {SkipReason[]} */
  const later = [account.type === 'api' ? 'policy' : 'quota'];
  return { accountId: account.id, state, reasons: reasons.length ? reasons : later };
}

/** @returns {PickReason} the reason of the pass */
function pickReason(/** @type {Candidate} */ { account, unknownQuota }, /** @type {Pass} */ pass) {
  if (account.type === 'api') return 'within-limits';
  if (pass.reserve) return 'reserve';
  return unknownQuota ? 'unknown-quota' : 'below-threshold';
}

/** @returns {Account} */
function accountIn(/** @type {Config} */ config, /** @type {string} */ accountId) {
  const account = config.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`No account "${accountId}" in config.json`);
  return account;
}

/**
 * The state of an account at `now`, and everything that keeps it from being used. Throws for an account that is not
 * in config.json and when a file is damaged.
 * @param {Workspace} ws
 * @param {{ accountId: string, now?: number }} query
 * @returns {Description}
 */
function describeAccount(ws, { accountId, now = Date.now() }) {
  const config = readConfig(ws);
  const { state, reasons } = evaluate(ws, config, accountIn(config, accountId), now);
  return { state, available: !reasons.length, reasons };
}

/**
 * When an account that `reasons` hold back can be tried again (UTC ISO), null when it is not known. `reasons`: the ones
 * of describeAccount that stop the caller. Throws as describeAccount does.
 * @param {Workspace} ws
 * @param {{ accountId: string, reasons: SkipReason[], now?: number }} query
 * @returns {string | null}
 */
function nextAttemptOf(ws, { accountId, reasons, now = Date.now() }) {
  const config = readConfig(ws);
  const at = backAt(reasons, evaluate(ws, config, accountIn(config, accountId), now).returnsAt);
  return at === null ? null : new Date(at).toISOString();
}

/**
 * The first account of the provider that can take the work, or why none can and when to try again. `last`: the last
 * account used, which only Alternating looks at. `out`: the accounts the run knows are out -> until when (epoch ms).
 * @param {Workspace} ws
 * @param {{ provider: string, model: string, runId?: string | null, now?: number,
 *   last?: import('./alternating').Last | null, out?: Map<string, number> }} request
 * @returns {Pick | Wait}
 */
function chooseAccount(ws, { provider, model, now = Date.now(), last = null, out = new Map() }) {
  const config = readConfig(ws);
  const alternating = config.strategyInForce === 'alternating';
  const accounts = inOrder(config).filter((a) => a.provider === provider);
  const passes = PASSES[config.policy];
  const modelProvider = resolve(model)?.id ?? provider;
  const priced = hasPrice(ws, model);
  /** @type {Candidate[]} */
  const candidates = (alternating ? inTurn(accounts, last) : accounts).map((account) => {
    const evaluation = evaluate(ws, config, account, now, out.get(account.id));
    /** @type {SkipReason[]} */
    const reasons = [...evaluation.reasons];
    if (modelProvider !== provider) reasons.push('model-not-supported');
    if (account.type === 'api' && !priced) reasons.push('unknown-price');
    if (account.type === 'api' && !passes.some((p) => p.types.includes('api'))) reasons.push('policy');
    return { ...evaluation, account, reasons };
  });

  /** @type {Set<Candidate>} */
  const tried = new Set();
  for (const pass of passes) {
    for (const [i, candidate] of candidates.entries()) {
      const { account, reasons, aboveThreshold } = candidate;
      if (!pass.types.includes(account.type)) continue;
      const left = account.type === 'subscription' && aboveThreshold && !pass.reserve;
      if (reasons.length || left) {
        tried.add(candidate);
        continue;
      }
      const skipped = candidates.filter((c, j) => c !== candidate && (j < i || tried.has(c))).map(skippedEntry);
      return { account, reason: alternating ? 'next-in-turn' : pickReason(candidate, pass), skipped };
    }
  }

  const returns = candidates.flatMap((c) => backAt(c.reasons, c.returnsAt) ?? []);
  return {
    wait: {
      reason: candidates.length ? 'none-eligible' : 'no-accounts',
      nextAttempt: returns.length ? new Date(Math.min(...returns)).toISOString() : null,
    },
    skipped: candidates.map(skippedEntry),
  };
}

module.exports = {
  chooseAccount,
  describeAccount,
  inOrder,
  nextAttemptOf,
};
