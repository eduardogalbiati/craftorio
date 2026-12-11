// @ts-check
// #602: the Oracle's ready questions beside a question of the project import (part of #594), answered by written
// text, at once, with no model, as the approved oraculo.json (`perguntas`) says them. Pure: no network, no model, no
// clock; the texts are the interface catalogs' (project_import.ready_<screen>_<id>_question / _answer, pt-BR in
// oraculo.json's words), the conditions read the facts as import-rules.js does.
// - SCREENS: the import screens that have ready questions (a screen that is a question of import-rules-data.js keeps
//   its id);
// - readyQuestions(screen, facts?, answers?, lang?) → [{ id, question, answer, offer? }] (ui-kit question.js's
//   `ready`): only the ones whose `when` the facts meet; the names filled from the facts (platform, n, next, ciName,
//   main, test; the branches as import-rules.js namesOf reads them, else DATA), in one pass, so a value is put in as
//   data and never read as a template; the facts normalized as import-rules.js reads them; the plural form for one
//   person or a team (facts.people, import-rules.js say); {lands} the branch a ready change lands on (the
//   `work_branch` recommendation of import-rules-data.js). A question whose answer needs a name the facts lack is
//   left out.
//   `offer`: the option of the screen's question it offers to mark (oraculo.json `marca`); the person clicks;
// - plainAnswer(kind, lang?): the Oracle's plain sentences beside a question: no_ai (no AI connected), failed (the
//   turn failed), dont_know (beyond this choice), limit (no more typed questions here).
// Browser: window.OracleReadyAnswers; Node: module.exports.
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  /** @returns {any} */
  const rules = () => (node ? require('./import-rules') : root.ImportRules);
  /** @returns {any} */
  const i18n = () => (node ? require('./i18n') : root.I18n);

  const K = 'project_import.ready_';
  const TEAM = { people: ['many'] };
  const ALONE = { people: ['one'] };
  const WITH_TEST_BRANCH = { testBranch: ['yes'] };

  /** @typedef {{ id: string, when?: Record<string, string[]>, offer?: string }} Ready */
  /** @type {Record<string, Ready[]>} the ready questions of each screen, in the order shown */
  const READY = {
    ai_merge: [{ id: 'merge' }, { id: 'doubt' }, { id: 'loosen' }],
    ask_first: [{ id: 'marked' }, { id: 'found' }],
    changes: [
      { id: 'pull_request' },
      { id: 'change_mind' },
      { id: 'without_pr', when: { ...TEAM, canPush: ['yes'] }, offer: 'local' },
      { id: 'someone_joins', when: ALONE },
    ],
    how_it_works: [{ id: 'when_applies' }],
    open_question: [{ id: 'dont_know' }],
    publisher: [{ id: 'how_know' }],
    push: [{ id: 'publishes' }, { id: 'difference' }],
    release_candidate: [{ id: 'what_is' }],
    source: [{ id: 'difference' }, { id: 'your_folder' }],
    summary: [{ id: 'why_filled' }, { id: 'after' }, { id: 'change_later' }],
    test_environment: [{ id: 'what_is' }, { id: 'why_matters' }, { id: 'other_branch', when: WITH_TEST_BRANCH }],
    test_order: [{ id: 'difference' }, { id: 'write_tests' }],
    understood: [{ id: 'where_from' }, { id: 'if_wrong' }],
    when_release: [{ id: 'promote', when: WITH_TEST_BRANCH }, { id: 'version' }, { id: 'change_mind' }],
  };

  const PLAIN = {
    dont_know: 'question.cannot_tell',
    failed: 'question.cannot_answer',
    limit: 'question.limit_reached',
    no_ai: 'question.no_ai',
  };

  /**
   * The branch a ready change lands on: import-rules-data.js's `work_branch` rule (regras.json {cai}), its rules'
   * default branch names read as the names this text shows (facts.main / facts.test).
   */
  function landsOf(/** @type {Record<string, any>} */ f, /** @type {Record<string, any>} */ a, /** @type {Record<string, any>} */ names) {
    const ruleNames = rules().namesOf(f);
    const branch = rules().recommend(f, a).work_branch.option;
    if (branch === ruleNames.test) return names.test;
    if (branch === ruleNames.main) return names.main;
    return branch;
  }

  /** The names a ready text shows: import-rules.js's, the branches the facts name, and {lands}. */
  function namesFor(/** @type {Record<string, any>} */ f, /** @type {Record<string, any>} */ a) {
    const { known, namesOf } = rules();
    /** @type {Record<string, any>} */
    const names = namesOf(f);
    if (known(f.main)) names.main = f.main;
    if (known(f.test)) names.test = f.test;
    names.lands = landsOf(f, a, names);
    return names;
  }

  /**
   * @param {string} screen
   * @param {Record<string, any>} [facts]
   * @param {Record<string, any>} [answers]
   * @param {string} [lang]
   * @returns {Array<{ id: string, question: string, answer: string, offer?: string }>}
   */
  function readyQuestions(screen, facts, answers, lang) {
    const list = Object.prototype.hasOwnProperty.call(READY, screen) ? READY[screen] : [];
    if (!list.length) return [];
    const { known, matches, normalize, say } = rules();
    const f = normalize(facts || {});
    const a = answers || {};
    const names = namesFor(f, a);
    const team = f.people === 'many';
    const out = [];
    for (const r of list) {
      if (!matches(r.when, f, a)) continue;
      const key = `${K}${screen}_${r.id}`;
      // the template's own names (read before filling): one the facts lack leaves the question out
      const needs = [...i18n().t(`${key}_answer`, undefined, lang).matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      if (needs.some((n) => !known(names[n]))) continue;
      /** @type {{ id: string, question: string, answer: string, offer?: string }} */
      const item = { id: r.id, question: say(`${key}_question`, names, team, lang), answer: say(`${key}_answer`, names, team, lang) };
      if (r.offer) item.offer = r.offer;
      out.push(item);
    }
    return out;
  }

  /** @param {'dont_know' | 'failed' | 'limit' | 'no_ai'} kind @param {string} [lang] */
  const plainAnswer = (kind, lang) => i18n().t(PLAIN[kind] || PLAIN.failed, undefined, lang);

  const api = {
    SCREENS: Object.keys(READY),
    plainAnswer,
    readyQuestions,
  };
  if (node) module.exports = api;
  else root.OracleReadyAnswers = api;
})(typeof window !== 'undefined' ? window : globalThis);
