// @ts-check
// The provider accounts of a run, by one of two paths. The flag accountsV2 of Settings decides when the run starts
// (`accountsV2`, recorded as workflow.started `accounts_v2`), for the whole run: a recovered run reads its own log
// (none recorded: off) and a child run takes its parent's (childAccountOptions).
//
// Accounts v2 on (#908): the owner's distribution picks the account, through the registry's runAccounts()
// (domains/accounts/run-choice.js), which also records it in <workspace>/accounts/runs.json until the run ends.
// - One account per provider (`accountPicks`): agents that start together share the pending pick, and every later
//   session stays on it, also when the order changes or the owner pauses it. Only a removed account is picked again.
// - No account can take the work: the run waits (`run.waiting_credits`) until the next attempt the choice gives, else
//   for the cooldown, and asks again.
// - A usage limit never moves the run to another account of the provider (#912 will): its fallback chain applies,
//   whose provider gets its own pick, else the run waits and goes on on the same account.
// - A call refused by the general budget or the account's own limits (#909, turns.js attemptCall) is not a usage limit:
//   no fallback and no wait, the step fails with the reason.
// - Neither Settings' list of accounts nor accounts-out.json is read or written.
// - A provider that is no CLI of the app (the simulated one, a custom type) has no account.
//
// Accounts v2 off: the rest of this comment.
// Several accounts per provider (#312): Settings' `providers.<provider>.accounts` ([{ name, dir,
// enabled }], the constructor's `accounts`) are the provider's config folders, in order. A new
// session of an agent runs on the first enabled account that is not out (`turnAccount`), given to
// the CLI process through its config-folder variable (`sessionAccountEnv`, providers.accountEnv),
// never through the prompt. A turn that hits the account's usage limit marks it out until the reset
// time its message gives (the adapter's quotaReset) or for Settings' cooldown, and is repeated at
// once in a fresh session on the next account of the SAME provider (`agent.account_switch`); only
// after the provider's last account does the agent's #262 fallback chain apply (`nextFallback`),
// and with no chain the step waits for credits (`run.waiting_credits`) until an account is back.
// A provider without accounts (#584: the usual set-up, the one account the computer is signed in
// with) counts as one unnamed account: a usage limit marks it out the same way, and with no chain the
// turn waits until it is back (other agents still try it: a limit may be one model's only). Out of
// credits with no reset time (isCreditsOut) never waits: it fails the turn, as waiting would not
// bring the provider back.
// #651: which accounts are out, and until when, is kept in the workspace (`accountsOutFile`,
// <workspace>/accounts-out.json: { "<provider>|<account>": "<ISO time it is back>" }): every run reads it before
// choosing an account, so a run started or recovered after a restart, or another run, skips an account already out.
// #896: the rules a turn outside a run shares (the usable accounts, the file above) are in ../turn-account.js.

'use strict';

const registry = require('@craftorio/shared/providers');
const {
  accountEnv,
  isCreditsOut,
  isQuotaError,
  quotaResetAt,
  sleep,
} = require('../providers');
const { CALL_REFUSED } = require('../provider-limits');
const {
  DEFAULT_COOLDOWN_MS,
  enabledAccounts,
  outUntil,
  readOutFile,
  SIMULATION_KEY,
  writeOutFile,
} = require('../turn-account');
const { runAccounts } = require('./step-registry');

// setTimeout's longest delay: a longer wait for credits is waited in several parts
const MAX_SLEEP_MS = 2 ** 31 - 1;
// #908: the choice's next attempt came while it answered: ask again after this long
const RETRY_MS = 1000;

// #908: whether the run of these events started with Accounts v2 on
const startedAccountsV2 = (/** @type {any[]} */ events) => (events || []).find((e) => e?.type === 'workflow.started')?.accounts_v2 === true;

