// @ts-check
// #595: the project import's recommendations (part of #594): for each question the recommended option, its reason
// and whether it is shown, from the facts the analysis found and the answers given so far. Pure: no disk, no
// network, no model, no clock; the rules are data (import-rules-data.js, from the approved regras.json), the option
// lists come from onboarding-model.js (PROFILE.mode, PROFILE.tests, PROFILE.ci, the release styles), and so does
// noTests (a `tests: null` with no test command reads as no tests).
// - questions: [{ id, text, options?, asked }] in the order they are asked; FACTS: { <fact>: [values] };
// - recommend(facts, answers) → { <id>: { option, reason, hidden, asked, options?, discouraged?, unavailable? } }:
//   always one option per question, with no facts too; options are all the question's options (recommend, never
//   forbid), discouraged { <option>: one sentence } the ones advised against, unavailable { <option>: reason } the
//   ones that do not exist for this project (regras.json's option `aparece` and rule `esconde`); a hidden question
//   (`aparece`) carries why in its reason and keeps its recommended option, which later rules read (the person's
//   answer to a hidden question is ignored); facts may carry the names a reason shows (repo, platform, n, file, …);
// - whatChanged(facts, before, after) → [{ question, before, after, hidden: { before, after }, reason }]: the later
//   questions whose recommendation (option or shown/hidden) changed, after the first answer that differs;
// - checkAll({ sample }?) → { checked, problems: [{ facts, answers, question, problem }] }: each combination of the
//   facts that can happen (regras.json's `impossivel` skipped), with the recommended answers and with each option of
//   each answer a rule reads, gives one valid recommendation per question and none that SAFE forbids; `sample`
//   checks that many, spread evenly (the tests), none checks them all (CRAFTORIO_IMPORT_RULES_ALL=1);
// - toSettings(answers, facts?) → { mode, baseBranch, releaseBranch, push_after_merge, release, auto_merge:
//   { enabled }, ask_first } (the answered ones; with the facts, not the hidden questions nor the unavailable
//   options), fromSettings(settings) the answers back, with the answers a setting implies (`answersOf`);
// - a reason never states example data (EXAMPLE_NAMES) the facts did not give: the rule's `general` text instead.
// Browser: window.ImportRules; Node: module.exports.
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  /** @returns {any} */
  const data = () => (node ? require('./import-rules-data') : root.ImportRulesData);
  /** @returns {any} */
  const onboarding = () => (node ? require('./onboarding-model') : root.OnboardingModel);

  /** @param {string} name @returns {any[]} a named list of onboarding-model.js */
  function listOf(name) {
    const m = onboarding();
    if (name === 'PROFILE.mode') return m.PROFILE.mode.slice();
    if (name === 'PROFILE.tests') return m.PROFILE.tests.slice();
    if (name === 'PROFILE.ci') return m.PROFILE.ci.slice();
    if (name === 'release_styles') return Object.keys(m.CHOICES.release);
    throw new Error(`import-rules: unknown list ${name}`);
  }

  /** @type {any[]} */
  const cachedQuestions = [];
  /** @returns {any[]} the data's questions with their options resolved */
  function rulesOf() {
    if (!cachedQuestions.length) {
      for (const q of data().QUESTIONS) cachedQuestions.push({ ...q, options: q.optionsFrom ? listOf(q.optionsFrom) : q.options });
    }
    return cachedQuestions;
  }

  /** @type {Record<string, any[]>} */
  const cachedFacts = {};
  function factsOf() {
    if (!Object.keys(cachedFacts).length) {
      /** @type {Record<string, any>} */
      const specs = data().FACT_VALUES;
      for (const [name, s] of Object.entries(specs)) {
        cachedFacts[name] = [...(s.from ? listOf(s.from) : []), ...(s.values || []), ...(s.extra || [])];
      }
    }
    return cachedFacts;
  }

  const known = (/** @type {any} */ v) => v !== undefined && v !== null && v !== '';

  /** A value fits a question: one of its options, or any non-empty text when it has none. */
  function fits(/** @type {any} */ q, /** @type {any} */ value) {
    if (q.options) return q.options.includes(value);
    return typeof value === 'string' && value.trim() !== '';
  }

  /**
   * A `when` holds: every fact and '@' answer is one of its values (null for an unknown fact).
   * @param {any} when @param {Record<string, any>} facts @param {Record<string, any>} effective
   */
  function matches(when, facts, effective) {
    if (!when) return true;
    for (const [key, expected] of Object.entries(when)) {
      const actual = key.startsWith('@') ? effective[key.slice(1)] : facts[key];
      const value = known(actual) ? actual : null;
      if (!(Array.isArray(expected) ? expected : [expected]).includes(value)) return false;
    }
    return true;
  }

  /** The facts as the rules read them: no tests (onboarding-model noTests), a test branch from two branch names. */
  function normalize(/** @type {Record<string, any>} */ facts) {
    const f = { ...facts };
    if (onboarding().noTests({ tests: f.tests, testCommand: f.testCommand })) f.tests = 'none';
    if (!known(f.testBranch) && known(f.baseBranch) && known(f.releaseBranch) && f.baseBranch !== f.releaseBranch) f.testBranch = 'yes';
    return f;
  }

  /** The names a reason shows: the facts' own, else regras.json's defaults ({main} the production branch). */
  function namesOf(/** @type {Record<string, any>} */ f) {
    /** @type {Record<string, any>} */
    const names = { ...data().DATA };
    for (const key of Object.keys(names)) if (known(f[key])) names[key] = f[key];
    if (known(f.releaseBranch)) names.main = f.releaseBranch;
    if (known(f.baseBranch) && f.baseBranch !== names.main) names.test = f.baseBranch;
    return names;
  }

  /** {name} from the names (a function replacement: `$&` in a value stays as it is), [one|team] by `changes`. */
  function fill(/** @type {string} */ text, /** @type {Record<string, any>} */ names, /** @type {boolean} */ team) {
    return text
      .replace(/\[([^|\]]*)\|([^\]]*)\]/g, (_m, one, many) => (team ? many : one))
      .replace(/\{(\w+)\}/g, (m, name) => (known(names[name]) ? String(names[name]) : m));
  }

  /** The value a recommend rule gives, or undefined when it gives none. */
  function valueOf(/** @type {any} */ rule, /** @type {any} */ q, /** @type {Record<string, any>} */ f, /** @type {Record<string, any>} */ effective, /** @type {Record<string, any>} */ names) {
    let value;
    if ('option' in rule) value = rule.option;
    else if (rule.fromFact) value = f[rule.fromFact];
    else if (rule.fromAnswer) value = effective[rule.fromAnswer];
    else if (rule.fromData) value = names[rule.fromData];
    return known(value) && fits(q, value) ? value : undefined;
  }

  /** A rule's reason, or its `general` text when it names example data (EXAMPLE_NAMES) the facts did not give. */
  function reasonOf(/** @type {any} */ entry, /** @type {Record<string, any>} */ f) {
    const examples = data().EXAMPLE_NAMES;
    const names = [...String(entry.reason).matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const guessed = names.some((name) => examples.includes(name) && !known(f[name]));
    return guessed && entry.general ? entry.general : entry.reason;
  }

  /** The reason of the first entry of a list whose `when` holds. */
  function firstReason(/** @type {any[]} */ list, /** @type {Record<string, any>} */ f, /** @type {Record<string, any>} */ effective) {
    const hit = (list || []).find((r) => matches(r.when, f, effective));
    return hit ? reasonOf(hit, f) : 'It does not apply to this project.';
  }

  /** @param {Record<string, any>} f normalized facts @param {Record<string, any>} a answers */
  function evaluate(f, a) {
    const names = namesOf(f);
    /** @type {Record<string, any>} */
    const effective = {};
    /** @type {Record<string, any>} */
    const out = {};
    for (const q of rulesOf()) {
      const team = effective.changes === 'remote';
      /** @type {any} */
      let option;
      /** @type {any} */
      let chosen = null;
      for (const rule of q.recommend) {
        if (!matches(rule.when, f, effective)) continue;
        const value = valueOf(rule, q, f, effective, names);
        if (value === undefined) continue;
        option = value;
        chosen = rule;
        break;
      }
      const ctx = names;
      ctx.value = option;
      const hidden = q.appear ? !matches(q.appear, f, effective) : false;
      const chosenReason = reasonOf(chosen, f);
      const reason = fill(hidden ? firstReason(q.hiddenReason, f, effective) : chosenReason, ctx, team);
      const asked = !!q.asked && !hidden && !(q.notAskedWhen || []).some((/** @type {any} */ w) => matches(w, f, effective));
      /** @type {any} */
      const rec = { option, reason, hidden, asked };
      if (q.options) rec.options = q.options.slice();
      for (const d of q.discouraged || []) {
        if (matches(d.when, f, effective)) rec.discouraged = { ...rec.discouraged, [d.option]: fill(d.reason, ctx, team) };
      }
      /** @type {Record<string, string>} */
      const unavailable = {};
      for (const [opt, spec] of Object.entries(q.optionAppear || {})) {
        if (!matches(spec.when, f, effective)) unavailable[opt] = fill(spec.reason, ctx, team);
      }
      for (const opt of chosen.unavailable || []) unavailable[opt] = fill(chosenReason, ctx, team);
      if (Object.keys(unavailable).length) rec.unavailable = unavailable;
      out[q.id] = rec;
      // the person's answer counts when the question is shown and the option exists for the project
      effective[q.id] = !hidden && fits(q, a[q.id]) && !(a[q.id] in unavailable) ? a[q.id] : option;
    }
    return { recs: out, effective };
  }

  /**
   * @param {Record<string, any>} [facts]
   * @param {Record<string, any>} [answers]
   * @returns {Record<string, any>}
   */
  function recommend(facts, answers) {
    return evaluate(normalize(facts || {}), answers || {}).recs;
  }

  /**
   * @param {Record<string, any>} [facts]
   * @param {Record<string, any>} [before]
   * @param {Record<string, any>} [after]
   */
  function whatChanged(facts, before, after) {
    const b = before || {};
    const a = after || {};
    const order = rulesOf().map((q) => q.id);
    const first = order.findIndex((id) => b[id] !== a[id]);
    if (first < 0) return [];
    const recBefore = recommend(facts, b);
    const recAfter = recommend(facts, a);
    return order
      .slice(first + 1)
      .filter((id) => recBefore[id].option !== recAfter[id].option || recBefore[id].hidden !== recAfter[id].hidden)
      .map((id) => ({
        question: id,
        before: recBefore[id].option,
        after: recAfter[id].option,
        hidden: { before: recBefore[id].hidden, after: recAfter[id].hidden },
        // a question that became hidden says why it is no longer asked (its reason is the hidden one)
        reason: recAfter[id].reason,
      }));
  }

  /** The problems of one combination: what the tests check, per question, and SAFE. */
  function problemsOf(/** @type {Record<string, any>} */ facts, /** @type {Record<string, any>} */ answers) {
    const f = normalize(facts);
    const { recs, effective } = evaluate(f, answers);
    /** @type {any[]} */
    const problems = [];
    const add = (/** @type {string} */ question, /** @type {string} */ problem) => problems.push({ facts, answers, question, problem });
    const qs = rulesOf();
    for (const q of qs) {
      const rec = recs[q.id];
      if (!rec) { add(q.id, 'no recommendation'); continue; }
      if (typeof rec.option !== 'string' || rec.option === '') add(q.id, 'no option');
      else if (q.options && !q.options.includes(rec.option)) add(q.id, `${rec.option} is not one of its options`);
      if (typeof rec.reason !== 'string' || rec.reason.trim() === '') add(q.id, 'no reason');
      else if (/\{\w+\}/.test(rec.reason)) add(q.id, `a name left unfilled in "${rec.reason}"`);
      if (typeof rec.hidden !== 'boolean') add(q.id, 'neither shown nor hidden');
      if (q.options && (rec.options || []).length !== q.options.length) add(q.id, 'an option was removed');
      for (const [option, why] of Object.entries(rec.discouraged || {})) {
        if (/[.!?]\s+\S/.test(String(why).trim())) add(q.id, `${option} is discouraged in more than one sentence`);
      }
    }
    if (Object.keys(recs).length !== qs.length) add('', 'a recommendation for no question');
    const safe = data().SAFE;
    if (safe.noTests.some((/** @type {any} */ w) => matches(w, f, effective))) {
      for (const [id, options] of Object.entries(safe.forbidden)) {
        if (recs[id] && /** @type {any[]} */ (options).includes(recs[id].option)) add(id, `recommends ${recs[id].option} with no tests`);
      }
    }
    return problems;
  }

  /** The questions a rule reads the answer of: only their answers can change a recommendation. */
  function readAnswers() {
    const read = new Set();
    const scan = (/** @type {any} */ when) => {
      for (const key of Object.keys(when || {})) if (key.startsWith('@')) read.add(key.slice(1));
    };
    for (const q of rulesOf()) {
      scan(q.appear);
      for (const w of q.notAskedWhen || []) scan(w);
      for (const spec of Object.values(q.optionAppear || {})) scan(spec.when);
      for (const r of q.recommend) { scan(r.when); if (r.fromAnswer) read.add(r.fromAnswer); }
      for (const d of q.discouraged || []) scan(d.when);
    }
    return read;
  }

  const impossible = (/** @type {Record<string, any>} */ f) => data().IMPOSSIBLE.some((/** @type {any} */ i) => matches(i.when, f, {}));

  /** A combination that cannot happen made possible: the last fact of each broken rule takes its first other value. */
  function repair(/** @type {Record<string, any>} */ facts) {
    const f = { ...facts };
    const all = factsOf();
    for (let round = 0; round < 10; round++) {
      const broken = data().IMPOSSIBLE.find((/** @type {any} */ i) => matches(i.when, f, {}));
      if (!broken) break;
      const keys = Object.keys(broken.when);
      const last = keys[keys.length - 1];
      f[last] = all[last].find((v) => !broken.when[last].includes(v));
    }
    return f;
  }

  /** @param {{ sample?: number }} [opts] */
  function checkAll({ sample } = {}) {
    const specs = data().FACT_VALUES;
    const facts = factsOf();
    // the facts' kinds (the names stay at their defaults), each combination with these answer variants: the
    // recommended ones, then each option of each answer a rule reads
    const dims = Object.keys(facts).filter((name) => !specs[name].data).map((name) => ({ name, values: facts[name] }));
    /** @type {Array<Record<string, any>>} */
    const variants = [{}];
    const read = readAnswers();
    for (const q of rulesOf()) {
      if (!read.has(q.id)) continue;
      for (const option of q.options || []) variants.push({ [q.id]: option });
    }
    const combos = dims.reduce((n, d) => n * d.values.length, 1);
    const factsAt = (/** @type {number} */ index) => {
      /** @type {Record<string, any>} */
      const f = {};
      for (const d of dims) {
        f[d.name] = d.values[index % d.values.length];
        index = Math.floor(index / d.values.length);
      }
      return f;
    };
    /** @type {any[]} */
    const problems = [];
    let checked = 0;
    if (sample && sample > 0) {
      const total = combos * variants.length;
      const count = Math.min(Math.floor(sample), total);
      for (let i = 0; i < count; i++) {
        // spread evenly over the combinations, the same ones every time; an impossible one is made possible
        const index = Math.floor((i * total) / count);
        const f = repair(factsAt(Math.floor(index / variants.length)));
        problems.push(...problemsOf(f, variants[index % variants.length]));
        checked++;
      }
      return { checked, problems };
    }
    for (let factIndex = 0; factIndex < combos; factIndex++) {
      const f = factsAt(factIndex);
      if (impossible(f)) continue;
      const base = recommend(f, {});
      for (const answers of variants) {
        // an answer that is the recommended one, or to a hidden question, gives the recommended answers again
        const [id, option] = Object.entries(answers)[0] || [];
        if (id && (base[id].hidden || base[id].option === option)) continue;
        problems.push(...problemsOf(f, answers));
        checked++;
      }
    }
    return { checked, problems };
  }

  const AUTO_MERGE = 'auto_merge.enabled';

  /**
   * @param {Record<string, any>} [answers]
   * @param {Record<string, any>} [facts] with them, a hidden question's answer is not a setting
   * @returns {Record<string, any>}
   */
  function toSettings(answers, facts) {
    const a = answers || {};
    const recs = facts ? recommend(facts, a) : null;
    /** @type {Record<string, any>} */
    const settings = {};
    for (const q of rulesOf()) {
      if (!q.setting || !known(a[q.id])) continue;
      // with the facts: not a hidden question's answer, nor an option that does not exist for the project
      if (recs && (recs[q.id].hidden || a[q.id] in (recs[q.id].unavailable || {}))) continue;
      if (q.setting === AUTO_MERGE) settings.auto_merge = { enabled: a[q.id] === 'yes' };
      else settings[q.setting] = a[q.id];
    }
    return settings;
  }

  /** @param {Record<string, any>} [settings] @returns {Record<string, any>} */
  function fromSettings(settings) {
    const s = settings || {};
    /** @type {Record<string, any>} */
    const answers = {};
    for (const q of rulesOf()) {
      if (!q.setting) continue;
      if (q.setting === AUTO_MERGE) {
        if (s.auto_merge && typeof s.auto_merge.enabled === 'boolean') answers[q.id] = s.auto_merge.enabled ? 'yes' : 'no';
      } else if (known(s[q.setting])) answers[q.id] = s[q.setting];
    }
    // a setting's value also reads back as the other answers that made it (release per-merge → when_release each)
    for (const q of rulesOf()) {
      const more = q.answersOf && known(answers[q.id]) ? q.answersOf[answers[q.id]] : null;
      for (const [id, option] of Object.entries(more || {})) if (!known(answers[id])) answers[id] = option;
    }
    return answers;
  }

  const api = {
    get FACTS() {
      return factsOf();
    },
    get questions() {
      return rulesOf().map((q) => ({ id: q.id, text: q.text, asked: !!q.asked, ...(q.options ? { options: q.options.slice() } : {}) }));
    },
    checkAll,
    fromSettings,
    recommend,
    toSettings,
    whatChanged,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ImportRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
