/* global api, errMsg, esc, state, t */
// @ts-check
// #607: "All right?", the import's last screen, and the project made active. window.ProjectImportSummary({ answers, costs,
// cur, docs, docsFacts, icon, picks, project, questions, title, workflows }) gives the import, over its state:
// - html(): the lines, one per choice, the person's answers first (#582: then one import-project-rule-conflict per rule
//   of the project's AI instructions against the answer about how changes land, with its file:line), then what the
//   import filled in (#582: the test command found in the files, else the one the README or AGENTS.md gives), each
//   import-summary-line (data-key; data-changed="true" when another answer changed it) with its name, its value
//   (import-summary-value), its reason (import-summary-reason: the rules', the note of what changed it, a warning about a
//   branch) and import-summary-change over the whole line; then what the analyses may cost (project-import-costs.js) and
//   import-activate, the refusal of a project that could not be activated above it (import-activate-error, role=alert);
// - the lines: the questions of the rules that exist for the project (Change opens their cards), tests_where (only with
//   pull requests and a CI on them, #614), kind, language (read from the files, nothing to change), test_command and
//   check_command, docs, production_branch, workflows; these are changed in place (cur().editing = <key>): import-choice
//   [data-value] (kind, docs), import-summary-input + import-summary-done (the commands), a select (the production
//   branch, the documents' repository), one import-workflow[data-type] select per kind of issue;
// - onClick(act, btn) / onInput(e) / onKey(e): the line's own clicks and fields: 'draw' (the screen drawn again), true
//   (handled, nothing to draw) or false;
// - patch(): the project's settings with the answers (ImportRules.toSettings: only what exists for the project), over what
//   its record has (updateProject replaces runDefaults, workflowInputs and workflowKinds whole); #582: the test command
//   the line shows from the docs (none in the files nor the record) is saved too;
// - activate(): the settings saved (api.updateProject), a project of today's answers marked as given (its wizard saved on
//   summary with picks.answered: its record is already finished, so only that mark ends the Projects card's offer of
//   the questions, projects.js questionsOffered), then the project active (api.finishOnboarding); rejects with the
//   engine's reason, and can be called again. Once active, the analyses import-summary-cost priced start in the background
//   (api.analyzeOnboarding: the project map and the Oracle's turn on the ways of working; the progress tray follows them, #600
//   adds the rest of the deep analysis): a refusal is a toast, the project stays active. A new project has nothing to read.
// Uses app.js globals (api, errMsg, esc, state, t), window.ImportRules, window.OnboardingModel, window.ProjectsView and window.Select.

