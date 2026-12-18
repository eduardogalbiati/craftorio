// @ts-check
// The Oracle's advice at a decision point (#729): the `oracleAdvice` contract a human gate, the failure
// banner (where to resume) and the PR watcher's waiting states carry. The contract and its invariants
// (normalizeAdvice, waitAdvice) live in packages/shared/oracle-advice-contract.js, so the engine's wait probe uses
// them without requiring the Oracle; this module adds the Oracle's parts. adviceModel picks the model
// per level (settings.oracle.adviceModels, else the cheaper gate model for levels 1-2 and the current one
// for 3-5). #1103: citedAdvice keeps a gate advice to the facts of its evidence pack (ids E1..En), abstainAdvice
// says no recommendation with the facts that stayed unknown. The advice only recommends: nothing here answers a gate, resumes a run or writes to a repository.
'use strict';

const { extractJson } = require('../../engine/run/outputs');
const {
  adviceLevel,
  CONFIDENCES,
  normalizeAdvice,
  optionId,
  short,
  STATES,
  waitAdvice,
} = require('@craftorio/shared/oracle-advice-contract');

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

/**
 * The advice block of the model's text (a ```json block), or null. A model answers ready or none: its "thinking" or
 * "failed" (the engine's own states) reads as none, so a card never stays on "analysing".
 * @param {unknown} text
 */
function parseAdvice(text) {
  let out;
  try {
    out = extractJson(text);
  } catch {
    return null;
  }
  if (!out || typeof out !== 'object' || Array.isArray(out)) return null;
  const advice = out.oracleAdvice && typeof out.oracleAdvice === 'object' ? out.oracleAdvice : out;
  return advice.state === 'thinking' || advice.state === 'failed' ? { ...advice, state: 'none' } : advice;
}

// #1103: the pack items an abstention names (missing or contradictory), as "[E4] CI: missing (...)"
/** @param {any} pack */
const unsureFacts = (pack) => (Array.isArray(pack?.items) ? pack.items : [])
  .filter((i) => i?.state === 'missing' || i?.state === 'contradictory').map((i) => `[${i.id}] ${i.text}`.split('\n')[0]);

/**
 * #1103: an advice against the gate's evidence pack keeps only the evidence that cites one of the pack's ids;
 * a recommendation left with no cited fact is not emitted (none, no option, with what it lacked).
 * @param {any} raw the parsed advice, or null @param {any} pack the evidence pack ({ items: [{ id }] })
 */
function citedAdvice(raw, pack) {
  if (!raw || typeof raw !== 'object') return raw;
  const ids = new Set((Array.isArray(pack?.items) ? pack.items : []).map((i) => i?.id).filter(Boolean));
  const evidence = (Array.isArray(raw.evidence) ? raw.evidence : []).filter((e) => ids.has(String(e?.ref || '')));
  if (evidence.length || raw.state !== 'ready') return { ...raw, evidence };
  const rest = { ...raw };
  delete rest.option;
  return { ...rest, state: 'none', evidence: [], reason: `No recommendation: the advice cited no fact of the evidence pack.${raw.reason ? ` ${raw.reason}` : ''}` };
}

/**
 * #1103: no recommendation, with the facts that stayed unknown (the pack's missing or contradictory items).
 * @param {any} pack @param {string} why
 */
function abstainAdvice(pack, why) {
  const unknown = unsureFacts(pack);
  return { state: 'none', confidence: 'low', evidence: [],
    reason: `No recommendation: ${why}. Unknown: ${unknown.length ? unknown.join('; ') : 'the facts that decide the gate'}.` };
}

module.exports = {
  abstainAdvice,
  adviceModel,
  citedAdvice,
  CONFIDENCES,
  normalizeAdvice,
  parseAdvice,
  simulatedBannerAdvice,
  STATES,
  waitAdvice,
};
