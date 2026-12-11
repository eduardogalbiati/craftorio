/* global api, DefaultWorkflow, esc, I18n, state, t */
// #110: the push notice's fix in the interface language (the check's fixKey); git's reason as it came.
// #725: the new-project wizard's step 3 right column, "Suggested workflows" (mock-4, #630), split out of
// project-wizard.js (its size cap). window.ProjectWizardColumn({ costHint, cur, jobOf }) gives the wizard, over
// its own state (`cur()`: the onboarding, the model, the owner's picks and cur.workflowsMode):
// - workflowsColumn(): wizard-workflows-column data-state = OnboardingModel.workflowsColumnState: choose
//   (wizard-workflows-choice-analyze / -manual, no rows; #74: Analyze says what it may cost, costHint(),
//   wizard-workflows-choice-cost), analyzing (wizard-workflows-rows aria-busy, inert,
//   selects disabled, under wizard-workflows-analyzing; #140: what runs is in the analysis terminal,
//   project-wizard-terminal.js), failed (wizard-workflows-failed: an ActivityLine with the reason and
//   wizard-workflows-retry, then Define manually), analyzed (the rows with the profile's reasons, wizard-workflow-reason) and manual (the rows editable, no reason, Analyze
//   still offered). Each row: wizard-workflow data-kind with wizard-workflow-select (select.js, #383).
//   #790: a repository whose manifest declares a `default` gets one more row, data-kind="default", offering
//   the manifest's workflows on that default (cur.manifest, read by project-wizard.js; the owner's pick in
//   cur.workflows.default is the project's default at Finish).
//   #738: above the rows (analyzed and manual), wizard-way-of-working: Local / Remote / Fork + PR, from the
//   fork choice of a repository the owner can't push to, else the profile's mode.
//   #315: a valid manifest's kinds.feature / kinds.fix `mode` wins over the profile's (the git history's guess):
//   the way of working and those rows' variants follow it, with wizard-way-source "from .craftorio/project.yaml";
//   the fork choice still wins over it. A manifest voided by its errors shows them (wizard-manifest-errors, the
//   Workflows screen's text) in every state of the column.
//   Each row's choices are also tiles (wizard-workflow-tile data-kind data-value, the picked one aria-pressed, a click
//   is the wizard's workflow-pick); the select is kept, not shown, but for the Default row, which carries the
//   acceptance notice (#40) in its hint's place. #100 defined(): whether the rows show (the wizard's Next waits
//   for it); state(): the column's state.
// - cliWarning(cli), forkNotice(onboarding), forkPending(onboarding): the repository step's notices (the
//   CLI missing or signed out; #738 no push access: Create a fork / Work locally; #126 the fork made while the
//   clone runs: its URL and wizard-fork-waiting, the remotes set once the clone ends).
// - #79 pushNotice(onboarding): the clone can't push (git's credentials), with the setup-git button; #198 with
//   wizard-push-switch-ssh (data-act="push-switch-ssh") when origin's SSH URL can push.
// - #198 cloneTransport(onboarding): wizard-clone-transport, "Cloned over SSH (SSH key found)" or over HTTPS and why.
// - jobReason(job): a failed job in the interface's language from the engine's code (failureOf in
//   packages/engine/service/areas/project-onboarding.js), its reason else.
// - profileOf(), workflowChoices(), pickedWorkflows() (#729: Finish saves them as the project's workflows).
// - #850 profileSourceKey(): step 3's profile line key, "from your answers" (a new project) or "from the git history".
// - #21 sourceKey(key): step 3's text key for the source, `<key>_new` for a new project (heading, subtitle, suggestions).
// - #851 recommended(): the wizard-recommended label, on Analyze the repository here and on Light (work model).
// - #790 loadManifest(): reads cur.manifest for the Default row; pickedDefault(workflows): Finish's default.
//   #286: with the clone's folder known it also reads cur.releaseProcess (api.releaseAnalysis): above the rows
//   (analyzed, manual) wizard-release-process shows the detected flow and its pieces, and a profile without a
//   release pick starts the release row on that flow (workflowChoices), still editable.
// - #40 awaitingNotice(): wizard-default-awaiting-acceptance (step 3 and the review) while the project's default is a
//   repository workflow refused until accepted (cur.repoWorkflows, read by loadManifest), with Review and accept (data-act="review-accept").
// - #142 a repository with workflows of its own (repoEntries(): cur.repoWorkflows, origin 'repository'): step 3 shows
//   them alone (data-state "repository", wizard-repo-workflows: one wizard-repo-workflow data-file data-accepted
//   each, Review and accept on one not accepted), nothing of the app's asked; the wizard-also-app-workflows
//   checkbox (cur.alsoApp, off by default, onClick) brings the app's choice back under them. pickedWorkflows() then
//   saves the repository's (the app's too with the checkbox), pickedDefault() OnboardingModel.repoDefaultWorkflow;
//   effectiveDefault() is the one default the Default row selects, #40's notice names and Finish saves.
// - #127 backArrow(): wizard-workflows-back (data-act="workflows-choose"), before step 3's heading on the rows
//   (manual, analyzed): back to the two ways in, nothing started, the picks kept; none for a new project.
// - #726 textOf(x): the model's i18n keys (a key, { key, params }, an array) in the interface's language: the
//   reasons (after the highlighted wizard-workflow-why "Why:" label), the selects' options, the profile line.
// - #291 under the rows (analyzing dimmed, analyzed, manual): the grid of the issue types' workflows
//   (project-wizard-workflows-types.js, wizard-type-grid); onClick handles its Restore defaults, onTypeInput(e) a
//   type's select, typesPatch(project) what Finish saves of them (their workflowKinds entries).
// Uses app.js globals (esc, t), window.OnboardingModel and window.Select.

