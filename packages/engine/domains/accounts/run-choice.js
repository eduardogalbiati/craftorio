// @ts-check
// The account of each run in progress (#908), in <workspace>/accounts/runs.json: { runs: [entry] }, one entry per run
// and provider. The run calls it through its step registry (engine/run/step-registry.js runAccounts()) and keeps
// the account it gets (engine/run/accounts.js).
// - pickAccount chooses (choice.js) and records in one operation under a slot, so two processes never lose an entry.
//   The run's own entry, or else the account its log names (`keep`), comes before a new choice while that account exists.
// - The slot is `runs`, never the store's `write`: writeState takes that one itself and would wait on this operation.
// - The entry goes when the run ends (releaseRun). One whose process is dead on this host does not count and goes with
//   the next write; the process of another host cannot be checked, so its entry counts until its run ends.
// - A simulated run's entry never counts for a real run.
// - An entry never has the account's folder or a credential: a field the schema does not list makes the file damaged.
//   A damaged file throws with its path and is left as it is, as in store.js.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { validateSchema } = require('@craftorio/shared/json-schema');
const {
  acquireSlot,
  pidAlive,
} = require('../../engine/machine-slot');
const { writeJsonSafe } = require('../workspace-files/atomic-state');
const { chooseAccount } = require('./choice');
const {
  readConfig,
  UTC_TIME,
} = require('./store');

/**
 * @typedef {import('./store').Workspace} Workspace
 * @typedef {import('./store').Account} Account
 * @typedef {{ runId: string, provider: string, accountId: string, name: string, reason: string, time: string, pid: number,
 *   host: string, simulated: boolean }} Entry time: when the account was picked (UTC ISO)
 * @typedef {{ id: string, reason: string }} Keep the account a recovered run was on, and why it was picked
 * @typedef {{ runId: string, provider: string, simulated: boolean, keep?: Keep | null, signal?: AbortSignal }} Request
 * @typedef {{ account: Account, reason: string, wait?: undefined }} Picked
 */

const TEXT = { type: 'string', minLength: 1 };
const ENTRY = {
  runId: TEXT,
  provider: TEXT,
  accountId: TEXT,
  name: { type: 'string' },
  reason: TEXT,
  time: UTC_TIME,
  pid: { type: 'integer', minimum: 1 },
  host: { type: 'string' },
  simulated: { type: 'boolean' },
};
const SCHEMA = {
  type: 'object',
  properties: { runs: { type: 'array', items: { type: 'object', properties: ENTRY, required: Object.keys(ENTRY), additionalProperties: false } } },
  required: ['runs'],
  additionalProperties: false,
};

const folder = (/** @type {Workspace} */ ws) => path.join(ws.root, 'accounts');
const runsFile = (/** @type {Workspace} */ ws) => path.join(folder(ws), 'runs.json');

/** @returns {Entry[]} every entry of the file, none when there is no file */
function readEntries(/** @type {Workspace} */ ws) {
  const file = runsFile(ws);
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const damaged = (/** @type {string} */ why) => new Error(`${file} is damaged and was left as it is: ${why}`);
  let saved;
  // the parser's own message quotes the text of the file
  try { saved = JSON.parse(text); } catch { throw damaged('not valid JSON'); }
  const problems = validateSchema(saved, SCHEMA, '');
  if (problems.length) throw damaged(problems.join('; '));
  return saved.runs;
}

const counts = (/** @type {Entry} */ { pid, host }) => host !== os.hostname() || pidAlive(pid);

/**
 * @template T
 * @param {Workspace} ws
 * @param {AbortSignal | undefined} signal ends the wait for the slot
 * @param {() => T} change
 * @returns {Promise<T>}
 */
async function locked(ws, signal, change) {
  const slot = await acquireSlot('runs', { dir: folder(ws), holder: 'accounts runs', pollMs: 50, waitMs: 15e3, maxHoldMs: 30e3, signal });
  try { return change(); } finally { slot.release(); }
}

/**
 * The runs in progress that count for a real run, or for a simulated one (which the real ones count for too).
 * @param {Workspace} ws
 * @param {{ simulated: boolean }} query
 * @returns {Entry[]}
 */
function runsInProgress(ws, { simulated }) {
  return readEntries(ws).filter((e) => (simulated || !e.simulated) && counts(e));
}

/**
 * The account with that id as it is now, null when it was removed.
 * @param {Workspace} ws
 * @param {string} id
 * @returns {Account | null}
 */
function findAccount(ws, id) {
  return readConfig(ws).accounts.find((a) => a.id === id) ?? null;
}

/**
 * Inside the slot: records the account the run is already on, when it still exists, else the one `choose` picks.
 * @template {Picked | import('./choice').Wait | null} R
 * @param {Workspace} ws
 * @param {Request} request
 * @param {() => R} choose
 * @returns {Picked | R}
 */
function record(ws, { runId, provider, simulated, keep }, choose) {
  const entries = readEntries(ws);
  const own = entries.find((e) => e.runId === runId && e.provider === provider);
  /** @returns {Picked | null} */
  const still = (/** @type {Keep | null | undefined} */ on) => {
    const account = on ? findAccount(ws, on.id) : null;
    return on && account ? { account, reason: on.reason } : null;
  };
  const pick = still(own && { id: own.accountId, reason: own.reason }) ?? still(keep) ?? choose();
  if (!pick || pick.wait) return pick;
  const { account, reason } = /** @type {Picked} */ (pick);
  /** @type {Entry} */
  const entry = {
    runId,
    provider,
    accountId: account.id,
    name: account.name,
    reason,
    time: own?.accountId === account.id ? own.time : new Date().toISOString(),
    pid: process.pid,
    host: os.hostname(),
    simulated,
  };
  // the run's other entries may still name the process it was recovered from
  const others = entries.filter((e) => e !== own && (e.runId === runId || counts(e)));
  writeJsonSafe(runsFile(ws), { runs: [...others, entry] });
  return pick;
}

/**
 * The run's account for the provider, recorded: the one it is on, else the owner's distribution's pick. Nothing is
 * recorded for a wait. Throws when a file is damaged.
 * @param {Workspace} ws
 * @param {Request & { model: string }} request
 * @returns {Promise<Picked | import('./choice').Wait>}
 */
function pickAccount(ws, { model, ...request }) {
  const { runId, provider, signal } = request;
  return locked(ws, signal, () => record(ws, request, () => chooseAccount(ws, { provider, model, runId })));
}

/**
 * Records again, under this process, the account a recovered run goes on with; nothing when it was removed.
 * @param {Workspace} ws
 * @param {Request} request
 * @returns {Promise<void>}
 */
async function renewRun(ws, request) {
  await locked(ws, request.signal, () => record(ws, request, () => null));
}

/**
 * Removes the entries of a run that ended.
 * @param {Workspace} ws
 * @param {string} runId
 * @returns {Promise<void>}
 */
async function releaseRun(ws, runId) {
  // a run that picked no account creates no folder
  if (!readEntries(ws).some((e) => e.runId === runId)) return;
  await locked(ws, undefined, () => {
    writeJsonSafe(runsFile(ws), { runs: readEntries(ws).filter((e) => e.runId !== runId && counts(e)) });
  });
}

module.exports = {
  findAccount,
  pickAccount,
  releaseRun,
  renewRun,
  runsInProgress,
};
