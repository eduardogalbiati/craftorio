// @ts-check
// #599 (craftorio-docs intents/2026-12-10-project-import/): the import's readings of an onboarding
// (areas/project-onboarding.js). From the clone on, the readings by code (domains/project/import-readings.js READINGS,
// or the onboarding's given `readings`) run in the background, each on its own, before the free and the paid jobs and
// without waiting for a wizard step: the state's `readings: { <id>: { status: waiting | running | done | failed |
// skipped, facts? (done: [{ key, value, where }]), error? } }`, each change pushed; `questions: { <import-rules-data.js
// QUESTIONS id>: { ready, readings } }` (questionsOf, import-readings.js waitsFor) says what each question still waits
// for. A reading done is saved on the project's record (`importReadings`, projects.js): a restart answers it done and
// reads again, by itself, the readings that were not (cut by the restart). A new project (create) has nothing to read:
// its readings are skipped. The AI failing changes nothing of them.
// The readings start with the free jobs (project-onboarding.js startFree: after the clone, on a restart, on a retry),
// only those not done nor running. createReadings({ projectsDir, projects, readings, states, change, projectOf }) → { readingsOf, startReadings }:
// `projects` the projects.js record functions (readProject, updateProject), `change(id, patch)` the onboarding's own
// state change (pushed), `projectOf(id)` the project or null.

const { QUESTIONS } = require('@craftorio/shared/import-rules-data');
const { importReadings } = require('../domains/project');

const { READINGS } = importReadings;

/** The default readings: each read by code from the clone. */
const codeReadings = () => Object.fromEntries(READINGS.map((r) => [r, (/** @type {{ folder: string }} */ { folder }) => importReadings.read(r, { folder })]));

/** What each import question still waits for → { <question id>: { ready, readings } }. */
const questionsOf = (/** @type {any} */ readings) => Object.fromEntries(QUESTIONS.map((/** @type {any} */ q) => [q.id, importReadings.waitsFor(q.id, readings)]));

/** An onboarding's state with its `questions`, when it has readings. */
const withQuestions = (/** @type {any} */ snap) => (snap.readings ? { ...snap, questions: questionsOf(snap.readings) } : snap);

/** A new project's readings: nothing to read, no question waits. */
const skippedReadings = () => Object.fromEntries(READINGS.map((r) => [r, { status: 'skipped' }]));

/**
 * @param {{ projectsDir: string, projects: { readProject: Function, updateProject: Function }, readings: Record<string, Function>,
 *   states: Map<string, any>, change: (id: string, patch: any, jobPatch?: any, options?: { quiet?: boolean }) => void, projectOf: (id: string) => any }} options
 */
function createReadings({ projectsDir, projects, readings, states, change, projectOf }) {
  // the readings of an onboarding that starts (all waiting), with the ones the record already saved done
  function readingsOf(/** @type {any} */ p) {
    const saved = p?.importReadings || {};
    return Object.fromEntries(READINGS.map((r) => [r, saved[r]?.status === 'done' ? { status: 'done', facts: saved[r].facts || [] } : { status: 'waiting' }]));
  }

  // one reading's state, pushed (quiet: kept in the state, not broadcast; a finished project's readings)
  function setReading(/** @type {string} */ id, /** @type {string} */ reading, /** @type {any} */ value, quiet = false) {
    const s = states.get(id);
    if (s) change(id, { readings: { ...s.readings, [reading]: value } }, {}, { quiet });
  }

  // a reading done is saved on the project's record (a restart does not read it again)
  function saveReading(/** @type {string} */ id, /** @type {string} */ reading, /** @type {any[]} */ facts) {
    try {
      const p = projects.readProject(projectsDir, id);
      projects.updateProject(projectsDir, id, { importReadings: { ...(p.importReadings || {}), [reading]: { status: 'done', facts } } });
    } catch { /* the project was removed */ }
  }

  // one reading in the background: running, then done with its facts (saved) or failed; never rejects
  async function runReading(/** @type {string} */ id, /** @type {string} */ reading, /** @type {string} */ folder, quiet = false) {
    setReading(id, reading, { status: 'running' }, quiet);
    try {
      const out = await readings[reading]({ projectId: id, folder });
      const facts = Array.isArray(out?.facts) ? out.facts : [];
      if (!states.get(id)) return;
      saveReading(id, reading, facts);
      setReading(id, reading, { status: 'done', facts }, quiet);
    } catch (e) {
      setReading(id, reading, { status: 'failed', error: e instanceof Error ? e.message : String(e) }, quiet);
    }
  }

  // every reading not done yet starts, each on its own (none waits for another, a wizard step or analyze());
  // quiet: a finished project restored at startup reads without telling an onboarding screen nobody has open (#198)
  function startReadings(/** @type {string} */ id, /** @type {{ quiet?: boolean }} */ { quiet = false } = {}) {
    const s = states.get(id);
    const p = projectOf(id);
    if (!s || !p) return;
    for (const r of READINGS) {
      if (!['done', 'running'].includes(s.readings?.[r]?.status)) runReading(id, r, p.folder, quiet);
    }
  }

  return { readingsOf, startReadings };
}

module.exports = {
  codeReadings,
  createReadings,
  questionsOf,
  skippedReadings,
  withQuestions,
};
