// @ts-check
// Service area: the accounts of Accounts v2 (#907): their list and each change the owner makes, one at a time
// (channels/accounts.js; the data: packages/engine/domains/accounts/store.js). A run started with the flag on takes its
// account from them (#908, domains/accounts/run-choice.js); one started with it off uses the accounts of Settings.
// - A change names the revision of config.json it was based on and answers { ok: true, revision }. Each saved one
//   emits accounts:changed, with no account data: a window lists again.
// - A refusal is an answer, { ok: false, reason, message }, since the server sends only an error's message. It changes
//   nothing, and its message never repeats a value it was given. A damaged file is an error and is left as it is.
// The reasons, in the order they are checked:
//   accounts-v2-off     the accountsV2 flag is off (the list too)
//   stale-revision      the configuration changed since the window read it, also while this change was being checked
//   unknown-account     no account has that id
//   unknown-provider    add: not a CLI of the app
//   one-account-only    add: the CLI (Grok) takes one account and has it
//   duplicate-folder    add: another account of the provider is on that folder, the CLI's default one included
//   cannot-resume       resume: signed out now, or anything else that keeps the account from being used (`reasons`)
//   live-run            remove: a real run, in any live process of the app, has an open session on the account
//   not-an-api-account  a dollar limit or a balance for an account that is not API
//   invalid-limit       a threshold outside 50 to 95 in steps of 5, an API account left with no limit, or a bad amount
//   strategy-off        the strategy's own flag is off
//   invalid-order       the order misses, repeats or invents an account
//   order-not-priority  another order while the strategy that results from the same save is not Priority
// - Add never creates or reads the profile folder. Remove never deletes it, and keeps the account's readings and ledger
//   lines: an id is never used again.
// - Removal compares the account's id with the one a session of a flag-on run records. A session with no id has the name
//   Settings gives the account: provider and folder, or provider and name once Settings no longer has that name. A simulated run uses no profile folder: it blocks nothing.
// - nextRunAccount (#916) tells the account the next new run of the queue should use, and changes nothing: the queue gives
//   the run (areas/runs.js nextQueuedRun), engine/run/first-agent.js its agent, forecastAccount the choice. A wait that
//   comes from exclusive use (#917) is the answer, with no fallback tried; the answer does not name it. A run it
//   cannot tell has `unavailable` with a fixed message, since an error's own text can quote an input or an override:
//     parent-accounts-v2-off  a child run whose parent started with Accounts v2 off
//     resumed-run             a child run that goes on from an earlier one, whose conversations keep their account
//     workflow-not-loaded     its workflow is missing or no longer valid
//     cannot-start            the start would be refused (an input, an override, the project)
//     no-agent                no step from the first one on has an agent that calls a model
//     no-account-provider     the provider is no CLI of the app, so it has no account
// - The sign-in terminal (#910, areas/terminals.js) asks here which account it opens on. Its refusals are client errors
//   (status 400), since term:open answers a terminal. When it closes, the account's sign-in is checked again and saved.

const registry = require('@craftorio/shared/providers');
const {
  describeAccount,
  inOrder,
} = require('../../domains/accounts/choice');
const {
  duplicateReason,
  newAccount,
} = require('../../domains/accounts/import');
const {
  limitsProblems,
  readBalance,
  readCaps,
  updateBalance,
} = require('../../domains/accounts/limits');
const {
  readAccount,
  recordSignIn,
} = require('../../domains/accounts/readings');
const {
  forecastAccount,
  runsInProgress,
} = require('../../domains/accounts/run-choice');
const {
  readConfig,
  readState,
  STRATEGY_FLAGS,
  THRESHOLD,
  writeConfig,
} = require('../../domains/accounts/store');
const {
  cliConfigDirs,
  samePath,
} = require('../../domains/platform');
const { readSettings } = require('../../domains/workspace');
const { turnAccountOptions } = require('../../engine/run-settings');
const {
  loadWorkflow,
  WorkflowRun,
} = require('../../engine/workflow');
const { clientError } = require('../common');

