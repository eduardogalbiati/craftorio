// @ts-check
// #598 The probe's report as data (pure): what each step did (worked, time, what to do), what was broken
// before the probe, what was broken on purpose and no test noticed, the commands that work, and the
// comparison with the project's last probe. The probe_report step (probe-steps.js) builds it from the run's
// steps; report-store.js keeps it for the project.
// - buildReport({ steps, broken_before, break, stopped }): a step is { id, status: pass | fail | none |
//   skipped | not_asked, duration_ms, tries: [{ command, status }], message? }; a not_asked row has
//   `asked: false` and nothing to do;
// - breakNoticed(before, after): two suite results { status, failed }; noticed only with a new failure;
// - canTryAgain(tries): another command is proposed only while no try passed and fewer than MAX_TRIES were made
//   (workflows/probe.yaml's transitions repeat its limit: at most MAX_TRIES visits of a step);
// - compareReports(previous, current) → { first, newly_failing, fixed } (step ids, sorted; not_asked rows ignored);
// - estimateLimits(previous) → the time and cost said before a probe starts (the last probe's), or unknown.

'use strict';

const MAX_TRIES = 3;

// what to do about a step that did not work, by its status
const WHAT_TO_DO = {
  fail: (id, tries, message) => `${id} failed${tries.length ? ` after ${tries.length} tr${tries.length > 1 ? 'ies' : 'y'} (last: ${tries.at(-1).command || 'the default command'})` : ''}${message ? ` (${message})` : ''}: read its log, fix the project or set the command that works in the project's settings.`,
  none: (id) => `${id} found nothing to run: add it to the project (e.g. a test command and some tests) so changes are checked.`,
  skipped: (id) => `${id} did not run: an earlier step did not work; fix that one first.`,
  // not asked for (no command given, a pull request not allowed): nothing to do
  not_asked: () => '',
};

/** @param {{ command?: string, status?: string }[]} tries */
const canTryAgain = (tries = []) => !tries.some((t) => t.status === 'pass') && tries.length < MAX_TRIES;

/**
 * Did a test notice the break? Only a failure after it that was not there before counts (a red suite from the
 * start stays red with the same failures: nobody noticed).
 * @param {{ status?: string, failed?: string[] } | null | undefined} before
 * @param {{ status?: string, failed?: string[] } | null | undefined} after
 */
function breakNoticed(before, after) {
  if (!after || after.status !== 'fail') return false;
  if (!before || before.status === 'pass') return true;
  const was = new Set(before.failed || []);
  return (after.failed || []).some((t) => !was.has(t));
}

/**
 * @param {{ steps?: any[], broken_before?: string[], break?: { file?: string, description?: string, noticed?: boolean } | null, stopped?: boolean }} input
 */
function buildReport({ steps = [], broken_before = [], break: broken = null, stopped = false } = {}) {
  const commands = {};
  const rows = steps.map((s) => {
    const tries = Array.isArray(s.tries) ? s.tries : [];
    const worked = s.status === 'pass';
    const good = tries.find((t) => t.status === 'pass');
    if (good?.command) commands[s.id] = good.command;
    const what = worked ? '' : (WHAT_TO_DO[s.status] || WHAT_TO_DO.fail)(s.id, tries, s.message || '');
    return { id: s.id, worked, ...(s.status === 'not_asked' ? { asked: false } : {}), duration_ms: Number(s.duration_ms) || 0, what_to_do: what };
  });
  const unnoticed = broken?.file && broken.noticed === false ? [{ file: broken.file, description: broken.description || '' }] : [];
  return {
    steps: rows,
    broken_before: [...broken_before],
    ...(broken?.file ? { break: { file: broken.file, description: broken.description || '', noticed: broken.noticed !== false } } : {}),
    unnoticed,
    commands,
    complete: !stopped,
  };
}

/** @param {any} previous @param {any} current */
function compareReports(previous, current) {
  if (!previous || !Array.isArray(previous.steps)) return { first: true, newly_failing: [], fixed: [] };
  // a step not asked for (on either side) is neither broken nor fixed
  const worked = (r) => new Map((r?.steps || []).filter((s) => s.asked !== false).map((s) => [s.id, !!s.worked]));
  const before = worked(previous);
  const now = worked(current);
  const newly_failing = [...now].filter(([id, ok]) => !ok && before.get(id) === true).map(([id]) => id).sort();
  const fixed = [...now].filter(([id, ok]) => ok && before.get(id) === false).map(([id]) => id).sort();
  return { first: false, newly_failing, fixed };
}

/** @param {any} previous */
function estimateLimits(previous) {
  if (!previous || previous.duration_ms == null) return { known: false };
  return { known: true, duration_ms: Number(previous.duration_ms) || 0, cost_usd: Number(previous.cost_usd) || 0 };
}

module.exports = {
  breakNoticed,
  buildReport,
  canTryAgain,
  compareReports,
  estimateLimits,
  MAX_TRIES,
};
