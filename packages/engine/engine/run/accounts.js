// @ts-check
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

const {
  accountEnv,
  isCreditsOut,
  isQuotaError,
  quotaResetAt,
  sleep,
} = require('../providers');
const {
  DEFAULT_COOLDOWN_MS,
  enabledAccounts,
  outUntil,
  readOutFile,
  writeOutFile,
} = require('../turn-account');

// setTimeout's longest delay: a longer wait for credits is waited in several parts
const MAX_SLEEP_MS = 2 ** 31 - 1;
// #651: the prefix of a simulation's entries in accounts-out.json, and in the accounts ledger (#903)
const SIMULATION_KEY = 'simulation:';

const methods = {
  // the constructor's options (kept out of it: its complexity is at its limit)
  setupAccounts(accounts, cooldownMs, outFile = null) {
    this.providerAccounts = accounts && typeof accounts === 'object' ? accounts : {};
    this.accountCooldownMs = Number(cooldownMs) > 0 ? Number(cooldownMs) : DEFAULT_COOLDOWN_MS;
    this.accountOut = new Map(); // `${provider}|${name}` -> epoch ms the account is back
    this.accountsOutFile = outFile || null; // #651
  },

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
    return accountEnv(providerType, session.account ? { dir: session.accountDir } : null);
  },

  // Marks the session's account out (until its reset time when the message gives one in the future,
  // else for the cooldown: a simulated reset in the past counts as none; #584: the provider's unnamed
  // account when it has none) and returns the next account of the provider, recording the switch;
  // null when none is left (or no account).
  nextAccount(agentName, agent, session, providerType, err) {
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
  async waitForCredits(agentName, provider, stepId) {
    const enabled = this.enabledAccounts(provider);
    const back = enabled.length ? Math.min(...enabled.map((a) => this.accountBackAt(provider, a.name))) : this.accountBackAt(provider, '');
    this.emitEvent('run.waiting_credits', {
      agent: agentName, step_id: stepId || null, provider, until: Number.isFinite(back) && back > 0 ? new Date(back).toISOString() : null,
    });
    this.setStatus(this.orchestrator, 'waiting');
    await sleep(Math.min(MAX_SLEEP_MS, Math.max(0, back - Date.now())), this.abort.signal);
    this.setStatus(this.orchestrator, 'active');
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
  // turn in a fresh session (from the agent's handoff note). Anything else fails the turn as before.
  async recoverTurn(err, t) {
    if (this.retrospectiveTrigger) throw err;
    const { session, persistent, agentName, agent, def, providerType, stepId } = t;
    const quota = !this.abort.signal.aborted && isQuotaError(providerType, err.message);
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
    if (wait) await this.waitForCredits(agentName, agent.provider, stepId);
    return this.agentTurn(agentName, t.prompt, t.turnOpts);
  },
};

module.exports = {
  DEFAULT_COOLDOWN_MS,
  methods,
  SIMULATION_KEY,
};