/**
 * @typedef {import('../../domains/accounts/store').Workspace & { runs: string }} Workspace
 * @typedef {import('../../domains/accounts/store').Account} Account
 * @typedef {import('../../domains/accounts/store').AccountLimits} AccountLimits
 * @typedef {import('../../domains/accounts/store').Config} Config
 * @typedef {import('../../domains/accounts/store').SavedConfig} SavedConfig
 * @typedef {'accounts-v2-off' | 'stale-revision' | 'unknown-account' | 'unknown-provider' | 'one-account-only'
 *   | 'duplicate-folder' | 'cannot-resume' | 'live-run' | 'not-an-api-account' | 'invalid-limit' | 'strategy-off'
 *   | 'invalid-order' | 'order-not-priority'} RefusalReason
 * @typedef {{ ok: true, revision: number }} Saved
 * @typedef {{ ok: false, reason: RefusalReason, message: string, reasons?: string[] }} Refused
 * @typedef {{ revision: number, accountId: string }} OnAccount
 * @typedef {{ provider: string, account?: string, account_id?: string, closed_at: string | null, id: string }} Session a run's, as recorded
 */

/** A change that is not made: thrown by the checks, answered by `answering`. */
class Refusal extends Error {
  constructor(/** @type {RefusalReason} */ reason, /** @type {string} */ message, /** @type {{ reasons?: string[] }} */ more = {}) {
    super(message);
    this.status = 400; // where it is thrown to the window instead of answered (accountToSignIn)
    this.answer = /** @type {Refused} */ ({ ok: false, reason, message, ...more });
  }
}

const stale = () => new Refusal('stale-revision', 'The accounts changed since they were read. Read them again and repeat the change.');

// what does not keep a paused account from being resumed
const RESUMES_WITH = new Set(['paused', 'type-to-confirm']);

// why the account of the next run cannot be told (the header)
const UNAVAILABLE = {
  'cannot-start': 'This run cannot start as it is: its start would be refused.',
  'no-account-provider': 'The first agent of this run is on a provider that has no accounts.',
  'no-agent': 'No agent of this run calls a model.',
  'parent-accounts-v2-off': 'The run that started this one began with Accounts v2 off, and this one follows it.',
  'resumed-run': 'This run goes on from an earlier one and keeps the accounts of its conversations.',
  'workflow-not-loaded': 'The workflow of this run does not load. Open it in Workflows to see why.',
};

// rounded: 100 - 33.3 is not 66.7 as a float
const percentLeft = (/** @type {number | null} */ used) => (used === null ? null : Math.round((100 - used) * 1e6) / 1e6);

function checkThreshold(/** @type {number | undefined} */ threshold) {
  if (threshold !== undefined && !THRESHOLD.enum.includes(threshold)) {
    throw new Refusal('invalid-limit', 'The threshold must be from 50 to 95, in steps of 5.');
  }
}

/** @returns {Workspace} the open workspace, kept by the change through its waits */
function enabledWorkspace(/** @type {any} */ ctx) {
  const { ws } = ctx;
  if (readSettings(ws).accountsV2 !== true) throw new Refusal('accounts-v2-off', 'Accounts v2 is off in this workspace.');
  return ws;
}

/** @returns {Config} */
function configAt(/** @type {Workspace} */ ws, /** @type {number} */ revision) {
  const config = readConfig(ws);
  if (config.revision !== revision) throw stale();
  return config;
}

/** @returns {Account} */
function accountIn(/** @type {Config} */ config, /** @type {string} */ accountId) {
  const account = config.accounts.find((a) => a.id === accountId);
  if (!account) throw new Refusal('unknown-account', 'This account is not in the list.');
  return account;
}

const withAccount = (/** @type {Config} */ { accounts }, /** @type {string} */ id, /** @type {Partial<Account>} */ fields) => (
  { accounts: accounts.map((a) => (a.id === id ? { ...a, ...fields } : a)) });

// What is known of an account, as the list shows it. One whose type is still to confirm shows its windows
function listedAccount(/** @type {Workspace} */ ws, /** @type {Config} */ config, /** @type {Account} */ account, /** @type {number} */ now) {
  const { id, name, provider, type, dir = null } = account;
  const query = { accountId: id, now };
  const limits = config.limits[id] ?? {};
  const base = { id, name, provider, type, dir, ...describeAccount(ws, query), limits };
  if (type === 'api') {
    return { ...base, balance: { ...readBalance(ws, query), minUsd: limits.minBalanceUsd ?? null }, periods: readCaps(ws, query) };
  }
  const windows = Object.entries(readAccount(ws, query).windows).map(([window, figure]) => [window, { ...figure, leftPercent: percentLeft(figure.usedPercent) }]);
  return { ...base, windows: Object.fromEntries(windows) };
}

