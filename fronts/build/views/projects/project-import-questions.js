/* global api, t */
// @ts-check
// #607: the project import's question screens: the kit's question component (window.Question, packages/ui-kit/question.js)
// filled in from the rules and the person's answers (project-import-answers.js). window.ProjectImportQuestions({ answers,
// cur, goOn, redraw, repos }) gives the import, over its state:
// - has(id): whether a screen is a question (a question of import-rules.js, or tests_where: where the tests run, a choice
//   of "All right?" only, owner 2026-12-11); ready(id): nothing it needs is still being read (the state's `questions`,
//   #599, the project's own reads, and a project of today's answers being filled in);
// - mount(container, id): the question, the answer in force marked (the recommended one, or the person's earlier one; the
//   option marked on screen when the same question is drawn again), its title the screen's h1 (#project-import-title);
//   onChoose keeps the answer (answers.answer) and calls goOn(id); mounted() the id on screen, unmount() leaves it;
// - what the Oracle says: the reason of the recommended option; for another one, what it changes (<question>_<option>_says)
//   or the one sentence against it (recommend, never lock); its ready questions (OracleReadyAnswers) and a typed one
//   (api.askOracleQuestion), this last only with an AI CLI on this computer;
// - the branch of the test environment is picked in its card ({pick}), from the project's branches
//   (cur().hints.branchList); one that looks wrong is warned about in the card and allowed;
// - oracle(container, screen): the Oracle alone, beside "All right?".
// The texts: project_import.<question>_<option>_how / _says / _value, with a _main (no test branch) or _test (a test
// branch) form where the sentence changes.
// Uses app.js globals (api, t) and window.ImportRules, window.OracleReadyAnswers, window.ProjectImportDiagrams, window.Question.