(function () {
  const WORKFLOW_KINDS = ['feature', 'fix', 'release', 'ci'];

  window.ProjectWizardColumn = function ({ costHint, cur, icons, jobOf, renderSoon }) {
    const M = window.OnboardingModel;
    const jobReason = (job) => { const f = M.jobFailure(job, t('onboarding.no_reason')); return t(f.key, f.params); };

    // #726: a model text in the interface's language: a key, { key, params } (each param a key or
    // { key, params } too), or an array of those joined with ' · '
    const textOf = (x) => {
      if (Array.isArray(x)) return x.map(textOf).join(' · ');
      if (x && typeof x === 'object') {
        const params = Object.fromEntries(Object.entries(x.params || {}).map(([k, v]) => [k, typeof v === 'string' || (v && typeof v === 'object') ? textOf(v) : v]));
        return t(x.key, params);
      }
      return x ? t(String(x)) : '';
    };

    // #630 (mock-4): the ways-of-working profile { mode, ci, tests } the profile job found, or null
    const profileOf = () => cur().onboarding?.profile || jobOf('profile').profile || null;
    // #291: the grid of the issue types' workflows (project-wizard-workflows-types.js), under the rows
    const stepProject = () => { const workflows = pickedWorkflows(); return { workflows, defaultWorkflow: pickedDefault(workflows) }; };
    const types = window.ProjectWizardTypes({ cur, profileOf, stepProject, textOf });
    // #850: where step 3's profile line says the profile comes from: a new project's (#632) is its step 2 answers,
    // an import's the git history
    const profileSourceKey = () => (cur().model.source === 'new' ? 'onboarding.profile_found_answers' : 'onboarding.profile_found');
    // #21: a step 3 text key for the wizard's source: a new project's own `<key>_new`, an import's `<key>`
    const sourceKey = (key) => (cur().model.source === 'new' ? `${key}_new` : key);
    // #21: the line above the suggested workflows: a new project's come from its step 2 answers, an import's from how it is worked on
    const suggestionsKey = () => sourceKey('onboarding.workflows_line');

    // #851: the "Recommended" label of the choice most owners should pick (Light, Analyze the repository)
    const recommended = () => `<span class="badge wizard-recommended" data-testid="wizard-recommended">${esc(t('onboarding.recommended'))}</span>`;

    // the repository step's warning when the platform's CLI is missing or signed out (wizard-cli-warning)
    function cliWarning(cli) {
      if (!cli || !['missing', 'signed-out'].includes(cli.status)) return '';
      const name = window.Platforms?.findPlatform?.(cli.provider)?.cli || cli.provider || '';
      return `<div class="wizard-alert warn" data-testid="wizard-cli-warning" data-error="cli-${esc(cli.status)}">
          <strong>${esc(t(cli.status === 'missing' ? 'onboarding.cli_missing' : 'onboarding.cli_signed_out', { cli: name }))}</strong>
          <p>${esc(cli.reason || '')}</p>
          <p class="muted small">${esc(t('onboarding.cli_hint'))}</p>
          <div class="wizard-actions"><button type="button" class="btn" data-act="setup">${esc(t('onboarding.open_setup'))}</button></div>
        </div>`;
    }

    // #738: the repository can't be pushed to (gh's permissions.push false): wizard-fork-notice suggests a
    // fork (wizard-create-fork) or working locally (wizard-work-locally) on the repository step; a failed
    // fork keeps the notice with its reason (the owner tries again or works locally)
    const forkPending = M.forkPending;
    // #126: the fork made (or reused) while the clone runs: its URL and wizard-fork-waiting (the remotes are set
    // once the clone ends), no buttons
    const forkWaiting = (o) => ['created', 'reused'].includes(o?.fork?.status) && o.status === 'cloning';
    function forkNotice(o) {
      if (forkWaiting(o)) {
        return `<div class="wizard-alert" data-testid="wizard-fork-notice" role="status">
          <strong>${esc(t('onboarding.fork_made'))}</strong>
          <p class="mono small text-cut" title="${esc(o.fork.url || '')}">${esc(o.fork.url || '')}</p>
          <p class="muted small" data-testid="wizard-fork-waiting">${esc(t('onboarding.fork_waiting'))}</p>
        </div>`;
      }
      if (!forkPending(o)) return '';
      const failed = o.fork.status === 'failed' ? `<p class="small">${esc(t('onboarding.fork_failed', { error: o.fork.reason || t('onboarding.no_reason') }))}</p>` : '';
      const off = cur().busy ? ' disabled' : '';
      return `<div class="wizard-alert warn" data-testid="wizard-fork-notice">
          <strong>${esc(t('onboarding.fork_notice', { repo: o.fork.repo || '' }))}</strong>
          ${failed}
          <div class="wizard-actions"><button type="button" class="btn primary" data-act="fork-create" data-testid="wizard-create-fork"${off}>${esc(t('onboarding.fork_create'))}</button>
            <button type="button" class="btn" data-act="work-locally" data-testid="wizard-work-locally"${off}>${esc(t('onboarding.fork_work_locally'))}</button></div>
        </div>`;
    }

    // #79: the clone can't push (the engine's pushCheck failed): wizard-push-notice says why and what to run, with
    // wizard-push-fix running the platform CLI's setup-git when the check named one; shown before Finish
    function pushNotice(o) {
      const check = o?.pushCheck;
      if (!check || check.ok !== false) return '';
      const command = check.setupGit?.command || '';
      const off = cur().busy || check.status === 'fixing' ? ' disabled' : '';
      // #198: Switch to SSH when origin can't push but its SSH URL can (the engine's pushCheck.switchToSsh)
      const ssh = check.switchToSsh?.url
        ? `<button type="button" class="btn${command ? '' : ' primary'}" data-act="push-switch-ssh" data-testid="wizard-push-switch-ssh" title="${esc(check.switchToSsh.url)}"${off}>${esc(t('onboarding.push_switch_ssh'))}</button>`
        : '';
      const fix = command || ssh
        ? `<div class="wizard-actions">${command ? `<button type="button" class="btn primary" data-act="push-fix" data-testid="wizard-push-fix"${off}>${esc(t('onboarding.push_fix', { command }))}</button>` : ''}${ssh}</div>`
        : '';
      return `<div class="wizard-alert warn" data-testid="wizard-push-notice" role="alert">
          <strong>${esc(t('onboarding.push_notice'))}</strong>
          <p class="small">${esc(check.fixKey ? I18n.translated(check.fixKey, check.fix || '', check.fixParams || {}) : check.fix || '')}</p>
          ${check.reason ? `<p class="mono muted small text-cut" title="${esc(check.reason)}">${esc(check.reason)}</p>` : ''}
          ${fix}
        </div>`;
    }

    // #198: wizard-clone-transport, the transport the clone used and why (the engine's onboarding.transport:
    // { kind: 'ssh' | 'https', reason, reasonKey?, reasonParams? }, the reason in the interface language when it has
    // its catalog key); nothing while unknown (a local path, a clone made before #198)
    function cloneTransport(o) {
      const kind = o?.transport?.kind;
      if (!['ssh', 'https'].includes(kind)) return '';
      const { reasonKey, reasonParams } = o.transport;
      const reason = reasonKey ? I18n.translated(reasonKey, o.transport.reason || '', reasonParams || {}) : o.transport.reason || '';
      return `<p class="muted small text-cut" data-testid="wizard-clone-transport" data-transport="${esc(kind)}" title="${esc(reason)}">${esc(t(`onboarding.clone_transport_${kind}`, { reason }))}</p>`;
    }

    // #738: the fork choice of a repository the owner can't push to (made or reused: fork, declined: local), or null
    const forkWay = () => {
      const fork = cur().onboarding?.fork;
      if (['created', 'reused'].includes(fork?.status)) return 'fork';
      if (fork?.status === 'declined') return 'local';
      return null;
    };
    // #315: the modes the repository declares (.craftorio/project.yaml kinds.<kind>.mode, api.projectManifest's
    // kinds.<kind>.inputs.mode) for the feature and fix rows; none under a fork choice (it wins) or from a manifest
    // voided by its errors (its kinds are ignored)
    const declaredModes = () => {
      const manifest = cur().manifest;
      if (forkWay() || !manifest || manifest.errors?.length) return {};
      const modeOf = (kind) => manifest.kinds?.[kind]?.inputs?.mode;
      return Object.fromEntries(['feature', 'fix'].filter((k) => M.PROFILE.mode.includes(modeOf(k))).map((k) => [k, modeOf(k)]));
    };
    // #738: the way of working (Local / Remote / Fork + PR): the fork choice, else (#315, the owner's decision: what
    // the repository declares wins over the git history's guess) the manifest's mode (feature's, else fix's), else the
    // profile's mode; null while unknown. wayFrom(): where it came from ('manifest' or '')
    const wayFrom = () => (!forkWay() && Object.keys(declaredModes()).length ? 'manifest' : '');
    const wayOf = () => {
      const declared = declaredModes();
      return forkWay() || declared.feature || declared.fix || profileOf()?.mode || null;
    };

    // #738: wizard-way-of-working, the mode's label as a badge (Local adds "no pull request"), shown in the
    // analyzed and manual states (Define manually keeps the fork choice); #315: wizard-way-source "from
    // .craftorio/project.yaml" when the mode came from the manifest
    function wayOfWorking() {
      const mode = wayOf();
      if (!mode) return '';
      const label = [t(`onboarding.profile_mode_${mode}`), mode === 'local' ? t('onboarding.way_no_pull_request') : ''].filter(Boolean).join(' · ');
      const source = wayFrom() === 'manifest' ? ` <span class="muted" data-testid="wizard-way-source">${esc(t('onboarding.way_from_manifest'))}</span>` : '';
      return `<p class="small wizard-way-of-working"><span class="muted">${esc(t('onboarding.way_of_working'))}</span>
          <span class="badge" data-testid="wizard-way-of-working" data-mode="${esc(mode)}">${esc(label)}</span>${source}</p>`;
    }

    // #315: wizard-manifest-errors, a manifest voided by its errors (its workflows, default and kinds ignored), with
    // the text of the project's Workflows screen (projects.workflows_manifest_errors)
    function manifestErrors() {
      const errors = cur().manifest?.errors;
      if (!Array.isArray(errors) || !errors.length) return '';
      return `<p class="error small" data-testid="wizard-manifest-errors">${esc(t('projects.workflows_manifest_errors', { errors: errors.join('; ') }))}</p>`;
    }

    // one row per suggested workflow (feature, fix, release) and the CI row, each with why the profile
    // suggests it and its selector on the profile's pick (#630); the owner's pick stays (cur.workflows)
    // #286: a profile without a release pick starts the release row on the flow read from the repository
    // (cur.releaseProcess, releases:analysis), still editable
    const workflowChoices = () => {
      const detected = cur().releaseProcess?.flow;
      const seed = !profileOf()?.release && M.CHOICES.release[detected];
      // #315: the feature and fix rows start on the mode their kind declares in the manifest
      const suggestions = M.suggestWorkflows(profileOf(), { modes: declaredModes() }).suggestions.map((s) => (seed && s.id === 'release' ? { ...s, value: detected } : s));
      return [...suggestions, M.ciChoice(profileOf())];
    };

    // #286: wizard-release-process, the release process read from the repository (its tags, CI files,
    // changesets…): the detected flow's label and its pieces (M.releaseProcessLines: CI, versioning, changelog,
    // who tags, signing), cut with the whole line on hover
    function releaseSection() {
      const found = cur().releaseProcess;
      if (!found?.flow) return '';
      const lines = M.releaseProcessLines(found);
      const pieces = lines.pieces.map(([k, parts]) => `${t(k)}: ${parts.map((v) => (typeof v === 'string' ? v : t(v.key))).join(' · ')}`);
      return `<section class="card wizard-release-process" data-testid="wizard-release-process">
          <p class="small"><span class="muted">${esc(t('onboarding.release_process_title'))}</span> <span class="badge" data-flow="${esc(found.flow)}">${esc(t(lines.flow))}</span></p>
          <p class="muted small text-cut" title="${esc(pieces.join(' · '))}">${pieces.map((s) => esc(s)).join(' · ')}</p>
        </section>`;
    }

    // #142: the repository's own workflows (.craftorio/workflows, cur.repoWorkflows read by loadManifest): the real
    // workflow entries only (M.repoWorkflowEntries: not the manifest's error entry), named by their file
    const repoEntries = () => M.repoWorkflowEntries(cur().repoWorkflows);
    const bareName = M.repoWorkflowName;
    // #142: an entry's acceptance badge (Accepted / Needs review), step 3's rows and the review's share it
    const repoAccepted = (entry) => !window.refusedUntilAccepted?.(entry);
    const repoBadge = (entry) => `<span class="badge${repoAccepted(entry) ? '' : ' warn'}">${esc(t(repoAccepted(entry) ? 'onboarding.repo_workflow_accepted' : 'onboarding.repo_workflow_needs_review'))}</span>`;
    // #142: the app's workflow choice is asked only without repository workflows, or with "Also use the app's workflows"
    const askApp = () => !repoEntries().length || !!cur().alsoApp;

    // #142: wizard-repo-workflows, the repository's workflows as the project's: one row each with its acceptance
    // (Review and accept on one not accepted: Workflows › Definitions at its file, data-act="review-accept"), then
    // the "Also use the app's workflows" checkbox (off by default)
    function repoSection() {
      const row = (entry) => {
        const accepted = repoAccepted(entry);
        const action = accepted ? ''
          : `<button type="button" class="btn sm" data-act="review-accept" data-file="${esc(entry.file)}">${esc(t('onboarding.review_and_accept'))}</button>`;
        return `<li class="card wizard-workflow wizard-repo-workflow fit-box" data-testid="wizard-repo-workflow" data-file="${esc(entry.file)}" data-accepted="${accepted}">
            <strong class="mono text-cut" title="${esc(entry.file)}">${esc(bareName(entry))}</strong>
            ${repoBadge(entry)}${action}
          </li>`;
      };
      return `<section class="wizard-repo-workflows" data-testid="wizard-repo-workflows">
          <h3 class="wizard-question-title">${esc(t('onboarding.repo_workflows_title'))}</h3>
          <ul class="wizard-workflows">${repoEntries().map(row).join('')}</ul>
          <label class="small wizard-also-app"><input type="checkbox" id="wizard-also-app-workflows" data-testid="wizard-also-app-workflows" data-act="also-app-workflows"${cur().alsoApp ? ' checked' : ''}> ${esc(t('onboarding.repo_workflows_also_app'))}</label>
        </section>`;
    }

    // #142: step 3's clicks of its own: the "Also use the app's workflows" checkbox
    function onClick(act) {
      // #291: Restore defaults of the issue types' grid
      if (types.onClick(act)) { renderSoon(); return true; }
      if (act !== 'also-app-workflows') return false;
      cur().alsoApp = !cur().alsoApp;
      renderSoon();
      return true;
    }

    // #729: step 3's picks as the project's workflows: feature, fix and release with their variant (the
    // owner's pick, else the profile's suggestion), the CI pick on release; #142: the repository's own first,
    // the app's only with "Also use the app's workflows"
    function pickedWorkflows() {
      const repo = repoEntries().map((e) => ({ name: bareName(e), origin: 'repository', category: e.category || 'build' }));
      return askApp() ? [...repo, ...appWorkflows()] : repo;
    }
    function appWorkflows() {
      const all = workflowChoices();
      const pick = (kind) => cur().workflows?.[kind] || all.find((x) => x.id === kind)?.value || '';
      // the category from the installed workflow's YAML (the app's state.workflows) when known, 'build' else
      const installed = (typeof state !== 'undefined' && Array.isArray(state.workflows)) ? state.workflows : [];
      const categoryOf = (name) => installed.find((w) => String(w.file || '').replace(/^.*[\\/]/, '').replace(/\.ya?ml$/, '') === name)?.category || 'build';
      return ['feature', 'fix', 'release'].map((name) => ({
        name, origin: 'bundled', category: categoryOf(name), variant: pick(name), ...(name === 'release' && pick('ci') ? { ci: pick('ci') } : {}),
      }));
    }

    // the column's state: a new project's (#632) profile is its three answers, so its rows show at once
    // #74: git's profile waiting for an analysis nobody asked for (a restart before its Oracle turn ended) is a choice again
    const unasked = () => cur().workflowsMode === 'analyze' && !cur().busy && cur().onboarding?.status === 'ready'
      && jobOf('profile').status === 'waiting' && !!jobOf('profile').profile;
    const columnMode = () => (unasked() ? undefined : cur().workflowsMode || (cur().model.source === 'new' ? 'analyze' : undefined));
    // #142: 'repository' while the repository's workflows stand alone (nothing of the app's asked)
    const columnState = () => (askApp() ? M.workflowsColumnState({ mode: columnMode(), profileJob: { ...jobOf('profile'), profile: profileOf() } }) : 'repository');

    // one of the two ways in (Analyze the repository / Define manually): a card with its hint, or a plain
    // button (`inline`, beside Retry); #851: Analyze the repository is the recommended one
    const choiceCost = (id, inline) => {
      const cost = id === 'analyze' && !inline ? costHint() : '';
      return cost ? `<span class="muted small" data-testid="wizard-workflows-choice-cost">${esc(cost)}</span>` : '';
    };
    // a card's icon (16px strokes, as the create step's tiles): a magnifier for Analyze, sliders for Define manually
    const CHOICE_ICON = { analyze: 'search', manual: 'sliders' };
    const choiceIcon = (id) => `<span class="wizard-tile-icon" aria-hidden="true">${window.Icons.icon(CHOICE_ICON[id])}</span>`;
    const choiceButton = (id, inline = false) => `<button type="button" class="${inline ? 'btn' : 'card wizard-workflows-choice'}" data-act="workflows-${id}" data-testid="wizard-workflows-choice-${id}">
        ${inline ? '' : choiceIcon(id)}<strong>${esc(t(`onboarding.workflows_choice_${id}`))}${id === 'analyze' ? recommended() : ''}</strong>${inline ? '' : `<span class="muted small">${esc(t(`onboarding.workflows_choice_${id}_hint`))}</span>`}${choiceCost(id, inline)}</button>`;
    // #127: the arrow back to the two ways in, on the rows (manual, analyzed); a new project never shows the
    // two choices (columnMode), so it has none
    const backArrow = () => {
      if (cur().model.source === 'new' || !['manual', 'analyzed'].includes(columnState())) return '';
      const label = esc(t('onboarding.workflows_back'));
      return `<button type="button" class="btn ghost wizard-workflows-back" data-act="workflows-choose" data-testid="wizard-workflows-back" aria-label="${label}" title="${label}">${window.Icons.icon('arrow-left')}</button>`;
    };

    // by its state: the two choices first; then the rows, dimmed under a loading notice while the profile
    // job runs, with the profile's reasons once it is done, without reasons when defined by hand; a failed
    // profile job gives its reason, Retry and Define manually
    function workflowsColumn() {
      const name = cur().model.name;
      const at = columnState();
      if (at === 'repository') return repoColumn();
      const all = workflowChoices();
      const busy = at === 'analyzing';
      const select = (kind, choices, value) => {
        const attrs = `data-testid="wizard-workflow-select" data-workflow-kind="${esc(kind)}" aria-label="${esc(t(`onboarding.workflow_${kind}`))}"${busy ? ' disabled' : ''}`;
        return window.Select.markup(attrs, choices.map((c) => [c.value, textOf(c.label)]), value);
      };
      // a row's choices as tiles (an icon, the label's first part as the title, the rest as its line), the picked
      // one aria-pressed; a click picks it (data-act="workflow-pick"). The row's select stays for assistive tech and
      // the tests, not shown. The tiles are the shared ones (packages/ui-kit/workflow-tiles.js, #267: the project
      // settings' Workflows rows draw them too)
      const tiles = (kind, choices, value) => window.WorkflowTiles.tiles({
        kind, value, label: t(`onboarding.workflow_${kind}`), act: 'data-act="workflow-pick"', testid: 'wizard-workflow-tile', disabled: busy,
        choices: choices.map((c) => ({ value: c.value, label: textOf(c.label) })),
      });
      const row = (kind) => {
        const s = all.find((x) => x.id === kind);
        // #726: "Why:" its own highlighted label, the reason after it in the interface's language
        const reason = at === 'analyzed'
          ? `<p class="muted small wizard-workflow-reason" data-testid="wizard-workflow-reason"><strong class="wizard-workflow-why" data-testid="wizard-workflow-why">${esc(t('onboarding.workflow_why_label'))}</strong> ${esc(textOf(s.reason))}</p>` : '';
        return `<li class="card wizard-workflow" data-testid="wizard-workflow" data-kind="${esc(kind)}">
          <label class="wizard-workflow-head"><strong>${esc(t(`onboarding.workflow_${kind}`))}</strong>
            ${select(kind, s.choices, cur().workflows?.[kind] || s.value)}</label>
          ${tiles(kind, s.choices, cur().workflows?.[kind] || s.value)}
          ${reason}
        </li>`;
      };
      // #790: the manifest's default, among the manifest's workflows
      const defaultRow = () => {
        const manifest = cur().manifest;
        const bare = (s) => String(s || '').replace(/\.ya?ml$/i, '');
        if (!manifest?.default) return '';
        const picked = bare(effectiveDefault());
        const names = [...new Set([picked, bare(manifest.default), ...(manifest.workflows || []).map((w) => bare(w?.name))].filter(Boolean))];
        const attrs = `data-testid="wizard-workflow-select" data-workflow-kind="default" aria-label="${esc(t('onboarding.workflow_default'))}"${busy ? ' disabled' : ''}`;
        return `<li class="card wizard-workflow" data-testid="wizard-workflow" data-kind="default">
          <label class="wizard-workflow-head"><strong>${esc(t('onboarding.workflow_default'))}</strong>
            ${window.Select.markup(attrs, names.map((n) => [n, n]), picked)}</label>
          ${awaitingNotice('row') || `<p class="muted small wizard-workflow-reason">${esc(t('onboarding.workflow_default_hint'))}</p>`}
        </li>`;
      };
      const head = `<h3 class="sr-only">${esc(t('onboarding.workflows_title'))}</h3>
        <p class="${at === 'choose' ? 'wizard-question-title' : 'muted'}">${esc(t(at === 'choose' ? 'onboarding.workflows_choose_line' : at === 'manual' ? 'onboarding.workflows_line_manual' : suggestionsKey(), { name }))}</p>`;
      let body;
      // the acceptance notice closes the column; with the rows it scrolls with them (only the rows' area scrolls)
      let notice = awaitingNotice();
      // the two ways in stand alone: the default's acceptance is said with the rows
      if (at === 'choose') { body = `<div class="wizard-workflows-choices">${choiceButton('analyze')}${choiceButton('manual')}</div>`; notice = ''; }
      else if (at === 'failed') {
        const job = jobOf('profile');
        // Retry: the engine's retry runs a failed profile job again, and one done without a valid profile
        const why = job.status === 'failed' ? jobReason(job) : t('onboarding.workflows_no_profile');
        const retry = { label: t('onboarding.retry'), attrs: 'data-act="retry" data-testid="wizard-workflows-retry"' };
        body = `<div class="wizard-alert error" data-testid="wizard-workflows-failed">
            <strong>${esc(t('onboarding.workflows_failed'))}</strong>
            <div title="${esc(job.error || '')}">${window.ActivityLine.html({ state: 'failed', reason: why, retry })}</div>
            <div class="wizard-actions">${choiceButton('manual', true)}</div>
          </div>`;
      } else {
        const list = `<ul class="wizard-workflows" data-testid="wizard-workflows-rows"${busy ? ' aria-busy="true" aria-disabled="true" inert' : ''}>${defaultRow()}${WORKFLOW_KINDS.map(row).join('')}</ul>`;
        // #140: the overlay only covers the rows while they wait; what runs is said by the analysis terminal
        const overlay = busy ? `<div class="wizard-workflows-analyzing" data-testid="wizard-workflows-analyzing" role="status"></div>` : '';
        // Define manually keeps Analyze the repository on offer
        const analyze = at === 'manual' ? `<div class="wizard-workflows-choices compact">${choiceButton('analyze')}</div>` : '';
        body = `${busy ? '' : wayOfWorking() + releaseSection()}<div class="wizard-workflows-scroll"><div class="wizard-workflows-stage">${list}${overlay}</div>${types.gridHtml(busy)}${notice && !cur().manifest?.default ? awaitingNotice('short') : ''}</div>${analyze}`;
        notice = '';
      }
      // #142: the repository's workflows lead; the app's choice follows only with "Also use the app's workflows"
      const repo = repoEntries().length ? repoSection() : '';
      return `<div class="wizard-column wizard-workflows-column" data-testid="wizard-workflows-column" data-state="${at}">${repo}${head}${manifestErrors()}${body}${notice}
        <p class="muted small">${esc(t('onboarding.workflows_more'))}</p></div>`;
    }

    // #142: the repository's workflows alone (nothing of the app's asked): the way of working, then the section
    function repoColumn() {
      return `<div class="wizard-column wizard-workflows-column" data-testid="wizard-workflows-column" data-state="repository">
          <h3 class="sr-only">${esc(t('onboarding.workflows_title'))}</h3>${manifestErrors()}${wayOfWorking()}${repoSection()}</div>`;
    }

    // #40: the project's default (the Default row's pick, the manifest's, the record's) when it is one of the
    // repository's entries whose run is refused until accepted (cur.repoWorkflows, read by loadManifest;
    // defaultAwaitingAcceptance, workflows-acceptance.js) → { name, entry }, else null
    function awaitingDefault() {
      const bare = (s) => String(s || '').replace(/\.ya?ml$/i, '');
      const name = bare(effectiveDefault()) || bare(recordOf(cur().projectId)?.defaultWorkflow);
      const entry = name ? window.defaultAwaitingAcceptance?.(name, cur().repoWorkflows) : null;
      return entry ? { name, entry } : null;
    }

    // #40: step 3 and the review say that default must be reviewed and accepted before it runs (Workflows ›
    // Definitions at its file, data-act="review-accept"); acceptance stays the owner's click there
    // `where` 'row': inside the Default row, in its hint's place (one short sentence and the button); 'short': under
    // the rows when the repository's manifest gives no Default row; else the whole sentence (the review)
    function awaitingNotice(where = '') {
      const found = awaitingDefault();
      if (!found) return '';
      if (where === 'row') {
        return `<p class="small wizard-default-awaiting" data-testid="wizard-default-awaiting-acceptance"><span>${esc(t('onboarding.default_awaiting_inline'))}</span>
            <button type="button" class="btn sm" data-act="review-accept" data-file="${esc(found.entry.file)}" data-testid="wizard-default-review-accept">${esc(t('onboarding.review_and_accept'))}</button></p>`;
      }
      const key = where === 'short' ? 'onboarding.default_awaiting_short' : 'onboarding.default_awaiting_acceptance';
      return `<div class="wizard-alert warn" data-testid="wizard-default-awaiting-acceptance">
          <span>${esc(t(key, { name: found.name }))}</span>
          <div class="wizard-actions"><button type="button" class="btn sm" data-act="review-accept" data-file="${esc(found.entry.file)}" data-testid="wizard-default-review-accept">${esc(t('onboarding.review_and_accept'))}</button></div>
        </div>`;
    }

    // #735: the review's project kind, confirmed by the owner (empty: the engine detects it from the
    // files, projectFacts); a backend gets no UI step. wizard-kind-select, cur().kind
    // #781: it opens on the kind the analysis found (profile.kind), marked wizard-kind-detected until the owner
    // changes it; "Detect from the files" stays only while no kind is known. Not changed, no kind is sent (#735)
    // #57: a new project's kind is the one answered at the create step (its profile), already saved: no mark;
    // a resumed wizard has no answers' profile, so the saved project's kind is read; an import whose analysis was
    // skipped (analyzeLater) knows no kind yet, so it keeps "Detect from the files" picked
    function kindField() {
      const labels = M.KIND_LABELS || {};
      const isNew = cur().model.source === 'new';
      const skipped = !isNew && cur().model.analyzeLater;
      const found = isNew ? profileOf()?.kind || recordOf(cur().projectId)?.kind : skipped ? '' : profileOf()?.kind;
      const detected = labels[found] ? found : '';
      const value = cur().kind || detected;
      const kinds = [...(detected ? [] : [['', t('onboarding.kind_detect')]]), ...Object.entries(labels).map(([v, key]) => [v, t(key)])];
      const attrs = `data-testid="wizard-kind-select" aria-label="${esc(t('ways_of_working.f_kind'))}"`;
      const control = window.Select.markup(attrs, kinds, value);
      // the kinds as tiles (an icon, the name, one line), the picked one aria-pressed; the select stays for
      // assistive tech and the tests, not shown. "Detect from the files" spans the row while no kind is known
      const KIND_ICON = { '': 'search', docs: 'document' };
      const tile = ([v, label]) => {
        const key = `onboarding.tile_kind_${String(v).replace(/[^a-z0-9]+/gi, '_')}`;
        return `<button type="button" class="wizard-workflow-tile${v ? '' : ' wide'}" title="${esc(label)}" data-act="pick-kind" data-value="${esc(v)}" data-testid="wizard-kind-tile" aria-pressed="${v === value}">
          <span class="wizard-tile-icon" aria-hidden="true">${window.Icons.icon(KIND_ICON[v] ?? icons?.()?.kind?.[v] ?? '')}</span>
          <span class="wizard-tile-title">${esc(v ? t(key) : label)}</span>${v ? `<span class="wizard-tile-text">${esc(t(`${key}_text`))}</span>` : ''}</button>`;
      };
      const tiles = `<div class="wizard-kind-tiles" role="group" aria-label="${esc(t('ways_of_working.f_kind'))}">${kinds.map(tile).join('')}</div>`;
      const mark = detected && !cur().kind && cur().model.source !== 'new' ? `<span class="small muted" data-testid="wizard-kind-detected">${esc(t('onboarding.kind_detected', { kind: t(labels[detected]) }))}</span>` : '';
      return `<div class="field wizard-kind-field"><span class="wizard-question-title">${esc(t('ways_of_working.f_kind'))}${mark ? ' ' : ''}${mark}</span><span class="wizard-kind-select">${control}</span>${tiles}${mark ? '' : detectResult(labels)}</div>`;
    }

    // #122: "Detect from the files" picked (cur().detect, set by the wizard's pickKind): reading, then the kind the
    // files say (projects:inputHints' detectedKind, the Project page's rule), none (null) or unreadable ('')
    function detectResult(labels) {
      const d = cur().detect;
      if (!d || cur().kind) return '';
      const text = d.loading ? t('onboarding.kind_detect_reading')
        : labels[d.kind] ? t('onboarding.kind_detected', { kind: t(labels[d.kind]) })
          : t(d.kind === null ? 'onboarding.kind_detect_nothing' : 'onboarding.kind_detect_unreadable');
      return `<span class="small muted" data-testid="wizard-kind-detect-result" role="status">${esc(text)}</span>`;
    }

    const recordOf = (pid) => (typeof state === 'object' && state?.projects?.find?.((p) => p.id === pid)) || null;

    // #790: the repository's workflows manifest (api.projectManifest: the clone's folder once the record has it,
    // else the URL), for step 3's Default row and Finish's default; read again when the folder becomes known
    // #76: a new project with no repository has nothing to read until then (projects:manifest refuses an empty target)
    function loadManifest() {
      const pid = cur().projectId;
      if (!pid || typeof api.projectManifest !== 'function') return;
      const folder = recordOf(pid)?.folder || '';
      const url = String(cur().model.repository || '').trim();
      if (!folder && !url) return;
      const target = folder ? { folder } : { url };
      const key = JSON.stringify(target);
      if (cur().manifestFor === key) return;
      cur().manifestFor = key;
      const current = () => cur()?.projectId === pid && cur().manifestFor === key;
      Promise.resolve(api.projectManifest(target)).then((m) => {
        if (!current()) return;
        cur().manifest = m && typeof m === 'object' ? m : null;
        renderSoon();
      }).catch(() => { if (current()) cur().manifest = null; });
      // #40: the repository's own workflow entries (awaitingDefault finds the default's among them)
      Promise.resolve().then(() => api.listWorkflows({ projectId: pid, repositoryOnly: true })).then((list) => {
        if (!current()) return;
        cur().repoWorkflows = Array.isArray(list) ? list : [];
        renderSoon();
      }).catch(() => { if (current()) cur().repoWorkflows = []; });
      // #286: the release process read from the clone's files (read-only, offline): wizard-release-process and
      // the release row's starting flow
      if (!folder || typeof api.releaseAnalysis !== 'function') return;
      Promise.resolve().then(() => api.releaseAnalysis(pid)).then((found) => {
        if (!current()) return;
        cur().releaseProcess = found && typeof found === 'object' ? found : null;
        renderSoon();
      }).catch(() => { if (current()) cur().releaseProcess = null; });
    }

    // #790: the default Finish saves: the owner's pick in the Default row, else the repository manifest's
    // `default`, else what the clone saved on the record (its manifest's default), else the first build
    // workflow; #791: the Feature and Fix picks stay in `workflows` with their variant
    // (projects.workflowForKind resolves them), a clone's manifest map stays on the record untouched
    // #142: a repository with workflows of its own gives its default for step 3's way of working: the one of that
    // way of working (the local hero in local, the remote hero in Remote PR) before the manifest's `default` (the
    // owner's decision: the default follows step 3), else the manifest's, else the repository's first
    // #142: the one default step 3 shows (the Default row's selected value), #40's notice speaks of and Finish saves:
    // the owner's pick, else the repository's workflow of step 3's way of working, else the manifest's `default`
    const effectiveDefault = () => cur().workflows?.default || M.repoModeWorkflow(repoEntries(), wayOf()) || cur().manifest?.default || '';
    function pickedDefault(workflows) {
      return effectiveDefault() || M.repoDefaultWorkflow(repoEntries(), wayOf())
        || recordOf(cur().projectId)?.defaultWorkflow || DefaultWorkflow.firstBuild(workflows) || 'feature';
    }

    return {
      askApp,
      awaitingNotice,
      backArrow,
      // #100: the workflows are defined once their rows show (by hand, or the analysis asked for); #142: a
      // repository's own workflows are defined already
      defined: () => repoEntries().length > 0 ||!['choose', 'failed'].includes(columnState()),
      state: () => columnState(),
      cliWarning,
      cloneTransport,
      forkNotice,
      forkPending,
      jobReason,
      loadManifest,
      onClick,
      // #291: a type's select changed (true: handled, render) and the types' workflows Finish saves
      onTypeInput: types.onInput,
      pickedDefault,
      typesPatch: types.patch,
      kindField,
      pickedWorkflows,
      profileOf,
      profileSourceKey,
      pushNotice,
      recommended,
      repoAccepted,
      repoBadge,
      repoEntries,
      repoName: bareName,
      sourceKey,
      textOf,
      workflowChoices,
      workflowsColumn,
    };
  };
}());
