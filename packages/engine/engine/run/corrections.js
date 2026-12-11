// @ts-check
// #646 the corrections a `wait:` step (the pr-pipeline's `ci`) sent to the developer, for the gate it stops at
// (fragments/pr-pipeline.yaml ci_failed, which reads them on the step's state): `corrections`, one line per report of
// the developer ("what was tried"), and `limitReached`, the max_visits they ran into (transitions.js applyCounters).
// - noteCorrection: after a delegation of a step; a `wait:` step's clocks start at that push (wait-probe.js waitFromNow).
// - correctionPushed: runStep's entry into a wait whose gate sent a correction: the checks first, no agent turn.
// - resetVisits: a transition's `reset_visits: <step>` (the person's "Correct it like this"): that step's counted visits
//   start over, and so does what its gate says was tried.
// - answerImages: the images attached to a gate's answer go to the agent its transition delegates to.
// transitions.js spreads `correctionMethods` into its methods.

'use strict';

const { oneLine } = require('../gate-summary');
const { GATE } = require('./field-rules');
const { render } = require('./templates');
const { waitFromNow } = require('./wait-probe');

const REPORT_MAX = 200;
/** @param {any} text @returns {string} the report's first line with text, cut to REPORT_MAX */
const reportLine = (text) => oneLine(String(text || '').split(/\r?\n/).find((l) => l.trim()) || '', REPORT_MAX);

// whether the step is entered with a correction pushed for it (the gate's "Correct it like this"): a `pr_checks` wait
// with a pull request then starts by waiting for the new commit's checks, its clocks from now, not by an agent turn
/** @param {{ ctx: any }} run @param {any} step @param {any} st @returns {boolean} */
function correctionPushed(run, step, st) {
  if (step.wait?.probe !== 'pr_checks' || !st.delegate_result || !st.output || !render(step.wait.target, run.ctx).trim()) return false;
  Object.assign(st, waitFromNow());
  return true;
}

const correctionMethods = {
  /** @this {any} @param {any} step @param {any} st @param {{ text?: string }} delegated */
  noteCorrection(step, st, delegated) {
    st.blocked = null;
    if (step.wait) Object.assign(st, waitFromNow(), { corrections: [...(st.corrections || []), reportLine(delegated.text)] });
  },

  // the images the person attached to a gate's answer, for the agent that answer is sent to (once)
  /** @this {any} @param {any} step @returns {any[]} */
  answerImages(step) {
    const images = GATE.includes(step.type) ? this.gateImages || [] : [];
    if (images.length) this.gateImages = [];
    return images;
  },

  /** @this {any} @param {string} id */
  resetVisits(id) {
    for (const key of Object.keys(this.counters)) if (key.startsWith(`${id}->`)) delete this.counters[key];
    if (this.ctx.steps[id]) Object.assign(this.ctx.steps[id], { corrections: [], limitReached: null });
  },
};

module.exports = {
  correctionMethods,
  correctionPushed,
  reportLine,
};
