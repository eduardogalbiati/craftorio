// @ts-check
// The Oracle's advice at a decision point (#729): the `oracleAdvice` contract a human gate, the failure
// banner (where to resume) and the PR watcher's waiting states carry. normalizeAdvice turns the model's
// answer into it and enforces the invariants: only one of the point's real options, never landing a red
// suite unless the engine proved the red is on the base, no option with low confidence or at level 5.
// waitAdvice answers a waiting state without a model call. adviceModel picks the model per level
// (settings.oracle.adviceModels, else the cheaper gate model for levels 1-2 and the current one for 3-5).
// The advice only recommends: nothing here answers a gate, resumes a run or writes to a repository.
'use strict';

const STATES = ['thinking', 'ready', 'none', 'failed'];
const CONFIDENCES = ['high', 'medium', 'low'];
const REASON_MAX = 400;
const EVIDENCE_MAX = 8;

/** @param {unknown} value @param {number} max */
function short(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** @param {unknown} list */
function adviceEvidence(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((e) => e && typeof e === 'object' && String(e.label ?? '').trim()).slice(0, EVIDENCE_MAX).map((e) => ({
    kind: short(e.kind || 'fact', 40),
    label: short(e.label, 200),
    ...(typeof e.ref === 'string' && e.ref.trim() ? { ref: e.ref.trim() } : {}),
  }));
}

/** @param {unknown} level */
function adviceLevel(level) {
  const n = Number(level);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

/** @param {any} option */
const optionId = (option) => String(option?.id ?? option?.key ?? option ?? '');

/**
 * The model's (or the engine's) raw advice → the contract. `point`: { options: [{ id, landsRed? }], level,
 * baseProof?: { verdict } , log?: (message) => void }. A dropped option is recorded in `dropped`.
 * @param {any} raw @param {{ options?: any[], level?: unknown, baseProof?: any, log?: (message: string) => void }} [point]
 */
function normalizeAdvice(raw, point = {}) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const level = adviceLevel(point.level ?? input.level);
  const confidence = CONFIDENCES.includes(input.confidence) ? input.confidence : 'medium';
  let state = STATES.includes(input.state) ? input.state : 'none';
  let reason = short(input.reason, REASON_MAX);
  let option = state === 'ready' && input.option != null && input.option !== '' ? String(input.option) : '';
  let dropped = null;
  const drop = (why, next = 'none') => {
    if (option) dropped = { option, why };
    point.log?.(`oracle advice: ${why}${option ? ` (option ${option})` : ''}`);
    option = '';
    state = next;
  };
  if (!STATES.includes(input.state)) {
    drop(`unknown advice state ${JSON.stringify(input.state ?? null)}`);
    reason ||= 'The Oracle gave no usable advice.';
  }
  const options = Array.isArray(point.options) ? point.options : [];
  const chosen = option ? options.find((o) => optionId(o) === option) : null;
  if (option && !chosen) {
    const offered = options.map(optionId).filter(Boolean).join(', ') || 'none';
    drop(`"${option}" is not one of this decision point's options`);
    reason = `The Oracle named an option this decision point does not offer (offered: ${offered}).${reason ? ` ${reason}` : ''}`;
  } else if (chosen?.landsRed && point.baseProof?.verdict !== 'red on base') {
    drop('landing with a red suite needs the engine\'s proof that the red is on the base');
    reason = `Landing with a red suite is never recommended without proof that the same tests fail on the base (${point.baseProof?.verdict || 'no base check'}).${reason ? ` ${reason}` : ''}`;
  } else if (option && confidence === 'low') {
    drop('low confidence: the Oracle asks instead of recommending', 'ready');
    reason ||= 'The Oracle is not sure: it needs more facts before it recommends an option.';
  } else if (option && level === 5) {
    drop('a level 5 decision point never gets an option to act on', 'ready');
  }
  if (state === 'ready' && !option && !reason) state = 'none';
  if ((state === 'none' || state === 'failed') && !reason) reason = state === 'failed' ? 'The Oracle could not analyse this decision point.' : 'The Oracle does not recommend an option here.';
  return {
    state,
    ...(option ? { option } : {}),
    reason,
    evidence: adviceEvidence(input.evidence),
    level,
    confidence,
    at: typeof input.at === 'string' && !Number.isNaN(Date.parse(input.at)) ? input.at : new Date().toISOString(),
    ...(dropped ? { dropped } : {}),
  };
}

/**
 * The advice of a waiting state (run.watcher_failed_log, run.watcher_checks_running): nothing to decide while
 * the wait is within its limit; past it, one of the real options (stop when offered). No model call.
 * @param {{ reason_key?: string, reason?: string, waitedMs?: number, limitMs?: number, options?: any[], level?: number }} input
 */
function waitAdvice({ reason_key, reason, waitedMs, limitMs, options = [], level = 1 }) {
  const what = short(reason || reason_key || 'the run is waiting', 200);
  const ids = (Array.isArray(options) ? options : []).map(optionId).filter(Boolean);
  const over = Number.isFinite(limitMs) && Number(limitMs) > 0 && Number(waitedMs) >= Number(limitMs);
  if (!over || !ids.length) {
    return normalizeAdvice({ state: 'none', confidence: 'high', reason: `nothing to decide yet: ${what}` }, { options, level });
  }
  const minutes = Math.round(Number(waitedMs) / 60000);
  const option = ids.includes('stop') ? 'stop' : ids[0];
  return normalizeAdvice({
    state: 'ready', option, confidence: 'medium',
    reason: `The wait passed its limit (${minutes} min, ${what}): decide whether to keep waiting.`,
    evidence: [{ kind: 'wait', label: `${reason_key || 'wait'} for ${minutes} min` }],
  }, { options, level });
}

/**
 * The model of one advice: settings.oracle.adviceModels[level], else the cheaper gate model for levels 1-2
 * (and a gate with no level) and the Oracle's current model for 3-5.
 * @param {any} settings @param {unknown} level @param {string | undefined} currentModel @param {{ gateModel: string }} defaults
 */
function adviceModel(settings, level, currentModel, defaults) {
  const oracle = settings?.oracle || {};
  const n = adviceLevel(level);
  const own = n && oracle.adviceModels && typeof oracle.adviceModels === 'object' ? oracle.adviceModels[n] ?? oracle.adviceModels[String(n)] : null;
  if (typeof own === 'string' && own.trim()) return own.trim();
  const cheap = String(oracle.gateModel || defaults.gateModel);
  return n && n >= 3 && currentModel ? currentModel : cheap;
}

/**
 * The simulated Oracle's advice on a failure banner (no model call): resume from the step that failed (else the
 * one the run stopped at, else the selector's suggestion) when the selector offers it.
 * @param {{ failedStep?: string | null, stoppedAt?: string | null, suggested?: string | null, error?: string, options?: any[], level?: number }} input
 */
function simulatedBannerAdvice({ failedStep, stoppedAt, suggested, error, options = [], level = 2 }) {
  const ids = (Array.isArray(options) ? options : []).map(optionId);
  const step = [failedStep, stoppedAt, suggested].find((s) => s && ids.includes(s));
  if (!step) return normalizeAdvice({ state: 'none', confidence: 'medium', reason: 'Simulated Oracle: no step of the resume selector can be resumed.' }, { options, level });
  const why = error ? short(error, 160) : 'it stopped there';
  return normalizeAdvice({
    state: 'ready', option: step, confidence: 'medium',
    reason: `Simulated Oracle: ${step} stopped (${why}) and nothing after it ran, so resume from it.`,
    evidence: [{ kind: 'log', label: `${step} is the last step that ran: ${why}` }],
  }, { options, level });
}

/** The advice block of the model's text (a ```json block), or null. @param {unknown} text */
function parseAdvice(text) {
  const { extractJson } = require('../../engine/run/outputs');
  try {
    const out = extractJson(text);
    return out && typeof out === 'object' && !Array.isArray(out) ? (out.oracleAdvice && typeof out.oracleAdvice === 'object' ? out.oracleAdvice : out) : null;
  } catch {
    return null;
  }
}

module.exports = {
  CONFIDENCES,
  STATES,
  adviceModel,
  normalizeAdvice,
  parseAdvice,
  simulatedBannerAdvice,
  waitAdvice,
};
