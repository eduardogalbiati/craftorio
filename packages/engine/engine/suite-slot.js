// One whole suite at a time per machine (#455): a whole-suite round of the suite step (suite-step.js
// runSuite's `slot`) waits for the machine-wide `suite` slot (machine-slot.js) before its command and
// frees it when the command ends, however it ends; the command's child inherits it (SUITE_SLOT_ENV).
// A focused (`files`) or simulated round never takes it. `suiteSlotRun` returns the `run` to call (#610: the time it
// waited goes into the round's output, `slot_waited_ms`).

const fs = require('fs');
const {
  acquireSlot,
  machineSlotDir,
  SUITE_MAX_HOLD_MS,
  SUITE_SLOT,
  SUITE_SLOT_ENV,
} = require('./machine-slot');

// slot: { dir, holder, onWait(holder), pollMs }; the wait ends with the signal (throws 'Cancelled').
// #465: the wait is written to the round's log when it starts (its live terminal shows it).
// #610 out: the round's output, which records a wait of a second or more as `slot_waited_ms` (not the round's time)
async function suiteSlotRun({ slot, mock, scope, signal, logFile, run, out = null }) {
  if (mock || !slot || scope === 'files') return run;
  let said = false;
  const onWait = (holder) => {
    if (logFile && !said) {
      said = true;
      try { fs.appendFileSync(logFile, `# waiting for the suite slot (run ${holder?.holder || '?'}, pid ${holder?.pid ?? '?'})\n`); } catch { /* the log is a convenience */ }
    }
    slot.onWait?.(holder);
  };
  const held = await acquireSlot(SUITE_SLOT, {
    dir: slot.dir, holder: slot.holder, onWait, pollMs: slot.pollMs, signal, waitMs: 2 * SUITE_MAX_HOLD_MS,
  });
  if (held.waitedMs >= 1000 && logFile) fs.appendFileSync(logFile, `# waited ${Math.round(held.waitedMs / 1000)} s for the suite slot\n`);
  if (held.waitedMs >= 1000 && out) out.slot_waited_ms = held.waitedMs;
  return async (opts) => {
    try {
      return await run({ ...opts, env: { ...opts.env, [SUITE_SLOT_ENV]: held.token } });
    } finally {
      held.release();
    }
  };
}

// runSuite's `slot` option for a run's step ({} on a simulated machine): the machine-wide folder,
// the run as holder, and a log event naming whose round it waits for (#455; #495's base suite too).
function suiteSlotOption(run, stepId) {
  if (run.machine?.simulated) return {};
  const onWait = (holder) => run.emitEvent('log', { level: 'info', kind: 'suite_slot', step_id: stepId, message: `${stepId}: waiting for the suite slot (run ${holder?.holder || '?'}, pid ${holder?.pid ?? '?'})` });
  return { slot: { dir: machineSlotDir(), holder: run.runId, onWait } };
}

module.exports = {
  suiteSlotOption,
  suiteSlotRun,
};