(function () {
  const TESTS_WHERE = 'tests_where';
  // what the import read of the project (the other recommended answers are advice)
  const READ = ['changes', 'test_environment'];
  const BRANCH_OPTIONS = ['branch', 'local'];
  const HAS_HOW = [
    'changes_fork', 'changes_local', 'changes_remote', 'release_candidate_on', 'test_environment_branch',
    'test_environment_local', 'test_environment_none', 'test_environment_preview', 'test_order_after',
    'test_order_before', 'when_release_date', 'when_release_decide', 'when_release_each', 'when_release_milestone',
  ];
  const FORMS = { test_environment_branch: 'main', when_release_each: 'test' };

  /** @param {{ answers: any, cur: () => any, goOn: (id: string) => void, redraw: () => void, repos: any }} deps */
  window.ProjectImportQuestions = function ({ answers, cur, goOn, redraw, repos }) {
    /** @type {{ id: string, question: any } | null} */
    let live = null;

    const has = (/** @type {string} */ id) => id === TESTS_WHERE || window.ImportRules.questions.some((/** @type {any} */ q) => q.id === id);
    const ready = (/** @type {string} */ id) => !!cur().readsDone && !cur().filling && cur().onboarding?.questions?.[id]?.ready !== false;

    /** a text's form for this project: without a test branch (_main), or from the test branch (_test) */
    function formed(/** @type {string} */ base, /** @type {string} */ kind, /** @type {any} */ r) {
      const form = /** @type {Record<string, string>} */ (FORMS)[base];
      const on = form === 'main' ? r.facts.testBranch !== 'yes' : form === 'test' && r.facts.testBranch === 'yes' && answers.value('test_environment', r) === 'branch';
      return answers.text(`${base}_${kind}${on ? `_${form}` : ''}`, r);
    }

    // "This is called GitHub Flow.": the usual name of the way of working this option makes, where it has one
    function usualWay(/** @type {string} */ option, /** @type {any} */ r) {
      const name = window.ImportRules.wayOfWorking(r.facts, { ...r.given, test_environment: option });
      return name.includes('`') ? '' : ` ${t('project_import.how_name', { name })}`;
    }

    function branchPick(/** @type {any} */ r, /** @type {string} */ option) {
      const value = r.names.test;
      const list = cur().hints?.branchList || [];
      const items = list.map((/** @type {any} */ b) => ({ value: b.name, meta: repos.updatedAgo(b.lastCommitAt) }));
      if (!items.some((/** @type {any} */ x) => x.value === value)) items.unshift({ value, meta: '' });
      const readBase = (cur().suggestedBranch ??= value);
      return {
        filter: t('project_import.branch_filter'),
        items,
        label: t('project_import.branch_pick'),
        onPick: (/** @type {string} */ name) => {
          answers.pickBranch(name, option);
          redraw();
          /** @type {HTMLElement | null} */ (document.querySelector('#import-question [aria-checked="true"] [data-testid="question-pick"]'))?.focus?.();
        },
        suggested: readBase,
        value,
      };
    }

    /** the options of a question of the rules @param {string} id @param {any} r */
    function optionsOf(id, r) {
      const against = r.recs[id].discouraged || {};
      return r.view[id].options.map((/** @type {any} */ o) => {
        const base = `${id}_${o.id}`;
        /** @type {any} */
        const out = { icon: o.icon, id: o.id, label: o.label, line: o.line, oracleSays: against[o.id] || formed(base, 'says', r) };
        if (id === 'ask_first' && o.id === 'marked') out.line = answers.sensitivePaths().map((/** @type {string} */ path) => `\`${path}\``).join(', ');
        if (HAS_HOW.includes(base)) {
          out.howItWorks = formed(base, 'how', r) + (id === 'test_environment' ? usualWay(o.id, r) : '');
          out.drawHow = (/** @type {HTMLElement} */ slot) => { slot.innerHTML = window.ProjectImportDiagrams.draw(base, r); };
        }
        if (id === 'test_environment' && BRANCH_OPTIONS.includes(o.id)) {
          out.line = String(o.line).replace(/`[^`]+`/, '{pick}');
          out.pick = branchPick(r, o.id);
          out.warning = answers.value(id, r) === o.id ? answers.warning(r) : '';
        }
        return out;
      });
    }

    function testsWhereSpec() {
      const option = (/** @type {string} */ id, /** @type {string} */ icon) => ({
        icon, id, label: t(`project_import.tests_where_${id}_title`), line: t(`project_import.tests_where_${id}_line`),
        ...(id === 'ci' ? { oracleSays: t('project_import.tests_where_ci_says') } : {}),
      });
      return {
        options: [option('local', 'desktop'), option('ci', 'pull-request')],
        recommended: { id: 'local', reason: t('project_import.tests_where_why') },
        title: t('project_import.tests_where_title'),
      };
    }

    /** the typed question's channel, none without an AI on this computer @param {string} screen @param {{ title?: string, options?: any[] }} q */
    function askOf(screen, { title = '', options = [] }) {
      if (cur().noAgent || typeof api.askOracleQuestion !== 'function') return undefined;
      return async (/** @type {string} */ question) => {
        const r = answers.read();
        const answer = await api.askOracleQuestion({
          answers: r.given, facts: r.facts, lang: window.I18n.getLanguage(), options: options.map(({ id, label }) => ({ id, label })),
          question, screen, subject: { id: cur()?.projectId || '', kind: 'import' }, title,
        });
        return { offer: answer?.offer ?? null, text: answer?.text || window.OracleReadyAnswers.plainAnswer('failed') };
      };
    }
    const readyOf = (/** @type {string} */ screen, /** @type {any} */ r) => window.OracleReadyAnswers.readyQuestions(screen, r.facts, r.given);

    /** @param {string} id @param {any} marked the option marked on screen, when the same question is drawn again */
    function specOf(id, marked) {
      const r = answers.read();
      const q = id === TESTS_WHERE ? testsWhereSpec() : { ...r.view[id], options: optionsOf(id, r) };
      const agree = cur().returnTo ? t('project_import.summary_done') : t(READ.includes(id) ? 'project_import.confirm' : 'project_import.use_recommended');
      return {
        ask: askOf(id, q),
        chosen: marked ?? (id === TESTS_WHERE ? answers.testsWhere(r) : answers.value(id, r)),
        heading: { id: 'project-import-title', level: 1 },
        mainButton: { label: agree, labelOther: cur().returnTo ? agree : t('question.continue') },
        note: cur().notes[id] || '',
        onChoose: (/** @type {string} */ option) => {
          if (id === TESTS_WHERE) cur().answers = { ...cur().answers, tests_where: option };
          else answers.answer(id, option);
          goOn(id);
        },
        options: q.options,
        readyQuestions: readyOf(id, r),
        recommended: { ...q.recommended, mark: READ.includes(id) ? t('project_import.read_mark') : undefined, selected: true },
        title: q.title,
      };
    }

    function unmount() {
      live?.question.destroy();
      live = null;
    }

    /** @param {HTMLElement | null} container @param {string} id @param {{ keep?: boolean }} [opts] keep: the option marked on screen stays */
    function mount(container, id, { keep = false } = {}) {
      const marked = keep && live?.id === id ? live.question.choice() : null;
      unmount();
      if (!container) return;
      cur().seen.add(id);
      live = { id, question: window.Question.mount(container, specOf(id, marked)) };
    }

    /** the Oracle alone beside a screen that asks nothing @param {HTMLElement | null} container @param {string} screen */
    function oracle(container, screen) {
      unmount();
      if (!container) return;
      const r = answers.read();
      const question = window.Question.mount(container, {
        ask: askOf(screen, {}),
        options: [],
        readyQuestions: readyOf(screen, r),
        recommended: { reason: t(`project_import.${screen}_oracle`) },
      });
      live = { id: `oracle:${screen}`, question };
    }

    return { formed, has, mount, mounted: () => live?.id || null, oracle, ready, unmount };
  };
})();