const methods = {
  // the constructor's options (kept out of it: its complexity is at its limit)
  setupAccounts(accounts, cooldownMs, outFile = null, /** @type {{ accountsV2?: boolean, accountsWorkspace?: any, recover?: any }} */ { accountsV2, accountsWorkspace, recover } = {}) {
    this.providerAccounts = accounts && typeof accounts === 'object' ? accounts : {};
    this.accountCooldownMs = Number(cooldownMs) > 0 ? Number(cooldownMs) : DEFAULT_COOLDOWN_MS;
    this.accountOut = new Map(); // `${provider}|${name}` -> epoch ms the account is back
    this.accountsOutFile = outFile || null; // #651
    // #908
    this.accountsV2 = recover ? startedAccountsV2(recover.events) : accountsV2 === true;
    this.accountsWorkspace = accountsWorkspace || null;
    if (this.accountsV2 && !this.accountsWorkspace) throw new Error('A run with Accounts v2 on needs the workspace of its accounts (accountsWorkspace).');
    this.accountPicks = new Map(); // provider id -> Promise<{ id, reason }>
    this.accountsBefore = new Map(); // provider id -> { id, reason } of a recovered run's log (seedAccounts)
  },

  // ---- Accounts v2 on (#908) ----

  // what workflow.started records of it
  accountsStartedFields() {
    return this.accountsV2 ? { accounts_v2: true } : {};
  },

  // what a child run takes from this one, whatever Settings says by then
  childAccountOptions() {
    return { accountsV2: this.accountsV2, accountsWorkspace: this.accountsWorkspace };
  },

  // the provider's id in the registry (a workflow may name its provider freely), null when it is no CLI of the app
  accountProvider(name) {
    const type = this.wf.providers?.[name]?.type;
    const adapter = type ? registry.byType(type) : registry.resolve(name);
    return adapter?.cli ? adapter.id : null;
  },

  // the run's account of the provider, as config.json has it now
  async keptAccount(agentName, agent, stepId) {
    const provider = this.accountProvider(agent.provider);
    if (!provider) return null;
    for (;;) {
      const pending = this.accountPicks.get(provider) ?? this.pickAccount(agentName, agent, provider, stepId);
      this.accountPicks.set(provider, pending);
      const drop = () => { if (this.accountPicks.get(provider) === pending) this.accountPicks.delete(provider); };
      let pick;
      try { pick = await pending; } catch (e) { drop(); throw e; }
      const account = runAccounts().findAccount(this.accountsWorkspace, pick.id);
      if (account) return { id: account.id, name: account.name, dir: account.dir ?? null, reason: pick.reason };
      drop(); // removed since
    }
  },

  accountRequest(provider) {
    return { runId: this.runId, provider, simulated: !!this.machine.simulated, keep: this.accountsBefore.get(provider) ?? null, signal: this.abort.signal };
  },

  async pickAccount(agentName, agent, provider, stepId) {
    for (;;) {
      const pick = await runAccounts().pickAccount(this.accountsWorkspace, { ...this.accountRequest(provider), model: agent.model });
      if (!pick.wait) return { id: pick.account.id, reason: pick.reason };
      const next = Date.parse(pick.wait.nextAttempt ?? '');
      const now = Date.now();
      await this.waitForCredits(agentName, agent.provider, stepId, next > now ? next : now + (Number.isNaN(next) ? this.accountCooldownMs : RETRY_MS));
    }
  },

  // a recovered run's accounts, from its sessions' snapshots (the last one of each provider)
  seedAccounts(snapshots) {
    if (!this.accountsV2) return;
    for (const snap of snapshots) {
      // a simulated session's provider is `mock`
      const provider = snap.account_id && snap.choice_reason ? this.accountProvider(snap.simulates || snap.provider) : null;
      if (provider) this.accountsBefore.set(provider, { id: snap.account_id, reason: snap.choice_reason });
    }
  },

  // Gives a recovered session the folder of the account that opened it → whether its conversation can go on (no account:
  // it can). #908: found by its id with Accounts v2 on, where a null folder is the CLI's default one.
  restoreSessionAccount(session) {
    if (!session.account && !session.accountId) return true;
    const account = this.sessionAccount(session);
    session.accountDir = account?.dir || null;
    return !!account;
  },

  // The account a recovered session was opened on: { dir }, or null when it is gone. With a damaged config.json the
  // conversation is left behind too: the agent's next session reads the file again and fails with its name.
  sessionAccount(session) {
    if (!session.accountId) return this.enabledAccounts(session.provider).find((a) => a.name === session.account) || null;
    try { return runAccounts().findAccount(this.accountsWorkspace, session.accountId); } catch { return null; }
  },

  // a recovered run counts as in progress again from its start: a conversation it goes on with asks for no account
  async renewAccounts() {
    for (const provider of this.recovered ? this.accountsBefore.keys() : []) {
      try { await runAccounts().renewRun(this.accountsWorkspace, this.accountRequest(provider)); } catch (e) {
        if (this.abort.signal.aborted) return;
        this.emitEvent('log', { level: 'warn', message: `accounts: could not record the ${provider} account of the recovered run (${e.message})` });
      }
    }
  },

  // the end of the run, whatever its status: its turns are over, so no pick is pending
  async releaseAccounts() {
    if (!this.accountsV2) return;
    try { await runAccounts().releaseRun(this.accountsWorkspace, this.runId); } catch (e) {
      this.emitEvent('log', { level: 'warn', message: `accounts: could not remove the run from the runs in progress (${e.message})` });
    }
  },

  // ---- Accounts v2 off, and what both share ----

  // #651: the accounts the workspace knows are out (accounts-out.json) into accountOut, the later time winning
  // (a simulation's own entries, `simulation:` keys: a simulated limit never marks a real account out)
  readAccountsOut() {
    const prefix = this.outKeyPrefix();
    for (const [key, until] of Object.entries(readOutFile(this.accountsOutFile))) {
      if (key.startsWith(SIMULATION_KEY) !== !!prefix) continue;
      const own = key.slice(prefix.length);
      if (until > (this.accountOut.get(own) || 0)) this.accountOut.set(own, until);
    }
  },

  outKeyPrefix() {
    return this.machine?.simulated ? SIMULATION_KEY : '';
  },

  // #651: an account out, kept in the workspace's file
  keepAccountOut(key, until) {
    if (!this.accountsOutFile) return;
    try {
      writeOutFile(this.accountsOutFile, this.outKeyPrefix() + key, until);
    } catch (e) {
      this.emitEvent('log', { level: 'warn', message: `accounts: could not keep ${key} out until ${new Date(until).toISOString()} (${e.message})` });
    }
  },

  enabledAccounts(provider) {
    return enabledAccounts(this.providerAccounts, provider);
  },

  accountBackAt(provider, name) {
    return this.accountOut.get(`${provider}|${name}`) || 0;
  },

  // the first enabled account of the provider that is not out, or null
  firstAccount(provider) {
    this.readAccountsOut();
    return this.enabledAccounts(provider).find((a) => this.accountBackAt(provider, a.name) <= Date.now()) || null;
  },

  // The account a new session of the agent runs on: null when its provider has no accounts; when
  // every account is out, the step waits for credits first.
  async turnAccount(agentName, agent, stepId) {
    if (this.accountsV2) return this.keptAccount(agentName, agent, stepId); // #908
    if (!this.enabledAccounts(agent.provider).length) return null;
    for (;;) {
      const account = this.firstAccount(agent.provider);
      if (account) return account;
      await this.waitForCredits(agentName, agent.provider, stepId);
    }
  },

  // #470 (SEC-5): the variables the workflow passes to its agents and commands beyond the allowlist
  // (`env: { passthrough: [NAME, ...] }`, packages/engine/engine/child-env.js)
  envPassthrough() {
    return (this.wf?.env?.passthrough || []).map(String);
  },

  // the CLI process's variables for the session's account ({} without one)
  sessionAccountEnv(session, providerType) {
    return accountEnv(providerType, session.account || session.accountId ? { dir: session.accountDir } : null);
  },

  // Marks the session's account out (until its reset time when the message gives one in the future,
  // else for the cooldown: a simulated reset in the past counts as none; #584: the provider's unnamed
  // account when it has none) and returns the next account of the provider, recording the switch;
  // null when none is left (or no account).
  nextAccount(agentName, agent, session, providerType, err) {
    if (this.accountsV2) return null; // #908: the run stays on its account
    const until = outUntil(providerType, err.message, this.accountCooldownMs);
    const key = `${agent.provider}|${session.account || ''}`;
    this.accountOut.set(key, until);
    this.keepAccountOut(key, until);
    if (!session.account) return null;
    const next = this.firstAccount(agent.provider);
    if (!next) return null;
    this.emitEvent('agent.account_switch', {
      agent: agentName, step_id: session.stepId || null, provider: agent.provider, from: session.account, to: next.name,
      reason: err.message, until: new Date(until).toISOString(),
    });
    return next;
  },

  // No account of the provider left: the run waits (the orchestrator `waiting`) until the first one
  // is back; stop() ends the wait (Cancelled). Gates are not involved: a gate still waits for its answer.
  // until (#908): the time to wait for, with Accounts v2 on.
  async waitForCredits(agentName, provider, stepId, /** @type {number | null} */ until = null) {
    const back = until ?? this.firstBackAt(provider);
    this.emitEvent('run.waiting_credits', {
      agent: agentName, step_id: stepId || null, provider, until: Number.isFinite(back) && back > 0 ? new Date(back).toISOString() : null,
    });
    this.setStatus(this.orchestrator, 'waiting');
    await sleep(Math.min(MAX_SLEEP_MS, Math.max(0, back - Date.now())), this.abort.signal);
    this.setStatus(this.orchestrator, 'active');
  },

  // when the first account of the provider is back (epoch ms)
  firstBackAt(provider) {
    const enabled = this.enabledAccounts(provider);
    return enabled.length ? Math.min(...enabled.map((a) => this.accountBackAt(provider, a.name))) : this.accountBackAt(provider, '');
  },

  // #262: the next entry of the agent's fallback chain, taken: the agent stays there for the run and
  // its next session records what it fell back from. false when the chain has none left.
  takeFallback(agentName, agent, def, stepId, err) {
    const next = this.nextFallback(agentName, agent);
    if (!next) return false;
    const from = `${agent.provider}:${agent.model}`;
    Object.assign(def, { provider: next.provider, model: next.model });
    this.ctx.agents[agentName] = { provider: next.provider, model: next.model };
    this.fallbackAt.get(agentName).pending = { from, reason: err.message };
    this.emitEvent('agent.fallback', { agent: agentName, step_id: stepId, from, to: `${next.provider}:${next.model}`, reason: err.message });
    return true;
  },

  // A failed turn of agentTurn. Out of credits / past its usage limit: the next account of the same
  // provider, else the next entry of the fallback chain (#262), else a wait for credits (#584: with
  // or without accounts), unless out of credits with no reset time in the future; each repeats the
  // turn in a fresh session (from the agent's handoff note). Anything else fails the turn as before, a refused
  // call (#909) included, whatever its message says.
  async recoverTurn(err, t) {
    if (this.retrospectiveTrigger) throw err;
    const { session, persistent, agentName, agent, def, providerType, stepId } = t;
    const quota = !this.abort.signal.aborted && err.code !== CALL_REFUSED && isQuotaError(providerType, err.message);
    const moved = quota && (!!this.nextAccount(agentName, agent, session, providerType, err) || this.takeFallback(agentName, agent, def, stepId, err));
    const resets = (quotaResetAt(providerType, err.message) || 0) > Date.now();
    const wait = quota && !moved && (resets || !isCreditsOut(err.message));
    if (!moved && !wait) {
      if (persistent) this.setStatus(session, 'error');
      else this.closeSession(session, 'failed');
      throw err;
    }
    this.closeSession(session, 'failed');
    if (persistent) this.agentSessions.delete(agentName);
    if (wait) await this.waitForCredits(agentName, agent.provider, stepId, this.accountsV2 ? outUntil(providerType, err.message, this.accountCooldownMs) : null);
    return this.agentTurn(agentName, t.prompt, t.turnOpts);
  },
};

module.exports = {
  DEFAULT_COOLDOWN_MS,
  methods,
};