(function () {
  const K = 'project_import.';
  // the questions of the rules shown as filled in when they have no screen of their own
  const FILLED = ['when_release', 'test_order', 'release_candidate', 'publisher', 'push'];
  const HAS_VALUE = ['ai_merge_see_first', 'publisher_automation', 'test_environment_branch', 'test_environment_local'];
  const COMMANDS = ['check_command', 'test_command'];

  /** @param {{ answers: any, costs: any, cur: () => any, docs: any, screens: any, icon: (name: string) => string, picks: () => Record<string, any>, project: () => any, questions: any, title: (text: string) => string, workflows: any }} deps */
  window.ProjectImportSummary = function ({ answers, costs, cur, docs, screens, icon, picks, project, questions, title, workflows }) {
    const M = window.OnboardingModel;
    const R = window.ImportRules;
    // a `code` piece of a text (a branch, a file) as code
    const prose = (/** @type {any} */ s) => esc(String(s ?? '')).replace(/`([^`\n]+)`/g, '<code>$1</code>');
    const isNew = () => cur().model.source === 'new';
    const docsFacts = (/** @type {string} */ key) => screens.docsFacts(cur().onboarding, key);
    const testFact = (/** @type {string} */ key) => cur().onboarding?.readings?.tests?.facts?.find((/** @type {any} */ f) => f.key === key);
    const invalidDefault = () => cur().manifest?.preferenceErrors?.some((/** @type {string} */ error) => /\.ya?ml:\s+default\b/.test(error));

    // ---- the lines -----------------------------------------------------------------------------------------------

    /** a question's line @param {string} id @param {any} r @param {boolean} filled */
    function questionLine(id, r, filled) {
      const option = answers.value(id, r);
      const base = `${id}_${option}`;
      const label = r.view[id].options.find((/** @type {any} */ o) => o.id === option)?.label || option;
      const way = id === 'changes' ? R.wayOfWorking(r.facts, r.given) : '';
      const value = id === 'ask_first' && option === 'marked' ? answers.sensitivePaths().map((/** @type {string} */ path) => `\`${path}\``).join(', ')
        : HAS_VALUE.includes(base) ? questions.formed(base, 'value', r) : label;
      const warning = id === 'test_environment' ? answers.warning(r) : '';
      const note = cur().notes[id] || '';
      const reason = note || (!filled ? '' : answers.own(id, r) ? t(`${K}chosen_by_you`) : r.recs[id].reason);
      return { change: true, key: id, label: r.view[id].short || r.view[id].title, note: !!note, reason, value: prose(value) + (way ? ` <span class="pi-way">${prose(way)}</span>` : ''), warning };
    }

    function testsWhereLine(/** @type {any} */ r) {
      const where = answers.testsWhere(r);
      return { change: true, key: 'tests_where', label: t(`${K}tests_where_short`), reason: t(where === 'ci' ? `${K}tests_where_ci_line` : `${K}tests_where_why`), value: prose(t(`${K}tests_where_${where}_value`)) };
    }

    const kindOf = () => cur().kind || project()?.kind || cur().hints?.detectedKind || cur().onboarding?.jobs?.profile?.profile?.kind || '';
    function kindLine() {
      const kind = kindOf();
      const labels = /** @type {Record<string, string>} */ (M.KIND_LABELS);
      const why = cur().kind ? 'chosen_by_you' : !labels[kind] ? 'kind_unknown_why' : isNew() ? 'kind_new_why' : 'kind_why';
      return { change: true, key: 'kind', label: t(`${K}line_kind`), reason: t(`${K}${why}`), value: esc(t(labels[kind] || `${K}kind_unknown`)) };
    }
    function languageLine() {
      const seen = testFact('languages');
      const codes = seen?.value || cur().hints?.language;
      const names = codes === 'other' ? '' : window.ProjectsView.languageNames(codes);
      const text = seen?.staticSite ? t(`${K}language_static_site`) : [seen?.framework, names].filter(Boolean).join(' · ');
      return { change: false, key: 'language', label: t(`${K}line_language`), reason: t(`${K}${text ? 'kind_why' : 'language_unknown_why'}`), value: esc(text || t(`${K}kind_unknown`)) };
    }

    // #582: the test command the README or the AI instructions give (the docs reading), when the files show none
    const saidCommand = (/** @type {string} */ key) => docsFacts(key)[0] || null;
    const fileCommand = (/** @type {string} */ key) => cur().hints?.runDefaults?.[key] || testFact(key)?.value || '';
    // the command found: the files' (the input hints), else the one the project's docs give
    const foundCommand = (/** @type {string} */ key) => fileCommand(key) || saidCommand(key)?.value || '';
    // a command the person emptied is no command ('' kept), not the one found coming back
    const commandOf = (/** @type {string} */ key) => (key in cur().commands ? cur().commands[key] : foundCommand(key));
    function commandLine(/** @type {string} */ key) {
      const command = commandOf(key);
      const said = !(key in cur().commands) && !fileCommand(key) ? saidCommand(key) : null;
      const why = key in cur().commands ? t(`${K}chosen_by_you`) : said ? t(`${K}command_said_why`, { where: `\`${said.where}\`` })
        : t(`${K}${command ? 'command_why' : 'command_none_why'}`);
      return { change: true, key, label: t(`${K}line_${key}`), reason: why, value: command ? `<code>${esc(command)}</code>` : esc(t(`${K}command_none`)) };
    }

    function buildLines() {
      const build = fileCommand('build_command');
      if (!build) return [];
      const included = commandOf('check_command').split(/\s*&&\s*/).includes(build);
      const button = included ? '' : `<button type="button" class="link-btn small" data-act="sum-add-build" data-testid="import-add-build">${esc(t(`${K}add_build_check`))}</button>`;
      return [{ key: 'build_command', label: t(`${K}line_build_command`), value: `<code>${esc(build)}</code> ${button}` }];
    }

    function testLines() {
      const noTests = testFact('tests')?.value === 'none';
      const passing = testFact('tests_pass_empty')?.value || [];
      if (!noTests && !passing.length) return [];
      return [{ key: 'tests', label: t(`${K}fact_tests`), value: noTests ? esc(t(`${K}no_test_sources`)) : '',
        warning: passing.length ? t(`${K}tests_empty_warning`, { commands: passing.join(', ') }) : '' }];
    }

    // #582: the rules of the project's AI instructions against the answer about how changes land, shown here so the
    // person decides (never found out in the middle of a run); the rule is the project's text, never obeyed
    function ruleConflicts(/** @type {any} */ r) {
      const mode = R.modeOfChanges(answers.value('changes', r));
      const rules = docsFacts('ai_rule').filter((/** @type {any} */ f) => Array.isArray(f.against) && f.against.includes(mode));
      if (!rules.length) return '';
      const items = rules.map((/** @type {any} */ f) => `<li class="pi-rule" data-testid="import-project-rule-conflict">${icon('alert')}
            <span class="text-cut" title="${esc(String(f.value || ''))}">${esc(String(f.value || ''))}</span><code>${esc(String(f.where || ''))}</code></li>`).join('');
      return `<div class="pi-note warn pi-rules"><strong>${esc(t(`${K}rule_conflict_title`))}</strong><p class="muted small">${esc(t(`${K}rule_conflict_text`))}</p><ul class="pi-orders">${items}</ul></div>`;
    }

    function docsLine() {
      const declared = docs.declared();
      const where = docs.where();
      const other = where === 'repo' ? (cur().workspaceProjects || []).find((/** @type {any} */ p) => p.id === (cur().docs?.project || project()?.docs?.project)) : null;
      const value = declared ? declared.repo || t('onboarding.new_docs_project') : other ? other.name : t(`onboarding.new_docs_${where}`);
      const reason = declared ? t('onboarding.new_docs_manifest') : cur().docs?.where ? t(`${K}chosen_by_you`) : cur().today ? t(`onboarding.new_docs_${where}_text`) : t(`${K}docs_why_${isNew() ? 'new' : 'import'}`);
      return { change: true, key: 'docs', label: t(`${K}line_docs`), reason, value: esc(value) };
    }

    function productionLine(/** @type {any} */ r) {
      const own = cur().answers.production_branch;
      if (!own && !cur().manifest?.branches?.production && R.nothingGoesToProduction(r.facts)) {
        return { change: true, key: 'production_branch', label: t(`${K}line_production_branch`), reason: '', value: esc(t(`${K}production_branch_none`)) };
      }
      return { change: true, key: 'production_branch', label: t(`${K}line_production_branch`), reason: own && !cur().today ? t(`${K}chosen_by_you`) : r.recs.production_branch.reason, value: `<code>${esc(r.names.main)}</code>` };
    }

    const setOf = (/** @type {any} */ r) => workflows.set({
      ci: r.facts.ci, e2e: r.facts.tests === 'unit+e2e', mode: R.modeOfChanges(answers.value('changes', r)), order: answers.value('test_order', r), release: answers.value('release', r),
    });
    function workflowsLine(/** @type {any} */ r) {
      const changed = workflows.changed(setOf(r));
      const value = changed.length ? changed.map((/** @type {any} */ x) => `${x.type}: ${x.name}`).join(', ') : t(`${K}workflows_default`);
      return { change: true, key: 'workflows', label: t(`${K}line_workflows`), reason: t(`${K}${Object.keys(cur().types).length ? 'chosen_by_you' : 'workflows_why'}`), value: esc(value) };
    }

    // #723: an invalid default flags that value only: every valid workflow the manifest declares stays a choice (one
    // named without a file, e.g. a workspace workflow, is not among the repository's files), else the project's set
    const defaultChoices = (/** @type {any} */ set) => {
      const declared = (cur().manifest?.workflows || []).map((/** @type {any} */ workflow) => workflow?.name).filter(Boolean);
      return declared.length ? [...new Set(declared)] : set.workflows.map((/** @type {any} */ workflow) => workflow.name);
    };
    function defaultWorkflowPick(/** @type {any} */ r) {
      if (!invalidDefault()) return '';
      const set = setOf(r);
      const names = defaultChoices(set);
      const title = t(`${K}default_workflow_prompt`);
      return `<label class="pi-type"><span>${esc(title)}</span>${window.Select.markup('data-testid="import-default-workflow"', names, cur().defaultWorkflow || set.defaultWorkflow)}</label>`;
    }

    function lines(/** @type {any} */ r) {
      const asked = answers.asked(r);
      const filled = FILLED.filter((id) => !asked.includes(id) && !r.recs[id].hidden);
      return {
        answered: asked.map((/** @type {string} */ id) => questionLine(id, r, false)),
        filled: [
          ...filled.map((id) => questionLine(id, r, true)),
          ...(answers.testsWhere(r) ? [testsWhereLine(r)] : []),
          ...testLines(), commandLine('test_command'), commandLine('check_command'), ...buildLines(), kindLine(), languageLine(), docsLine(), productionLine(r), workflowsLine(r),
        ],
      };
    }

    // ---- a line changed in place --------------------------------------------------------------------------------------

    const choice = (/** @type {string} */ key, /** @type {string} */ value, /** @type {string} */ label, /** @type {string} */ text, /** @type {boolean} */ on, off = false) => `<button type="button" class="pi-choice" data-act="sum-choice" data-key="${key}" data-value="${esc(value)}" data-testid="import-choice" aria-pressed="${on}"${off ? ' disabled' : ''}>
            <strong>${esc(label)}</strong>${text ? `<span class="muted small">${esc(text)}</span>` : ''}</button>`;
    const doneButton = () => `<button type="button" class="btn primary sm" data-act="sum-done" data-testid="import-summary-done">${esc(t(`${K}summary_done`))}</button>`;

    /** @type {Record<string, (line: any, r: any) => string>} */
    const EDITORS = {
      docs: (line) => {
        const where = docs.declared() ? '' : cur().docsOther ? 'repo' : docs.where();
        const others = docs.candidates();
        const pills = ['local', 'project', 'repo'].map((v) => choice('docs', v, t(`onboarding.new_docs_${v}`), t(`onboarding.new_docs_${v}_text`), where === v, v === 'repo' && !others.length)).join('');
        const options = [['', t('onboarding.new_docs_pick')], ...others.map((/** @type {any} */ p) => [p.id, p.name || p.id])];
        const pick = cur().docsOther ? window.Select.markup(`id="import-docs-repo" data-testid="import-docs-repo" aria-label="${esc(t('onboarding.new_docs_repo_label'))}"`, options, cur().docs?.project || '') : '';
        return `<div class="pi-choices" role="group" aria-label="${esc(line.label)}">${pills}</div>${pick}${others.length ? '' : `<p class="muted small">${esc(t(`${K}docs_no_repo`))}</p>`}`;
      },
      kind: (line) => `<div class="pi-choices" role="group" aria-label="${esc(line.label)}">${M.PROJECT_KINDS.map((/** @type {string} */ k) => {
        const key = `onboarding.tile_kind_${k.replace(/-/g, '_')}`;
        return choice('kind', k, t(key), t(`${key}_text`), kindOf() === k);
      }).join('')}</div>`,
      production_branch: (line, r) => {
        const names = (cur().hints?.branchList || []).map((/** @type {any} */ b) => b.name);
        const all = [...new Set([r.names.main, ...names])];
        // Done closes the line when the branch stays the same (no change event)
        return `<span class="pi-inline">${window.Select.markup(`id="import-production-branch" data-testid="import-production-branch" aria-label="${esc(line.label)}"`, all, r.names.main)}${doneButton()}</span>`;
      },
      workflows: (_line, r) => `<div class="pi-types">${workflows.rows(setOf(r)).map((/** @type {any} */ row) => `<label class="pi-type"><span title="${esc(window.IssueTypes.issueTypeMeaning(row.type))}">${esc(window.IssueTypes.issueTypeName(row.type))}</span>
            ${window.Select.markup(`data-type="${esc(row.type)}" data-testid="import-workflow"`, workflows.options(row), row.name)}</label>`).join('')}</div>${doneButton()}`,
    };
    const commandEditor = (/** @type {any} */ line) => `<span class="pi-inline"><input id="import-summary-input" data-testid="import-summary-input" type="text" autocomplete="off" spellcheck="false" value="${esc(cur().draft ?? commandOf(line.key))}" aria-label="${esc(line.label)}">${doneButton()}</span>`;

    function lineHtml(/** @type {any} */ line, /** @type {any} */ r) {
      const { change, key, label, note, reason, value, warning } = line;
      const said = esc(label).replace(/`/g, '');
      if (cur().editing === key) {
        const editor = COMMANDS.includes(key) ? commandEditor(line) : EDITORS[key](line, r);
        return `<li class="pi-sum editing" data-testid="import-summary-line" data-key="${key}"><span class="pi-sum-label">${said}</span><div class="pi-sum-edit">${editor}</div></li>`;
      }
      const why = warning ? `<span class="pi-sum-reason warn" data-testid="import-summary-reason">${prose(warning)}</span>`
        : reason ? `<span class="pi-sum-reason" data-testid="import-summary-reason">${prose(reason)}</span>` : '';
      const button = change ? `<button type="button" class="pi-sum-change" data-act="sum-change" data-key="${key}" data-testid="import-summary-change"><span class="sr-only">${esc(t(`${K}summary_change`, { what: String(label).replace(/`/g, '') }))}</span>${icon('chevron-right')}</button>` : '';
      return `<li class="pi-sum${change ? '' : ' fixed'}" data-testid="import-summary-line" data-key="${key}"${note ? ' data-changed="true"' : ''}><span class="pi-sum-label">${said}</span>
          <span class="pi-sum-text"><span class="pi-sum-value" data-testid="import-summary-value">${value}</span>${why}</span>${button}</li>`;
    }

    function html() {
      const c = cur();
      const r = answers.read();
      const { answered, filled } = lines(r);
      for (const line of [...answered, ...filled]) c.seen.add(line.key);
      const list = (/** @type {any[]} */ all, /** @type {string} */ by) => (all.length ? `<ul class="pi-sums" aria-labelledby="${by}">${all.map((x) => lineHtml(x, r)).join('')}</ul>` : '');
      const error = c.activateError ? `<div class="pi-note error" data-testid="import-activate-error" role="alert"><strong>${esc(t(`${K}activate_failed`))}</strong><p class="mono small">${esc(c.activateError)}</p></div>` : '';
      return `<div class="pi-summary">
          <div class="pi-sum-head">${title(t(`${K}summary_title`))}</div>
          <div class="pi-sum-body">
            <div class="pi-sum-col">
              ${list(answered, 'project-import-title')}
              ${ruleConflicts(r)}${screens.notReady()}${screens.manifestIssues()}${defaultWorkflowPick(r)}
              <p class="pi-sum-filled" id="import-filled">${esc(t(`${K}summary_filled`))}</p>
              ${list(filled, 'import-filled')}
              <div id="import-cost">${costs.html()}</div>${error}
              <button type="button" class="btn primary pi-primary pi-activate" data-act="activate" data-testid="import-activate"${c.busy ? ' disabled' : ''}>${c.busy ? '<span class="spinner" aria-hidden="true"></span>' : ''}${esc(t(`${K}activate`))}</button>
            </div>
            <div id="import-question" class="pi-sum-oracle"></div>
          </div>
        </div>`;
    }

    // ---- the line's clicks and fields --------------------------------------------------------------------------------------

    /** @returns {'draw'} */
    function closeEdit() {
      const c = cur();
      const key = c.editing;
      if (COMMANDS.includes(key)) {
        const text = String(c.draft ?? '').trim();
        // the one found again: nothing of the person's; anything else, an empty field too, is the person's choice
        if (text !== foundCommand(key)) c.commands = { ...c.commands, [key]: text };
        else { const { [key]: _was, ...rest } = c.commands; c.commands = rest; }
      }
      Object.assign(c, { docsOther: false, draft: null, editing: null, focusLine: key });
      return 'draw';
    }

    /** @param {string} act @param {HTMLElement} btn @returns {'draw' | boolean} */
    function onClick(act, btn) {
      const c = cur();
      const key = btn.dataset.key || '';
      if (act === 'sum-add-build') {
        c.commands = { ...c.commands, check_command: [commandOf('check_command'), fileCommand('build_command')].filter(Boolean).join(' && ') };
        return 'draw';
      }
      if (act === 'sum-done') return closeEdit();
      if (act === 'sum-change' && (COMMANDS.includes(key) || EDITORS[key])) {
        Object.assign(c, { docsOther: false, draft: COMMANDS.includes(key) ? commandOf(key) : null, editing: key, focusEdit: true });
        return 'draw';
      }
      if (act !== 'sum-choice') return false;
      const value = btn.dataset.value || '';
      if (key === 'kind') c.kind = value;
      // another repository: which one is asked before anything is kept
      else if (value === 'repo') { c.docsOther = true; return 'draw'; }
      else c.docs = { where: value };
      return closeEdit();
    }

    /** @param {any} e @returns {'draw' | boolean} */
    function onInput(e) {
      const c = cur();
      const el = e.target;
      const value = String(el?.value ?? '');
      if (el?.id === 'import-summary-input') { c.draft = value; return true; }
      if (e.type !== 'change') return false;
      if (el?.dataset?.testid === 'import-default-workflow') { c.defaultWorkflow = value; return true; }
      if (el?.dataset?.testid === 'import-workflow') { workflows.pick(el.dataset.type, value, setOf(answers.read())); return true; }
      if (el?.id === 'import-production-branch') { c.answers = { ...c.answers, production_branch: value }; return closeEdit(); }
      if (el?.id === 'import-docs-repo' && value) { c.docs = { project: value, where: 'repo' }; return closeEdit(); }
      return false;
    }

    /** Enter keeps a command, Escape leaves a line as it was @param {any} e @returns {'draw' | boolean} */
    function onKey(e) {
      const c = cur();
      if (!c.editing) return false;
      if (e.key === 'Enter' && e.target?.id === 'import-summary-input') return closeEdit();
      if (e.key !== 'Escape') return false;
      Object.assign(c, { docsOther: false, draft: null, focusLine: c.editing, editing: null });
      return 'draw';
    }

    // ---- what is saved ------------------------------------------------------------------------------------------------------

    function patch() {
      const c = cur();
      const r = answers.read();
      const record = project() || {};
      const all = Object.fromEntries(R.questions.map((/** @type {any} */ q) => [q.id, answers.value(q.id, r)]));
      const s = R.toSettings(all, r.facts);
      const mode = s.mode;
      const { tests_where: _where, ...run } = record.runDefaults || {};
      const { push_after_merge: _push, ...feature } = record.workflowInputs?.feature || {};
      const set = setOf(r);
      const docsPatch = docs.patch();
      const platform = window.Platforms?.projectPlatform?.({ platform: record.platform, repo: record.repo || c.model.repository })?.id;
      // #582: the command the line shows, found in the docs (none in the files), is saved as the line shows it
      const found = Object.fromEntries(COMMANDS.filter((key) => !(key in c.commands) && !run[key] && !c.hints?.runDefaults?.[key] && foundCommand(key))
        .map((key) => [key, foundCommand(key)]));
      return {
        autoMerge: { ...(record.autoMerge || {}), ...c.manifest?.auto_merge, enabled: !!s.auto_merge?.enabled },
        productionBranch: s.releaseBranch,
        runDefaults: { ...run, ...found, ...c.commands, base_branch: s.baseBranch, mode, ...(answers.testsWhere(r) === 'ci' ? { tests_where: 'ci' } : {}) },
        workflowInputs: {
          ...(record.workflowInputs || {}),
          feature: {
            ...feature,
            ...(s.push_after_merge ? { push_after_merge: s.push_after_merge } : {}),
            test_order: answers.testOrder.toInput[all.test_order] || 'code_first',
            // no tests for now: a run goes on, said as not tested
            ...(all.test_order === 'without' ? { no_tests: 'continue' } : {}),
          },
        },
        ...set,
        ...(invalidDefault() && defaultChoices(set).includes(c.defaultWorkflow) ? { defaultWorkflow: c.defaultWorkflow } : {}),
        ...workflows.patch(record, set, mode),
        ...(c.kind ? { kind: c.kind } : {}),
        ...(s.ask_first ? { sensitivePaths: s.ask_first === 'marked' ? answers.sensitivePaths() : [] } : {}),
        ...(docsPatch ? { docs: docsPatch } : {}),
        ...(platform ? { platform } : {}),
        ...(c.workModel ? { workModel: c.workModel } : {}),
        // only the folder: nothing goes to its repository
        ...(all.source === 'folder' && r.facts.folder === 'with-remote' ? { repo: '' } : {}),
      };
    }

    async function activate() {
      const { idea, projectId, today } = cur();
      const somethingToRead = costs.canAnalyze();
      await api.updateProject(projectId, patch());
      if (today) await api.saveOnboardingWizard({ projectId, step: 'summary', picks: { ...picks(), answered: true } });
      await api.finishOnboarding(projectId);
      // the screens that read the list see the project active at once
      const list = await Promise.resolve().then(() => api.listProjects()).catch(() => null);
      if (Array.isArray(list) && typeof state !== 'undefined') state.projects = list;
      const inBackground = (/** @type {() => any} */ call) => { Promise.resolve().then(call).catch((e) => window.showToast?.(t('onboarding.action_failed'), errMsg(e))); };
      if (somethingToRead) inBackground(() => api.analyzeOnboarding(projectId));
      // an idea written in the dialog before this import goes to the Inbox, as it did there
      if (idea) inBackground(() => api.createDiscoveryCard(projectId, idea.slice(0, 200), idea, 'idea'));
    }

    return { activate, html, onClick, onInput, onKey, patch };
  };
})();