module.exports = (/** @type {any} */ ctx) => {
  const onDefaultFolder = (/** @type {Pick<Account, 'provider' | 'dir'>} */ { provider, dir }) => (
    dir == null || samePath(dir, /** @type {Record<string, string>} */ (cliConfigDirs(ctx.host.cliHome))[provider]));

  // Whether the account is signed in, checked now. Only the check of a default folder asks the macOS Keychain
  /** @returns {Promise<{ signedIn: boolean, account?: string }>} */
  const checkSignIn = async (/** @type {Pick<Account, 'provider' | 'dir'>} */ { provider, dir }) => (
    onDefaultFolder({ provider, dir }) ? { signedIn: await ctx.signedInOnDefault(provider) } : ctx.accountStatus({ provider, dir }));

  /**
   * @template T
   * @param {() => Promise<T>} work
   * @returns {Promise<T | Refused>}
   */
  async function answering(work) {
    try { return await work(); } catch (e) {
      if (e instanceof Refusal) return e.answer;
      throw e;
    }
  }

  const changed = () => ctx.events.emit('accounts:changed', {});

  /** @returns {Promise<Saved>} */
  async function save(/** @type {Workspace} */ ws, /** @type {Config} */ { revision }, /** @type {Partial<Omit<SavedConfig, 'revision'>>} */ patch) {
    let saved;
    try { saved = await writeConfig(ws, patch, { revision }); } catch (e) {
      if (e.code === 'STALE_REVISION') throw stale();
      throw e;
    }
    changed();
    return { ok: true, revision: saved.revision };
  }

  /**
   * A change of one account: `change` gives what to save, null when it is already so.
   * @param {OnAccount} request
   * @param {(account: Account, config: Config, ws: Workspace) => Partial<SavedConfig> | null} change
   * @returns {Promise<Saved | Refused>}
   */
  const changeAccount = ({ revision, accountId }, change) => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const config = configAt(ws, revision);
    const patch = change(accountIn(config, accountId), config, ws);
    return patch ? save(ws, config, patch) : { ok: true, revision };
  });

  const listAccounts = () => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const config = readConfig(ws);
    readState(ws); // a damaged one is an error, also with no account to show
    const now = Date.now();
    const accounts = inOrder(config);
    const { strategy, strategyInForce, threshold, reserve, policy } = config;
    return {
      ok: true,
      revision: config.revision,
      distribution: { strategy, strategyInForce, threshold, reserve, policy, order: accounts.map((a) => a.id) },
      accounts: accounts.map((a) => listedAccount(ws, config, a, now)),
    };
  });

  // Whether the workflow of a queued run still loads: which of the two reasons a failed start gets
  function workflowLoads(/** @type {any} */ { run, file }) {
    try { return !!loadWorkflow(ctx.projectWorkflowFile(run.projectId, file)); } catch { return false; }
  }

  /** @returns {Promise<{ choices: import('../../engine/run/first-agent').Choice[] } | { unavailable: keyof typeof UNAVAILABLE }>} */
  async function choicesOf(/** @type {any} */ queued) {
    if (queued.parent && !queued.parent.accountsV2) return { unavailable: 'parent-accounts-v2-off' };
    if (queued.resumed) return { unavailable: 'resumed-run' };
    try {
      const choices = WorkflowRun.firstAgent(await queued.start());
      return choices ? { choices } : { unavailable: 'no-agent' };
    } catch { return { unavailable: workflowLoads(queued) ? 'cannot-start' : 'workflow-not-loaded' }; }
  }

  const nextRunAccount = () => answering(async () => {
    const ws = enabledWorkspace(ctx);
    // a damaged one is an error, also with no run or no account to tell
    readConfig(ws);
    readState(ws);
    runsInProgress(ws, { simulated: true });
    const queued = ctx.nextQueuedRun();
    if (!queued) return { ok: true, next: null };
    const { run, simulated } = queued;
    const untold = (/** @type {keyof typeof UNAVAILABLE} */ reason) => ({ ok: true, next: { run, unavailable: { reason, message: UNAVAILABLE[reason] } } });
    const found = await choicesOf(queued);
    if ('unavailable' in found) return untold(found.unavailable);
    // as a start with no eligible account does: the agent's fallbacks, then the wait of the last one (run/accounts.js openAccount);
    // under exclusive use (#917) the first wait, as no fallback is taken
    let waiting = {};
    for (const { provider, model } of found.choices) {
      if (!provider) return untold('no-account-provider');
      const pick = forecastAccount(ws, { provider, model, simulated });
      if (!pick.wait) return { ok: true, next: { run, provider, model, account: { id: pick.account.id, name: pick.account.name }, reason: pick.reason } };
      const { reason, nextAttempt, exclusiveUse } = pick.wait;
      waiting = { provider, model, wait: { reason, nextAttempt } };
      if (exclusiveUse) break;
    }
    return { ok: true, next: { run, ...waiting } };
  });

  const addAccount = (/** @type {{ revision: number, name: string, provider: string, type: Account['type'], dir: string | null }} */ { revision, name, provider, type, dir }) => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const config = configAt(ws, revision);
    // by its exact id: resolve() also takes a model's name
    if (!registry.clis().some((/** @type {{ id: string }} */ a) => a.id === provider)) throw new Refusal('unknown-provider', 'This provider is not one of the app\'s CLIs.');
    const reason = duplicateReason(config.accounts, { provider, dir }, cliConfigDirs(ctx.host.cliHome));
    if (reason === 'one-account-only') throw new Refusal(reason, 'This CLI has one account only, and it is already in the list.');
    if (reason) throw new Refusal(reason, 'Another account of this provider already uses this folder.');
    const account = newAccount({ name, provider, type, dir });
    return save(ws, config, { accounts: [...config.accounts, account], order: [...inOrder(config).map((a) => a.id), account.id] });
  });

  const pauseAccount = (/** @type {OnAccount} */ request) => changeAccount(request, (account, config) => (
    account.paused ? null : withAccount(config, account.id, { paused: true })));

  const renameAccount = (/** @type {OnAccount & { name: string }} */ { name, ...request }) => changeAccount(request, (account, config) => withAccount(config, account.id, { name }));

  const confirmAccountType = (/** @type {OnAccount & { type: Account['type'] }} */ { type, ...request }) => changeAccount(request, (account, config) => withAccount(config, account.id, { type }));

  const resumeAccount = (/** @type {OnAccount} */ { revision, accountId }) => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const { provider, dir, paused } = accountIn(configAt(ws, revision), accountId);
    if (!paused) return { ok: true, revision };
    // nothing records a sign-in as it changes: the saved one may be old
    const status = await checkSignIn({ provider, dir });
    await recordSignIn(ws, { accountId, status });
    const config = configAt(ws, revision); // the probe takes a while
    const blockers = describeAccount(ws, { accountId }).reasons.filter((r) => !RESUMES_WITH.has(r));
    // recordSignIn keeps no signed-out answer of a default folder
    const reasons = [...new Set([...(status.signedIn ? [] : ['sign-in-again']), ...blockers])];
    if (reasons.length) throw new Refusal('cannot-resume', `The account stays paused: ${reasons.join(', ')}.`, { reasons });
    return save(ws, config, withAccount(config, accountId, { paused: false }));
  });

  // After a sign-in terminal: never rejects, nobody waits for it and the app may be closing
  async function signInClosed(/** @type {Workspace} */ ws, /** @type {Account} */ account) {
    try {
      const status = await checkSignIn(account);
      if (!readConfig(ws).accounts.some((a) => a.id === account.id)) return; // removed meanwhile
      await recordSignIn(ws, { accountId: account.id, status });
      changed();
    } catch (e) { console.error('account sign-in check:', e); }
  }

  /**
   * The account a sign-in terminal opens on (areas/terminals.js), or a client error that says why not. The connection
   * types refused are the ones docs/agents/engine/providers.md says must not be offered.
   * @param {string} accountId
   * @returns {{ provider: string, dir: string | null, onClose: () => void }} onClose: to call once the terminal closed
   */
  function accountToSignIn(accountId) {
    const ws = enabledWorkspace(ctx); // kept: the owner may open another one before the terminal closes
    const account = accountIn(readConfig(ws), accountId);
    const { provider, type, dir = null } = account;
    if (type === 'api') throw clientError('The app cannot sign in to an API account: this connection type is not proved yet.');
    const adapter = registry.byId(provider);
    if (process.platform === 'darwin' && adapter?.macKeychainSignIn && !onDefaultFolder(account)) {
      throw clientError(`On macOS the app can sign in to one ${adapter.label} account only, the one on the CLI's default folder: its sign-in is kept in the Keychain, not in the account's folder.`);
    }
    return { provider, dir, onClose: () => { signInClosed(ws, account); } };
  }

  const updateAccountBalance = (/** @type {OnAccount & { usd: number }} */ { revision, accountId, usd }) => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const account = accountIn(configAt(ws, revision), accountId);
    if (account.type !== 'api') throw new Refusal('not-an-api-account', 'Only an API account has a balance.');
    if (!(Number.isFinite(usd) && usd >= 0)) throw new Refusal('invalid-limit', 'The balance must be an amount from US$ 0.');
    await updateBalance(ws, { accountId, usd });
    changed();
    // the one this change was checked on: a later one would hide from the window a change it has not read
    return { ok: true, revision };
  });

  const setAccountLimits = (/** @type {OnAccount & { limits: AccountLimits }} */ { limits, ...request }) => changeAccount(request, (account, config) => {
    const given = /** @type {AccountLimits} */ (Object.fromEntries(Object.entries(limits).filter(([, value]) => value !== undefined)));
    const { threshold, ...dollars } = given;
    if (account.type !== 'api' && Object.keys(dollars).length) throw new Refusal('not-an-api-account', 'Only an API account has limits in dollars.');
    checkThreshold(threshold);
    const problems = account.type === 'api' ? limitsProblems(given) : [];
    if (problems.length) throw new Refusal('invalid-limit', `The limits are not valid: ${problems.join('; ')}.`);
    return { limits: { ...config.limits, [account.id]: given } };
  });

  const saveDistribution = (/** @type {{ revision: number } & Partial<Pick<SavedConfig, 'strategy' | 'threshold' | 'reserve' | 'policy' | 'order'>>} */ { revision, strategy, threshold, reserve, policy, order }) => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const config = configAt(ws, revision);
    const flag = strategy && STRATEGY_FLAGS[strategy];
    if (flag && readSettings(ws)[flag] !== true) throw new Refusal('strategy-off', 'This strategy is off in this workspace.');
    checkThreshold(threshold);
    if (order) {
      const ids = inOrder(config).map((a) => a.id);
      if (order.length !== ids.length || !ids.every((id) => order.includes(id))) throw new Refusal('invalid-order', 'The order must have each account once.');
      const moved = ids.some((id, i) => order[i] !== id);
      if (moved && (strategy ?? config.strategy) !== 'priority') throw new Refusal('order-not-priority', 'The order can change only under the Priority strategy.');
    }
    return save(ws, config, { strategy, threshold, reserve, policy, order });
  });

  // Whether an open session of these runs is on the account
  function inUse(/** @type {Workspace} */ ws, /** @type {Account} */ account, /** @type {Session[]} */ sessions) {
    const inSettings = /** @type {Record<string, { name: string, dir: string }[]>} */ (turnAccountOptions(ws).accounts);
    /** @type {Record<string, string>} */
    const defaultDirs = cliConfigDirs(ctx.host.cliHome);
    const providerOf = (/** @type {string} */ name) => registry.resolve(name)?.id ?? name;
    const folder = account.dir ?? defaultDirs[account.provider];
    return sessions.some((s) => {
      // the orchestrator's is open for the whole run and starts no CLI
      if (s.closed_at || s.id === 'orchestrator') return false;
      if (s.account_id) return s.account_id === account.id;
      if (providerOf(s.provider) !== account.provider) return false;
      const dir = s.account ? inSettings[s.provider]?.find((a) => a.name === s.account)?.dir : defaultDirs[account.provider];
      return dir ? samePath(dir, folder) : s.account === account.name;
    });
  }

  const removeAccount = (/** @type {OnAccount} */ { revision, accountId }) => answering(async () => {
    const ws = enabledWorkspace(ctx);
    const config = configAt(ws, revision);
    const account = accountIn(config, accountId);
    const real = (/** @type {any[]} */ runs) => runs.filter((r) => !r.mock);
    const elsewhere = real(await ctx.runsElsewhere(ws)).flatMap((r) => r.sessions);
    // read after the wait, right before the write: a run of this process may have started meanwhile
    const here = real([...ctx.active.values()]).flatMap((r) => [...r.sessions.values()].map((s) => r.snapshot(s)));
    if (inUse(ws, account, [...elsewhere, ...here])) throw new Refusal('live-run', 'A run in progress is using this account. Remove it once the run ends.');
    const { [accountId]: _removed, ...limits } = config.limits;
    return save(ws, config, {
      accounts: config.accounts.filter((a) => a.id !== accountId),
      order: config.order.filter((id) => id !== accountId),
      limits,
      ...(config.exclusiveUse?.accountId === accountId ? { exclusiveUse: null } : {}),
    });
  });

  return {
    accountToSignIn,
    addAccount,
    confirmAccountType,
    listAccounts,
    nextRunAccount,
    pauseAccount,
    removeAccount,
    renameAccount,
    resumeAccount,
    saveDistribution,
    setAccountLimits,
    updateAccountBalance,
  };
};
