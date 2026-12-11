/* global api */
// @ts-check
// The new-project wizard (#641, onboarding step 4 of craftorio-docs intents/2026-10-31-first-project-onboarding/plan.md; spec
// R1-R3, R5): a modal over the page with the steps of OnboardingModel (packages/shared/onboarding-model.js),
// and the onboarding's progress tray. window.ProjectWizard = { open(), close() } opens it: Projects › New project
// (projects.js) and the Setup's First project step (#643, packages/ui-kit/setup.js); #741: open({ projectId }) (a
// card's Continue) resumes that project's onboarding at its saved step, Finish marks it finished, and the step and
// picks are saved at each change (project-wizard-resume.js); creating a project is the wizard only.
// - #project-wizard (data-testid="project-wizard", role="dialog"), laid out as the spec's mockups (#669,
//   craftorio-docs intents/2026-10-31-first-project-onboarding/images/mock-1, -2, -4, -6.jpg): the numbered pills over a divider
//   (wizard-steps, one wizard-step-pill data-step="<id>" per step reading "<n> <label>", the current one
//   aria-current="step", the done ones a check), the step with its own heading (#project-wizard-title), and
//   the footer over a divider (wizard-footer). The steps: start ("Add a project": wizard-source-import, selected
//   when the wizard opens, and wizard-source-new (#632: Create new project, below), each with its
//   wizard-card-icon and three points; wizard-other-sources with wizard-source-git-url, step 2's URL field,
//   and wizard-source-folder, api.pickFolder() then step 2 with the folder's file:// URL and #98 wizard-folder-state
//   data-state, project-wizard-folder.js: any folder, a plain one gets a new repository from a copy), repository (the
//   GitHub / GitLab toggle #wizard-provider read from the URL, the gh / glab badges wizard-cli-account
//   data-cli (api.onboardingAccounts when the wizard opens; the import's own check once the engine answered),
//   #wizard-repo with the signed-in account's repositories under it (wizard-repo-list, api.onboardingRepos:
//   one wizard-repo-option data-repo="owner/repo" each, a click fills the URL and the name), #wizard-name
//   (#739: it follows the URL, OnboardingModel.displayNameFromUrl, typed or picked, until the owner types a
//   name; cleared, it follows again), wizard-clone-into (the clone's folder, OnboardingModel.repoNameFromUrl);
//   #743: once Next is pressed, the access check and the clone are one wait in place: wizard-next shows
//   wizard-spinner and "Cloning <name>…" (disabled only while onboarding:start is in flight, #641), the fields read-only, no status card, then the analysis
//   step at once), analysis (wizard-analysis data-state = the workflows' state, one screen each: choose, the two cards
//   wizard-workflows-choice-analyze / -manual; analyzing, the progress in wizard-cost (wizard-progress, the jobs with
//   wizard-job-paid on one that will call a model, wizard-cost-total, data-part="profile" | "projectMap", #74,
//   project-wizard-costs.js; a failed job reads its reason wizard-job-error-<id> with wizard-job-retry-<id>,
//   api.retryOnboarding) and #140 the analysis terminal under the jobs (project-wizard-terminal.js); analyzed / manual, the workflows on
//   the whole width (wizard-workflows-column, #725, project-wizard-workflows.js: each row's choices as
//   wizard-workflow-tile) over the work model (project-wizard-work-model.js); wizard-clone-progress in the footer
//   (data-status = the clone job's status, wizard-spinner while it runs))
//   and review (#642, spec R10; project-wizard-review.js):
//   wizard-review with the project's block wizard-review-project (#781: wizard-review-languages, #852 its loading / failed
//   placeholder; #850: a new project's "How it is worked on" is its step 2 answer, no "analyses were skipped" line), wizard-review-city (Open the
//   city: Finish, then the project's City tab) / -findings / -backlog, each data-state="ready" | "pending" (its analysis still running: words
//   say so, #852 and wizard-review-running, spinner + "running", beside the card's action) | "failed" | "skipped" (its analysis answered without
//   a result) | "later" (the analyses were skipped), #730: one wizard-review-finding data-finding="<index>" per report
//   finding with wizard-review-create-issue / -prioritize, then its link wizard-review-finding-issue, #74 wizard-review-costs (what each analysis cost and the total), and the idea field
//   wizard-review-idea (an answer arriving while it has the focus renders at its blur). Navigation in the
//   footer: wizard-cancel (step 1: closes, nothing imported) or wizard-back, then wizard-next (step 3:
//   "Continue"; #100: disabled until the workflows are defined, by hand or by the analysis, and it starts nothing) or, on the review,
//   wizard-finish (never disabled, never waits): it closes the wizard on the project's page with its Next steps
//   card (openProject with nextSteps, project.js; #846: never the Start drawer), then sends the idea to the Inbox (no finding is filed without its own click, #730); an analysis still running at Finish shows a toast when it ends. wizard-close (×, Esc too) sits beside the pills.
// - #632 Create new project (mock-3, spec R4): its repository step is two columns: the name wizard-new-name,
//   the radios wizard-new-starts value="readme" (default) | "empty", the box wizard-new-remote (unchecked,
//   disabled while api.onboardingAccounts reports no gh / glab signed in) with its platform wizard-new-remote-provider and the hint wizard-new-remote-hint (<account>/<slug>), #25/#35 wizard-no-remote-hint (without a repository the issues live in a local backlog), the folder line
//   wizard-new-folder (#99, project-wizard-new-folder.js: <workspace>/repos/<slug> like an import, wizard-new-folder-taken
//   and Next off when a clone holds it; #108 <slug>-2… when a project holds the slug), #108 wizard-name-required (the line under an empty name, the field's aria-describedby); then the questions
//   wizard-question data-question="mode" | "ci" | "release" | "kind" (#57: frontend / full-stack / backend,
//   saved as the project's kind) with their wizard-chip buttons (aria-pressed on the
//   pick, OnboardingModel.CREATE_ANSWERS / CREATE_DEFAULTS). Next (api.createOnboarding) creates it, ready at
//   once: step 3 ("Workflows") without the clone; a private repository not made shows wizard-remote-warning.
// - #304 where the documents live (wizard-docs, data-question="docs"), on both repository steps: project-wizard-docs.js; Finish saves `docs` (#475 its default by source).
// - errors: wizard-error data-error="no-access" | "clone-failed" with the engine's reason and Retry
//   (api.retryOnboarding); no-access also offers Edit the URL (wizard-edit-repo: the fields open again for a new
//   import, the failed one stays in the tray); #107: an import refused before anything was made (no projectId)
//   shows its cause (repo-not-found | repo-no-access | not-a-git-repo) on the repository step, Edit the URL and Retry
//   start it again, typing clears it; the gh / glab warning wizard-cli-warning data-error="cli-missing" |
//   "cli-signed-out" (the import goes on) with Open Setup, on the repository and the analysis steps. #740: Open
//   Setup and Sign in open Settings › Agents & CLIs, the wizard hidden meanwhile (project-wizard-cli.js).
// - the provider (its label, its CLI) is the adapter of window.Platforms.platformOfRepoUrl, the engine's rule too;
//   amounts go through I18n.formatCost (the interface's language). Tab stays in the dialog; close() gives the focus back to what opened it.
// - #onboarding-tray (project-wizard-tray.js) follows onboarding:changed (api.onOnboardingChanged, subscribed when the script loads); #724: hidden while the wizard is open, the wizard shows the progress itself.
// - #732: onboarding:changed also reads api.listProjects again into state.projects (a new project, a status change such as the clone done), so the screens reading the cached list see the project and its folder.
// Channels: onboarding:start / create / analyze / retry (packages/engine/service/channels/onboarding.js),
// architecture:estimate and seeds:estimate (what the analyses may cost), and for the review architecture:city / facts / report,
// architecture:createIssue (never runNow), the backlog and api.createDiscoveryCard (an Inbox idea).
// #606: open() opens the new import (project-import.js) instead when its switch is on (ProjectImport.enabled(); open({ classic: true }) never), which uses fork and tray.
// window.ProjectWizard = { analyzing(projectId), close, fork, open, tray }: #846 analyzing is true while that project's onboarding clones or analyses it (ACTIVE, from onboarding:changed); the Start drawer then refuses analyze-project.
// Uses app.js globals (esc, t, showToast, errMsg), window.Actions and window.ProjectWizardCli.

(function () {
  const M = window.OnboardingModel;
  const { CLONED, ONBOARDING_JOBS: JOBS } = M; // the statuses past the clone (the repository step goes on), the jobs
  const PAID = ['projectMap'];
  // mock-2's toggle: the registry's platforms with a CLI (#351: no platform literal outside the adapters)
  const providers = () => (window.Platforms?.PLATFORMS || []).filter((p) => p.cli).map((p) => p.id);
  const svg = (name) => window.Icons.icon(name); // #503: the kit's icons
  const ACTIVE = ['cloning', 'analyzing'];

  let root = null;
  // { model: OnboardingModel state, projectId, onboarding: the engine's state, estimate, profileEstimate, busy, provider (the
  // toggle's pick while the URL names none), and the
  // review's: review { backlog, city, facts, report } (undefined: not read yet), reading, filing (the finding
  // whose issue is being filed), idea }
  let cur = null;
  const freshReview = () => ({ review: {}, reading: new Set(), filing: null, idea: '', interview: null, backlogProgress: null, backlogError: null, detect: null });
  let opener = null; // the element that had the focus when the wizard opened
  const names = new Map(); // projectId → the name typed in the wizard (the event carries no name)
  const states = new Map(); // projectId → the engine's last state, in arrival order
  const finished = new Set(); // projectIds finished in the wizard with an analysis still running
  const SPINNER = (testid) => `<span class="spinner" data-testid="${testid}" aria-hidden="true"></span>`;

  const platformOfRepo = (url) => window.Platforms?.platformOfRepoUrl?.(url) || null;
  const platformById = (id) => window.Platforms?.findPlatform?.(id) || null;
  const usd = (n) => (window.I18n?.formatCost ? window.I18n.formatCost(n) : Number(n).toFixed(2));
  const money = (n) => (n > 0 && n < 0.01 ? `< ${usd(0.01)}` : usd(n));
  const statusText = (s) => t(`onboarding.status_${s}`);
  // #725: Continue on the analysis step never waits for the analysis (running, done or failed); #100: it waits for
  // the workflows to be defined, by hand or by the analysis (a new project's rows show at once)
  const canNext = () => (cur.model.step === 'analysis' ? M.canGoNext(cur.model) && column.defined()
    : M.canGoNext(cur.model) && cur.onboarding?.status !== 'failed' && !cur.busy && !(pickedFolder() && localFolder.blocks())
      && !(cur.model.step === 'repository' && (newFolder.taken() || !docs.complete()))); // #99: its folder in repos/ is taken; #304 the documents' choice incomplete
  // #738: the fork notice's two choices, each one engine call; the answer moves on to analysis
  // #79: push-fix, the push notice's setup-git button; #198 push-switch-ssh, its Switch to SSH button
  const FORK_CALLS = { 'fork-create': 'forkOnboarding', 'push-fix': 'setupGitOnboarding', 'push-switch-ssh': 'switchToSshOnboarding', 'work-locally': 'workLocallyOnboarding' };
  const activity = window.ProjectWizardActivity({ cur: () => cur, loadReview: () => loadReview(), platformLabel: (id) => platformById(id)?.label || id, renderSoon: () => renderSoon() }); // #781
  const terminal = window.ProjectWizardTerminal({ cur: () => cur, jobOf: (id) => jobOf(id), jobs: JOBS, renderSoon: () => renderSoon() }); // #140
  const column = window.ProjectWizardColumn({ cur: () => cur, jobOf: (id) => jobOf(id), costHint: () => costs.estimateText(), icons: answerIcons, renderSoon: () => renderSoon() });
  const workModel = window.ProjectWizardWorkModel({ cur: () => cur, recommended: column.recommended }); // #633: step 3's work model section
  const localFolder = window.ProjectWizardFolder({ cur: () => cur, render: () => render() }); // #98: what the picked folder is
  const resume = window.ProjectWizardResume({ close: () => close(), cur: () => cur, names, remember: (s) => remember(s), render: () => render(), toAnalysis: () => toAnalysis() });
  // cliWarning … pushNotice: the repository step's notices (CLI missing or signed out; #738 no push access)
  const {
    cliWarning,
    cloneTransport,
    forkNotice,
    forkPending,
    jobReason,
    kindField,
    pickedWorkflows,
    profileOf,
    pushNotice,
    workflowsColumn,
  } = column;
  const failedPaid = (s) => PAID.find((id) => s?.jobs?.[id]?.status === 'failed') || null;
  // #724: the progress tray, hidden while the wizard is open (project-wizard-tray.js)
  const tray = window.ProjectWizardTray({
    active: ACTIVE,
    failedPaid,
    finished,
    jobReason,
    names,
    remember: (s) => remember(s),
    shownInWizard: (pid) => cur?.projectId === pid,
    spinner: SPINNER,
    states,
    statusText,
    wizardOpen: () => (!!cur && !root?.hidden) || !!window.ProjectImport?.isOpen?.(), // #740: hidden while Settings › Agents & CLIs is open; #606 the new import too
  });
  // #740: the gh / glab error, Open Setup → Settings › Agents & CLIs (project-wizard-cli.js)
  const { errorBlock, openSetup, titleOf } = window.ProjectWizardCli({ cur: () => cur, refresh: (checkAgain) => { tray.refresh(); if (checkAgain) loadAccounts(); }, render: () => render(), root: () => root });
  const retryButton = (id) => `<button type="button" class="btn sm" data-act="retry" data-testid="wizard-job-retry-${id}">${esc(t('onboarding.retry'))}</button>`;
  const costs = window.ProjectWizardCosts({ column, cur: () => cur, jobOf: (id) => jobOf(id), jobTime: terminal.jobTime, jobs: JOBS, money, paid: PAID, renderSoon: () => renderSoon(), retryButton }); // #74

  function stepper() {
    const at = M.STEPS.findIndex((s) => s.id === cur.model.step);
    // #632 (mock-3): a new project has no analysis to run, its step 3 is its workflows
    const label = (s) => (s.id === 'analysis' && cur.model.source === 'new' ? t('onboarding.step_analysis_new') : t(`onboarding.step_${s.id}`));
    const pill = (s, i) => `<li data-step="${s.id}" data-testid="wizard-step-pill" class="wizard-step${i < at ? ' done' : ''}"${i === at ? ' aria-current="step"' : ''}>
        <span class="wizard-step-num">${i < at ? svg('check') : i + 1}</span> ${esc(label(s))}</li>`;
    return `<ol class="wizard-steps" data-testid="wizard-steps">${M.STEPS.map(pill).join('')}</ol>`;
  }

  // a source card of step 1: its icon, title, line and three points (mock-1)
  function sourceCard(id, icon, extra) {
    const points = [1, 2, 3].map((n) => `<li>${esc(t(`onboarding.${id}_point_${n}`))}</li>`).join('');
    return `<span class="wizard-card-icon" data-testid="wizard-card-icon" aria-hidden="true">${icon}</span>
          <strong class="wizard-card-title">${esc(t(`onboarding.${id}_title`))}${extra}</strong>
          <span class="muted">${esc(t(`onboarding.${id}_text`))}</span>
          <ul class="wizard-points">${points}</ul>`;
  }

  function startStep() {
    // the folder card is an import too (its file:// URL): cur.fromFolder tells the two cards apart
    const source = cur.model.source === 'new' ? 'new' : cur.fromFolder ? 'folder' : 'import';
    const picked = (s) => (source === s ? ' selected' : '');
    return `<h2 id="project-wizard-title">${esc(t('onboarding.start_title'))}</h2>
      <p class="muted">${esc(t('onboarding.start_line'))}</p>
      <div class="wizard-sources">
        <button type="button" class="card wizard-source${picked('new')}" data-act="source-new" data-testid="wizard-source-new" aria-pressed="${source === 'new'}">
          ${sourceCard('new', svg('plus'), '')}
        </button>
        <button type="button" class="card wizard-source${picked('import')}" data-act="source-import" data-testid="wizard-source-import" aria-pressed="${source === 'import'}">
          ${sourceCard('import', svg('download'), '')}
        </button>
        <button type="button" class="card wizard-source${picked('folder')}" data-act="source-folder" data-testid="wizard-source-folder" aria-pressed="${source === 'folder'}">
          ${sourceCard('folder', svg('folder'), '')}
        </button>
      </div>
      <p class="wizard-other muted" data-testid="wizard-other-sources">${esc(t('onboarding.other_sources'))}
        <button type="button" class="link-btn" data-act="source-git-url" data-testid="wizard-source-git-url">${esc(t('onboarding.source_git_url'))}</button></p>`;
  }

  // the provider: read from the URL, else the one picked on the toggle (GitHub by default)
  const pickedProvider = () => platformOfRepo(cur.model.repository)?.id || cur.provider || window.Platforms?.DEFAULT_PLATFORM || providers()[0];
  // #122: a local path (file://, a drive, /, \\, ~ or .) is on no platform: no tile is lit for it (the short
  // `owner/repo` form stays on the picked provider)
  const localRepo = (url) => { const u = String(url || '').trim(); return !!u && !M.isGitUrl(u) && /^(file:\/\/|[A-Za-z]:[\\/]|[/\\~.])/i.test(u); };
  const litProvider = () => (localRepo(cur.model.repository) ? null : pickedProvider());

  // the platform's own mark (the Setup's logos, setup.js), else its initial
  const providerLogo = (id) => window.SetupRows?.LOGOS?.[platformById(id)?.cli || ''] || esc((platformById(id)?.label || id).slice(0, 1));
  // a provider's sign-in line in its tile: the import's own check once the engine answered (its provider only),
  // else gh / glab on this machine
  function cliStatus(id) {
    const o = cur.onboarding?.cli;
    if (o) return o.provider === id ? cliBadge(o) : '';
    const a = (cur.accounts || []).find((x) => x.provider === id);
    return a ? accountBadge(a) : '';
  }
  // mock-2's GitHub / GitLab toggle as two tiles (logo, name, the CLI's sign-in): it follows the URL as it is
  // typed (onInput) and picks the hint
  function providerToggle() {
    const on = litProvider();
    const b = (id) => `<button type="button" class="wizard-provider-tile${on === id ? ' active' : ''}" id="wizard-provider-${id}" data-act="provider" data-provider="${id}" aria-pressed="${on === id}">
          <span class="wizard-tile-icon wizard-provider-logo" data-logo="${esc(platformById(id)?.cli || id)}" aria-hidden="true">${providerLogo(id)}</span>
          <span class="wizard-tile-title">${esc(platformById(id)?.label || id)}</span>
          <span class="wizard-provider-status" id="wizard-cli-status-${id}">${cliStatus(id)}</span></button>`;
    return `<div class="wizard-provider" id="wizard-provider" data-testid="wizard-provider" role="group" aria-label="${esc(t('onboarding.provider_label'))}">${providers().map(b).join('')}</div>`;
  }

  // the provider's CLI as the engine found it (gh signed in, glab missing…)
  function cliBadge(cli) {
    const name = platformById(cli.provider)?.cli || cli.provider || '';
    const key = cli.status === 'ok' ? 'onboarding.cli_ok' : cli.status === 'missing' ? 'onboarding.cli_missing' : 'onboarding.cli_signed_out';
    return `<span class="badge ${cli.status === 'ok' ? 'cli-ok' : 'cli-off'}">${esc(t(key, { cli: name }))}</span>`;
  }

  // gh / glab on this machine before any import (mock-2: "gh signed in as eduardo", "glab not signed in")
  function accountBadge(a) {
    const key = !a.installed ? 'onboarding.cli_not_installed' : !a.signedIn ? 'onboarding.cli_not_signed_in'
      : a.account ? 'onboarding.cli_signed_in_as' : 'onboarding.cli_ok';
    return `<span class="badge ${a.signedIn ? 'cli-ok' : 'cli-off'}" data-testid="wizard-cli-account" data-cli="${esc(a.cli || '')}">${esc(t(key, { cli: a.cli || '', account: a.account || '' }))}</span>`;
  }

  // mock-2's list under the field (#848, #103: project-wizard-repos.js)
  const repoUrl = (name) => `https://${(platformById(pickedProvider()) || platformById(window.Platforms?.DEFAULT_PLATFORM))?.host}/${name}`;
  const { repoList, typedRepo: typedText } = window.ProjectWizardRepos({ cur: () => cur, pickedProvider: () => pickedProvider(), platformById, repoUrl });

  // the badges and the list arrive after the step is drawn: only their own parts change (the caret stays)
  function refreshAccounts() {
    // #632: the create step's box and platforms follow the sign-in; a render unless the name is being typed
    if (cur.model.step === 'repository' && cur.model.source === 'new') {
      if (document.activeElement?.id === 'wizard-new-name') refreshCreate(); else render();
      return;
    }
    for (const id of providers()) { const status = document.getElementById(`wizard-cli-status-${id}`); if (status) status.innerHTML = cliStatus(id); }
    repoSlot();
  }
  function repoSlot() { const slot = document.getElementById('wizard-repo-slot'); if (slot) slot.innerHTML = repoList(); }

  // read once per opening of the wizard: gh / glab's sign-in, then each signed-in account's repositories
  async function loadAccounts() {
    const mine = cur;
    const accounts = await Promise.resolve().then(() => api.onboardingAccounts()).catch(() => null);
    if (cur !== mine || !Array.isArray(accounts)) return;
    cur.accounts = accounts;
    refreshAccounts();
    await Promise.all(accounts.filter((a) => a.signedIn).map(async (a) => {
      const repos = await Promise.resolve().then(() => api.onboardingRepos(a.provider)).catch(() => null);
      if (cur !== mine || !Array.isArray(repos)) return;
      cur.repos[a.provider] = repos;
      refreshAccounts();
    }));
  }

  // the repository the import sends (project-wizard-repos.js: `acme/shop` as the provider's https URL)
  const typedRepo = () => typedText(cur.model.repository);

  // mock-2's line under the fields: where the engine clones the repository (its rule, OnboardingModel.repoNameFromUrl)
  const cloneFolder = () => `<workspace>/repos/${M.repoNameFromUrl(typedRepo())}`; // i18n-ignore
  const cloneInto = () => (cur.model.repository.trim() ? cloneFolder() : ''); // under its own label ("The copy goes to")

  // a local folder as the repository (step 1's folder card, or an onboarding resumed on one), as a path people
  // read; its file:// URL stays the repository
  const pickedFolder = () => (/^file:\/\//i.test(cur.model.repository) ? windowsPath(decodeURI(cur.model.repository.replace(/^file:\/\//i, '')).replace(/^\/([A-Za-z]:)/, '$1')) : '');
  // a Windows drive path with backslashes, as Explorer shows it
  const windowsPath = (path) => (/^[A-Za-z]:/.test(path) ? path.replace(/\//g, '\\') : path);

  // step 2 for a folder: its path and Change folder, without the GitHub / GitLab parts of an import
  function folderStep(o, locked) {
    const path = pickedFolder();
    const into = cloneFolder();
    return `<div class="wizard-columns">
        <div class="wizard-column">
          <h2 id="project-wizard-title">${esc(t('onboarding.folder_title'))}</h2>
          <div class="wizard-fields">
            <label class="wizard-field wizard-name-lead"><span>${esc(t('onboarding.name_label'))}</span>
              <input id="wizard-name" data-testid="wizard-name" type="text" value="${esc(cur.model.name)}"${locked}></label>
            <div class="wizard-field" role="group" aria-labelledby="wizard-folder-label"><span id="wizard-folder-label">${esc(t('onboarding.folder_label'))}</span>
              <div class="wizard-folder">
                <span class="wizard-folder-box">${svg('folder')}<code class="wizard-folder-path" data-testid="wizard-folder-path" title="${esc(path)}">${esc(path)}</code></span>
                <button type="button" class="btn sm" data-act="pick-folder" data-testid="wizard-folder-change"${cur.projectId || cur.busy ? ' disabled' : ''}>${esc(t('onboarding.folder_change'))}</button>
              </div>
              <input id="wizard-repo" data-testid="wizard-repo" type="hidden" value="${esc(cur.model.repository)}">
              ${localFolder.stateLine()}</div>
          </div>
        </div>
        <div class="wizard-column">
          <h3>${esc(t('onboarding.folder_next_title'))}</h3>
          <ul class="wizard-points">${localFolder.pointKeys().map((key) => `<li>${esc(t(key))}</li>`).join('')}</ul>
          <div class="wizard-field"><span>${esc(t('onboarding.folder_into_label'))}</span>
            <p class="mono wizard-work-model-path" id="wizard-clone-into" data-testid="wizard-clone-into" title="${esc(into)}">${esc(into)}</p></div>
        </div>
      </div>
      ${o?.status === 'failed' ? errorBlock(o) : ''}
      ${o ? cliWarning(o.cli) : ''}`;
  }

  function repositoryStep() {
    const o = cur.onboarding;
    // #743: read-only from Next on (the access check and the clone are one wait, shown on the Next button)
    const locked = cur.projectId || cur.busy ? ' readonly' : '';
    if (pickedFolder()) return folderStep(o, locked);
    return `<div class="wizard-columns wizard-import">
        <div class="wizard-column">
          <h2 id="project-wizard-title">${esc(t('onboarding.import_title'))}</h2>
          <div class="wizard-fields">
            <label class="wizard-field wizard-name-lead"><span>${esc(t('onboarding.name_label'))}</span>
              <input id="wizard-name" data-testid="wizard-name" type="text" value="${esc(cur.model.name)}" placeholder="${esc(t('onboarding.name_placeholder_import'))}"${locked}></label>
            <div class="wizard-field wizard-pick"><span>${esc(t('onboarding.repo_pick_label'))}</span>
              <div class="wizard-pick-bar">${providerToggle()}
                <input id="wizard-repo-filter" data-testid="wizard-repo-filter" type="text" spellcheck="false" value="${esc(cur.repoFilter || '')}" placeholder="${esc(t('onboarding.repo_filter'))}" aria-label="${esc(t('onboarding.repo_filter'))}"${cur.projectId ? ' disabled' : ''}></div>
              <div id="wizard-repo-slot">${repoList()}</div></div>
            <label class="wizard-field wizard-repo-url"><span>${esc(t('onboarding.repo_url_label'))}</span>
              <input id="wizard-repo" data-testid="wizard-repo" type="text" spellcheck="false" value="${esc(cur.model.repository)}" placeholder="${esc(t(`onboarding.repo_placeholder_${pickedProvider()}`))}"${locked}>
              <span class="muted small">${esc(t('onboarding.repo_help'))}</span></label>
          </div>
        </div>
        <div class="wizard-column">
          <h3>${esc(t('onboarding.folder_next_title'))}</h3>
          <ul class="wizard-points">${[1, 2, 3].map((n) => `<li>${esc(t(`onboarding.import_next_${n}`))}</li>`).join('')}</ul>
          <div class="wizard-field"><span>${esc(t('onboarding.folder_into_label'))}</span>
            <p class="mono wizard-work-model-path" id="wizard-clone-into" data-testid="wizard-clone-into" data-empty="&lt;workspace&gt;/repos/…">${esc(cloneInto())}</p></div>
          ${docs.html()}
        </div>
      </div>
      ${o?.status === 'failed' ? errorBlock(o) : ''}
      ${forkNotice(o)}
      ${o ? cliWarning(o.cli) : ''}`;
  }

  // #632 (mock-3): Create new project. The accounts signed in, the platform (the pick, else the first signed in), slug and folder
  const signedIn = () => (cur.accounts || []).filter((a) => a.signedIn && providers().includes(a.provider));
  const remoteProvider = () => cur.remoteProvider || signedIn()[0]?.provider || providers()[0];
  const newSlug = () => M.slugify(cur.model.name);
  // #99 (project-wizard-new-folder.js): <workspace>/repos/<name>, #108 <slug>-2…; a folder there already taken
  const newFolder = window.ProjectWizardNewFolder({ cur: () => cur });
  const docs = window.ProjectWizardDocs({ cur: () => cur, question: (q, locked, opts) => question(q, locked, opts), render: () => render(), afterInput: () => afterRepoInput() }); // #304
  async function loadTaken() {
    const list = await Promise.resolve(api.listProjects?.()).catch(() => null);
    if (!cur || !Array.isArray(list)) return;
    newFolder.remember(list);
    cur.workspaceProjects = list; // #304 the documents' repository to pick (docsCandidates)
    if (cur.model.source === 'new' && cur.model.step === 'repository') refreshCreate();
  }
  // the answer's i18n key: pr+release → onboarding.new_ci_pr_release; #57 the kind's chips read KIND_LABELS
  const answerLabel = (q, v) => t(q === 'kind' && M.KIND_LABELS?.[v] ? M.KIND_LABELS[v] : `onboarding.new_${q}_${String(v).replace(/[^a-z0-9]+/gi, '_')}`);

  function remoteHint() { // under the box: the repository it makes (account/slug), or how to sign in when no CLI is
    if (!signedIn().length) return t('onboarding.new_remote_hint_none', { clis: providers().map((id) => platformById(id)?.cli || id).join(' / ') });
    const on = remoteProvider();
    const account = signedIn().find((a) => a.provider === on)?.account;
    const other = platformById(providers().find((id) => id !== on));
    return t('onboarding.new_remote_hint', { repo: account ? `${account}/${newSlug()}` : newSlug(), other: other?.label || '', cli: other?.cli || '' });
  }

  // the platforms to pick, the ones not signed in disabled; the app's select markup (#383)
  function remoteSelect(locked) {
    const ins = signedIn().map((a) => a.provider);
    const options = providers().map((id) => [id, platformById(id)?.label || id, { disabled: !ins.includes(id) }]);
    const attrs = `id="wizard-new-remote-provider" data-testid="wizard-new-remote-provider" aria-label="${esc(t('onboarding.provider_label'))}"${locked || !ins.length ? ' disabled' : ''}`;
    return window.Select.markup(attrs, options, remoteProvider());
  }

  // the answers' icons (kit icon names) by question and value: the shared tiles' (workflow-tiles.js, #267; a declaration, read at load)
  function answerIcons() { return window.WorkflowTiles?.ICONS || {}; }

  // one question of the right column: its title and its answers as tiles (icon, title, one line), the picked one
  // aria-pressed, a tile named by the answer's label; #304 `plain` label-only chips, `act` their click, `picked` the value, #475 `lines` + _text
  function question(q, locked, { answers = M.CREATE_ANSWERS[q], picked = cur.answers[q], act = 'answer', plain = false, lines = false, title = '' } = {}) {
    const k = q.replace(/-/g, '_'); // #304 docs-repo → onboarding.new_docs_repo
    const tile = (v) => {
      const key = `onboarding.tile_${k}_${String(v).replace(/[^a-z0-9]+/gi, '_')}`;
      const label = answerLabel(k, v);
      const icon = answerIcons()[q]?.[v];
      const body = plain ? `<span class="wizard-tile-title">${esc(label)}</span>${lines ? `<span class="wizard-tile-text">${esc(t(`${key.replace('.tile_', '.new_')}_text`))}</span>` : ''}` : `<span class="wizard-tile-icon" aria-hidden="true">${icon ? svg(icon) : ''}</span>
          <span class="wizard-tile-title">${esc(t(key))}</span><span class="wizard-tile-text">${esc(t(`${key}_text`))}</span>`;
      return `<button type="button" class="wizard-chip" data-act="${act}" data-question="${q}" data-value="${esc(v)}" data-testid="wizard-chip" aria-label="${esc(label)}" aria-pressed="${picked === v}"${locked}>${body}</button>`;
    };
    return `<div class="wizard-question" data-testid="wizard-question" data-question="${q}" role="group" aria-labelledby="wizard-question-${q}">
        <span class="wizard-question-title" id="wizard-question-${q}">${esc(t(title || `onboarding.new_${k}`))}</span>
        <div class="wizard-chips" data-count="${answers.length}">${answers.map(tile).join('')}</div></div>`;
  }

  function createStep() {
    // once created (Back from step 3), the step shows what was sent
    const locked = cur.projectId ? ' disabled' : '';
    const required = !cur.projectId && M.nameRequired(cur.model); // #108: the line under an empty name
    const starts = (v) => `<label class="wizard-choice"><input type="radio" name="wizard-new-starts" data-testid="wizard-new-starts" value="${v}"${cur.starts === v ? ' checked' : ''}${locked}>
          <span><strong>${esc(t(`onboarding.new_${v}`))}</strong><span class="muted small">${esc(t(`onboarding.new_${v}_text`))}</span></span></label>`;
    return `<div class="wizard-columns">
        <div class="wizard-column">
          <h2 id="project-wizard-title">${esc(t('onboarding.new_title'))}</h2>
          <label class="wizard-field wizard-name-lead"><span>${esc(t('onboarding.name_label'))}</span>
            <input id="wizard-new-name" data-testid="wizard-new-name" type="text" value="${esc(cur.model.name)}" aria-describedby="wizard-name-required wizard-new-folder-taken"${cur.projectId ? ' readonly' : ''}></label>
          <p class="error small" id="wizard-name-required" data-testid="wizard-name-required"${required ? '' : ' hidden'}>${esc(required ? t(required) : '')}</p>
          <div class="wizard-field"><span>${esc(t('onboarding.new_folder_label'))}</span>
            ${newFolder.html()}</div>
          <fieldset class="wizard-starts"><legend>${esc(t('onboarding.new_starts'))}</legend>${['readme', 'empty'].map(starts).join('')}</fieldset>
          <div class="wizard-remote">
            <label class="wizard-choice"><input type="checkbox" id="wizard-new-remote" data-testid="wizard-new-remote"${cur.remote ? ' checked' : ''}${locked || !signedIn().length ? ' disabled' : ''}>
              <strong>${esc(t('onboarding.new_remote'))}</strong></label>
            ${remoteSelect(locked)}
            <p class="muted small wizard-remote-hint" id="wizard-new-remote-hint" data-testid="wizard-new-remote-hint">${esc(remoteHint())}</p><p class="muted small" data-testid="wizard-no-remote-hint">${esc(t('onboarding.no_remote_hint'))}</p>
          </div>
          ${cur.onboarding ? remoteWarning(cur.onboarding.remote) : ''}
        </div>
        <div class="wizard-column">
          <h3>${esc(t('onboarding.new_questions'))}</h3>
          ${Object.keys(M.CREATE_ANSWERS).map((q) => question(q, locked)).join('')}
          ${docs.html()}
        </div>
      </div>`;
  }

  // the private repository asked for and not made (gh signed out, the CLI failed): the local project stays;
  // while gh / glab creates it, a muted line
  function remoteWarning(remote) {
    if (remote?.status === 'creating') {
      return `<p class="muted small" data-testid="wizard-remote-creating">${esc(t('onboarding.new_remote_creating', { provider: platformById(remote.provider)?.label || remote.provider }))}</p>`;
    }
    if (!remote || remote.status === 'created') return '';
    return `<div class="wizard-alert warn" data-testid="wizard-remote-warning" data-error="remote-${esc(remote.status)}">
        <strong>${esc(t('onboarding.new_remote_failed'))}</strong>
        <p>${esc(remote.reason || t('onboarding.no_reason'))}</p>
      </div>`;
  }

  // the create step's live parts as the name is typed or gh / glab answers (the caret stays)
  function refreshCreate() {
    const box = /** @type {HTMLInputElement | null} */ (document.getElementById('wizard-new-remote'));
    if (box) box.disabled = !!cur.projectId || !signedIn().length;
    const hint = document.getElementById('wizard-new-remote-hint');
    if (hint) hint.textContent = remoteHint();
    newFolder.paint();
    const line = document.getElementById('wizard-name-required');
    const required = !cur.projectId && M.nameRequired(cur.model);
    if (line) { line.hidden = !required; line.textContent = required ? t(required) : ''; }
    const nextBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('wizard-next'));
    if (nextBtn) nextBtn.disabled = !canNext(); // #99: off while the folder is taken (#108: or the name empty)
  }

  function analysisStep() {
    const o = cur.onboarding || {};
    // one screen at a time, by the workflows' state (data-state): the two ways in (choose); the progress of the
    // analysis (analyzing: the bar, the jobs and their cost, #140 the analysis terminal under them); then the workflows on the whole width
    // with the work model under them (analyzed, manual). The jobs also show while one of them failed (reason, Retry)
    const at = column.state();
    const rows = ['analyzed', 'manual', 'repository'].includes(at); // #142: the repository's own workflows too
    return `<div class="wizard-analysis" data-state="${at}">
        <div class="wizard-analysis-head">${column.backArrow()}<h2 id="project-wizard-title">${esc(t(column.sourceKey('onboarding.analyze_title'), { name: cur.model.name }))}</h2></div>
        ${at === 'analyzing' ? `<p class="muted">${esc(t(column.sourceKey('onboarding.read_only')))}</p>` : ''}
        ${costs.costBlock({ rows: at === 'analyzing' || at === 'failed', running: o.status === 'analyzing', below: analysisAsked() ? terminal.html() : '' })}
        ${o.status === 'failed' ? errorBlock(o) : ''}
        ${cliWarning(o.cli)}
        ${remoteWarning(o.remote)}
        ${cloneTransport(o)}
        ${pushNotice(o)}
        ${workflowsColumn()}
        ${rows ? workModel.section() : ''}
      </div>`;
  }

  const jobOf = (id) => cur.onboarding?.jobs?.[id] || {};
  const jobDone = (id) => jobOf(id).status === 'done';
  // an analysis was asked for: it runs or ran, or the engine waits for the clone to start it (#100, #102)
  const analysisAsked = () => ['analyzing', 'analyzed'].includes(cur.onboarding?.status) || !!cur.onboarding?.wanted;

  const review = window.ProjectWizardReview({ activity, analysisAsked, column, costs, cur: () => cur, docsWhere: () => (docs.declared() ? 'manifest' : docs.where()), jobOf: (id) => jobOf(id), jobReason, kindField, platformOfRepo, profileOf,
    pushNotice, render: () => render(), renderSoon: () => renderSoon(), retryButton, spinner: SPINNER }); // the review step (project-wizard-review.js)
  const { createIssue, reviewStep } = review;

  const BODY = { analysis: analysisStep, repository: () => (cur.model.source === 'new' ? createStep() : repositoryStep()), review: reviewStep, start: startStep };

  // the analysis step's footer: "Cloning <name>", a bar and the clone job's status (mock-4); #724: the
  // import's progress stays in the wizard: a spinner while the clone runs (a failure's reason and Retry are
  // the step's errorBlock, above)
  function cloneProgress() {
    const s = jobOf('clone').status || (CLONED.includes(cur.onboarding?.status) ? 'done' : 'running');
    return `<div class="card wizard-clone-progress" data-testid="wizard-clone-progress" data-status="${esc(s)}">
        ${s === 'running' ? SPINNER('wizard-spinner') : ''}<span class="text-cut" title="${esc(cur.model.name)}">${esc(t(s === 'done' ? 'onboarding.cloned_name' : 'onboarding.cloning_name', { name: cur.model.name }))}</span>
        <span class="wizard-bar job-${esc(s)}" aria-hidden="true"></span>
        <span class="badge job-${esc(s)}">${esc(t(`onboarding.job_status_${s}`))}</span>
      </div>`;
  }

  // #743: the repository step's Next while the access check and the clone run: a spinner and
  // "Cloning <name>…" in place (no card under the fields), until the analysis step; disabled only while
  // the start call is in flight, then a click goes on to the analysis while the clone runs (#641)
  const cloningInPlace = () => cur.model.step === 'repository' && cur.model.source !== 'new'
    && (cur.busy || cur.onboarding?.status === 'cloning');

  function render() {
    if (!root || !cur) return;
    const step = cur.model.step;
    // #725: Continue to the review at any point of the analysis step (analyzing starts from the workflows
    // column); review is the last step
    const showNext = step !== 'review';
    // #632: a new project is not cloned (mock-3's plain Next)
    const nextLabel = step === 'analysis' ? 'onboarding.continue'
      : step === 'repository' && cur.model.source !== 'new' ? (pickedFolder() ? localFolder.nextKey() : 'onboarding.next_clone') : 'onboarding.next';
    const cloning = cloningInPlace();
    const nextText = cloning ? `${SPINNER('wizard-spinner')}${esc(t(pickedFolder() ? localFolder.waitKey() : 'onboarding.cloning_wait', { name: cur.model.name.trim() }))}` : esc(t(nextLabel));
    const next = showNext ? `<button type="button" class="btn primary" id="wizard-next" data-act="next" data-testid="wizard-next"${cloning ? ' aria-busy="true"' : ''}${canNext() && !cur.busy ? '' : ' disabled'}>${nextText}</button>` : '';
    const back = step === 'start'
      ? `<button type="button" class="btn" data-act="cancel" data-testid="wizard-cancel">${esc(t('onboarding.cancel'))}</button>`
      : `<button type="button" class="btn" data-act="back" data-testid="wizard-back">${esc(t('onboarding.back'))}</button>`;
    // Finish never waits: not disabled by an analysis still running nor by a call in flight
    const finish = step === 'review' ? `<button type="button" class="btn primary" data-act="finish" data-testid="wizard-finish">${esc(t('onboarding.finish'))}</button>` : '';
    // Cancel / Back beside the step's action on the right on every step, as the Setup's footer (mock-4: the
    // clone's progress on the left)
    const foot = `${step === 'analysis' && cur.model.source !== 'new' ? cloneProgress() : ''}<span class="wizard-spacer"></span>${back}${next}${finish}`;
    root.innerHTML = `<div class="wizard-panel wizard-at-${step}" data-testid="wizard-panel" tabindex="-1">
        <header class="wizard-head">
          ${stepper()}
          <button type="button" class="btn ghost wizard-close" data-act="close" data-testid="wizard-close" aria-label="${esc(t('common.close'))}">${window.Icons.icon('close')}</button>
        </header>
        <section class="wizard-body">${cur.exists ? resume.existsBody() : BODY[step]()}</section>
        <footer class="wizard-foot" data-testid="wizard-footer">${cur.exists ? back : foot}</footer>
      </div>`;
    // #108: a no-op in a real DOM; the unit tests' fake DOM keeps an element by id across innerHTML
    const nextBtn = /** @type {HTMLButtonElement | null} */ (showNext ? document.getElementById('wizard-next') : null);
    if (nextBtn) nextBtn.disabled = !(canNext() && !cur.busy);
    resume.save();
    terminal.scroll(); // #140: the analysis terminal on its last line
  }

  // ---- the engine's state ----------------------------------------------------------------------

  // a render from an answer or an event waits while the owner types the idea (the caret stays): the
  // idea field's blur renders what arrived meanwhile
  function renderSoon() {
    if (cur && document.activeElement?.id === 'wizard-review-idea') { cur.stale = true; return; }
    render();
  }

  function remember(state) {
    if (!state?.projectId) return;
    costs.onState(states.get(state.projectId), state); // #74: the header's cost
    states.delete(state.projectId);
    states.set(state.projectId, state);
    tray.scheduleLeave(state);
    tray.render();
    // #632: the project being created, pushed before create() answers (its remote: creating)
    if (cur && !cur.projectId && cur.creating && state.name === cur.creating) {
      cur.projectId = state.projectId;
      names.set(state.projectId, state.name);
    }
    // spec R10: what was left at Finish arrives on the project's page with a notification
    if (finished.has(state.projectId) && ['analyzed', 'failed'].includes(state.status)) {
      finished.delete(state.projectId);
      const name = names.get(state.projectId) || state.projectId;
      // #725: analyzed with a failed paid job is a stopped analysis too
      showToast(t(state.status === 'analyzed' && !failedPaid(state) ? 'onboarding.finished_analyzed' : 'onboarding.finished_failed', { name }));
    }
    if (cur && cur.projectId === state.projectId) {
      cur.onboarding = state;
      // #738: the fork suggestion holds the repository step until the owner chooses
      if (cur.model.step === 'repository' && CLONED.includes(state.status) && !forkPending(state)) toAnalysis();
      else if (CLONED.includes(state.status)) column.loadManifest(); // #790: the clone's folder may be known now
      if (cur.model.step === 'analysis' && CLONED.includes(state.status)) costs.readEstimates(); // #74: git says now what is left open
      if (cur.model.step === 'review') loadReview(); // an analysis done meanwhile: read what it made
      renderSoon();
      terminal.follow(); // #140
    }
  }

  // The review's reads, without waiting: each one once its analysis is done (the backlog at once, synced
  // when it was never read: a project just imported has no cache); a failed read counts as answered with nothing
  // (#781: the backlog's says why, with its Retry)
  function loadReview() {
    const pid = cur.projectId;
    if (!pid) return;
    /** @type {[string, () => any, any][]} */
    const reads = [['backlog', () => activity.readBacklog(pid), true], ['city', () => api.architectureCity?.(pid), jobDone('projectMap')],
      ['facts', () => activity.readFacts(pid), jobDone('facts')], ['report', () => api.architectureReport?.(pid), jobDone('projectMap')]];
    for (const [key, read, due] of reads) {
      if (!due || cur.review[key] !== undefined || cur.reading.has(key)) continue;
      cur.reading.add(key);
      const answer = (value) => {
        if (!cur || cur.projectId !== pid) return;
        cur.reading.delete(key);
        cur.review[key] = value ?? null;
        renderSoon();
      };
      new Promise((resolve) => resolve(read())).then(answer, () => answer(null));
    }
    activity.followBacklog(); // #781
  }

  // Finish: the project's page at once (with its Next steps card), then the idea to the Inbox, in the
  // background (#730: a finding becomes an issue only from its own button); an analysis still running
  // notifies when it ends (remember); #846: no Start drawer here, the page only. city: the review's Open the city finishes the same way, then shows
  // the project's City tab
  function finish({ city = false } = {}) {
    const pid = cur.projectId;
    const idea = cur.idea.trim();
    const running = ACTIVE.includes(cur.onboarding?.status);
    const workflows = pickedWorkflows();
    const extra = { platform: platformOfRepo(cur.model.repository)?.id || cur.provider || null, kind: cur.kind || null, workModel: workModel.picked() };
    const defaultWorkflow = column.pickedDefault(workflows); // #790, #791, read before close()
    // #291: the types' workflows, a feat / fix card changed as the Feature / Fix entries (over the record's)
    const known = (typeof state !== 'undefined' && Array.isArray(state.projects) ? state.projects : []).find((p) => p.id === pid) || {};
    const types = column.typesPatch({ ...known, workflows, defaultWorkflow });
    const docsSaved = docs.patch(); // #304 where the documents live, none for this repository
    close();
    if (!pid) return;
    if (running) finished.add(pid);
    const failed = (e) => showToast(t('onboarding.finish_failed'), errMsg(e));
    new Promise((resolve) => resolve(api.finishOnboarding(pid))).catch(failed); // #741: no longer "Onboarding not finished"
    // #729: the step 3 workflows on the project, feature the default (DefaultWorkflow.firstBuild's rule), saved before
    // the project's page opens: its reads (listProjectRuns) then see them; the page opens whether the save succeeds or fails.
    // The saved record goes into state.projects (the backlog's pickers read the set and default there), as project-workflows.js's
    // save() does. #745: the platform picked (a self-hosted host its URL does not name: the Backlog never asks again); #735: the kind
    const patch = { workflows, defaultWorkflow, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)), ...types, ...(docsSaved ? { docs: docsSaved } : {}) };
    new Promise((resolve) => resolve(api.updateProject(pid, patch)))
      .then((saved) => {
        if (typeof state === 'undefined' || !Array.isArray(state.projects)) return;
        const record = saved && typeof saved === 'object' ? saved : patch;
        state.projects = state.projects.map((p) => (p.id === pid ? { ...p, ...record } : p));
      })
      .catch(failed)
      .finally(() => {
        window.Actions.call('openProject', pid, { nextSteps: true });
        if (city) window.Actions.call('openProject', pid, { tab: 'city' });
      });
    if (idea) Promise.resolve(api.createDiscoveryCard(pid, idea.slice(0, 200), idea, 'idea')).catch(failed);
  }

  function toAnalysis() {
    cur.model = { ...(cur.model.step === 'repository' ? M.next(cur.model) : cur.model), step: 'analysis' }; // #850: the model's move (analyzeLater)
    column.loadManifest();
    costs.readEstimates();
  }

  async function call(fn) {
    cur.busy = true;
    render();
    try {
      remember(await fn());
      return true;
    } catch (e) {
      showToast(t('onboarding.action_failed'), errMsg(e));
      return false;
    } finally {
      if (cur) { cur.busy = false; render(); }
    }
  }

  // step 2's Next answered: where the wizard goes from the engine's state
  function begun(state, name) {
    const refused = state?.status === 'failed' && !state.projectId;
    // #107: the wizard was closed while the import was checked: its cause in a toast, nothing else to show
    if (!cur) { if (refused) showToast(titleOf(state.code), state.reason || ''); return; }
    // #107: an import refused before anything was made (no projectId): its cause shows on this step
    if (refused) cur.onboarding = state;
    // #741: a finished project of this repository: say it exists; an unfinished one resumes at its step
    else if (state?.exists) cur.exists = state.projectId;
    else resume.at(state, name);
  }

  async function next() {
    if (!canNext()) return;
    // the folder card: Next asks for the folder, then step 2 with its URL (a cancelled pick stays here)
    if (cur.model.step === 'start' && cur.model.source !== 'new' && cur.fromFolder) { await fromFolder(); return; }
    if (cur.model.step === 'repository' && !cur.projectId) {
      const name = cur.model.name.trim();
      // #632: a new project is created (ready at once, its private remote only when ticked); else imported
      const creating = cur.model.source === 'new';
      let begin;
      if (creating) {
        const data = { name, starts: cur.starts, remote: cur.remote && signedIn().length ? { provider: remoteProvider() } : null, answers: { ...cur.answers } };
        begin = () => api.createOnboarding(data);
      } else {
        const repo = typedRepo();
        cur.model = { ...cur.model, repository: repo };
        begin = () => api.startOnboarding({ name, repo });
      }
      cur.busy = true;
      if (creating) cur.creating = name;
      render();
      try {
        begun(await begin(), name);
      } catch (e) {
        if (!(creating && newFolder.refused(errMsg(e)))) showToast(t(creating ? 'onboarding.new_create_failed' : 'onboarding.start_failed'), errMsg(e));
      } finally {
        if (cur) { cur.busy = false; cur.creating = null; }
        render();
      }
      return;
    }
    if (cur.model.step === 'repository') toAnalysis();
    else if (cur.model.step === 'analysis' && cur.model.source !== 'new') { // #100: Continue starts nothing: workflows defined by hand leave the analysis for later
      cur.model = M.next({ ...cur.model, analyzeLater: !analysisAsked() });
    } else cur.model = M.next(cur.model);
    if (cur.model.step === 'review') loadReview();
    render();
  }

  // step 1's other sources: step 2 with the URL field ready to type in, filled from a picked folder
  function toRepository(fields = {}) {
    cur.model = { ...cur.model, ...fields, source: 'import', step: 'repository' };
    if (!cur.projectId) cur.onboarding = null; // #107: another folder picked after a refused import
    render();
    // a local folder has no URL field to type in: its name takes the focus
    document.getElementById(pickedFolder() ? 'wizard-name' : 'wizard-repo')?.focus?.();
  }

  // a folder on this computer: its file:// URL (a repository is cloned, #98: a plain folder copied) and its name
  async function fromFolder() {
    const folder = await api.pickFolder();
    if (!folder || !cur) return;
    const slashed = String(folder).replace(/\\/g, '/');
    const url = localFolder.fileUrl(slashed);
    localFolder.inspect(url);
    toRepository({ repository: url, name: cur.model.name || slashed.split('/').filter(Boolean).pop() || '' });
  }

  // #632: the Create card and the chips of the create step's questions; true when it was one of them
  function onCreateClick(act, e) {
    if (act === 'source-new') { cur.model = { ...cur.model, source: 'new' }; cur.fromFolder = false; }
    else if (act === 'answer' && !cur.projectId) {
      const chip = e.target.closest('[data-question]');
      cur.answers = { ...cur.answers, [chip.dataset.question]: chip.dataset.value };
    }
    else return false;
    render();
    return true;
  }

  // #632: the create step's fields (name, starts with, the remote's switch and platform); true when it was one
  function onCreateInput(e, id) {
    if (e.target?.dataset?.testid === 'wizard-new-starts') {
      if (e.target.checked) cur.starts = String(e.target.value || 'readme');
    }
    else if (id === 'wizard-new-remote') cur.remote = !!e.target.checked;
    else if (id === 'wizard-new-remote-provider') { cur.remoteProvider = String(e.target.value || '') || null; refreshCreate(); }
    else if (id === 'wizard-new-name') {
      cur.model = { ...cur.model, name: String(e.target.value || '') };
      refreshCreate(); // Next too
    }
    else return false;
    return true;
  }

  // the repository step's clicks (the provider toggle, a pick in the account's repositories): true when handled
  function onRepoClick(act, e) {
    if (act === 'provider') {
      cur.provider = e.target.closest('[data-provider]').dataset.provider;
      render();
      document.getElementById('wizard-repo')?.focus?.();
    }
    else if (act === 'pick-repo') {
      const repo = e.target.closest('[data-repo]').dataset.repo;
      // #739: the typed URL's rule; a name the owner typed stays
      cur.model = { ...cur.model, repository: repoUrl(repo), name: cur.nameTyped ? cur.model.name : M.displayNameFromUrl(repo) };
      if (!cur.projectId) cur.onboarding = null; // #107: another repository after a refused import
      render();
      const nameField = /** @type {HTMLInputElement | null} */ (document.getElementById('wizard-name'));
      if (nameField) nameField.value = cur.model.name;
      document.getElementById('wizard-name')?.focus?.();
    }
    else return false;
    return true;
  }

  // Analyze the repository (only an import offers it); #74: before the analysis started it runs a failed profile
  // too (Retry alone never pays); #101: a refused start gives the step (and the saved picks) back as it was, the toast says why
  async function analyze() {
    const c = cur, before = { mode: c.workflowsMode, later: c.model.analyzeLater };
    c.workflowsMode = 'analyze';
    c.model = { ...c.model, analyzeLater: false };
    const again = jobOf('profile').status === 'failed' && ['analyzing', 'analyzed'].includes(c.onboarding?.status);
    if (await call(() => (again ? api.retryOnboarding(c.projectId) : api.analyzeOnboarding(c.projectId)))) return;
    if (cur !== c || c.workflowsMode !== 'analyze') return; // another wizard, or the owner picked again meanwhile
    c.workflowsMode = before.mode;
    c.model = { ...c.model, analyzeLater: before.later };
    render();
  }

  // a tile picked: a workflow's variant (step 3), the project's kind (the review; #735: as its select's change)
  function onTileClick(act, e) {
    const tile = e.target.closest('[data-act]');
    if (act === 'workflow-pick') cur.workflows = { ...cur.workflows, [tile.dataset.kind]: tile.dataset.value };
    else if (act === 'pick-kind') pickKind(tile.dataset.value);
    else return column.onClick(act); // #142: step 3's column's own (Also use the app's workflows)
    render();
    return true;
  }

  // #122: the review's kind picked (a tile or its select); "Detect from the files" (no value) reads what the files
  // say now, as the Project page does (projects:inputHints' detectedKind: null none, '' unreadable), shown by
  // kindField's detect result (reading meanwhile); a kind picked meanwhile wins
  function pickKind(value) {
    const c = cur;
    c.kind = value || '';
    c.detect = value ? null : { loading: true };
    if (value) return;
    new Promise((resolve) => resolve(api.projectInputHints?.(c.projectId)))
      .then((hints) => (hints && hints.detectedKind === null ? null : hints?.detectedKind || ''), () => '')
      .then((kind) => { if (cur === c && c.detect?.loading) { c.detect = { kind }; render(); } });
  }

  // the clicks that leave the wizard: Finish, Open the city, and (#40) the default awaiting acceptance,
  // which opens on Workflows › Definitions (the onboarding goes on, in the tray)
  function onLeaveClick(act, e) {
    if (act === 'finish') finish();
    else if (act === 'open-city') finish({ city: true });
    else if (act === 'review-accept') { const file = e.target.closest('[data-act]').dataset.file; close(); window.Actions?.call('showWorkflowDefinition', file); }
    else return false;
    return true;
  }

  async function onClick(e) {
    const act = e.target?.closest?.('[data-act]')?.dataset.act;
    if (!act || !cur) return;
    if (act === 'close' || act === 'cancel') close();
    else if (act === 'source-import') { cur.model = { ...cur.model, source: 'import' }; cur.fromFolder = false; render(); }
    else if ([onCreateClick, docs.onClick, onRepoClick, onLeaveClick, onTileClick].some((handled) => handled(act, e))) return;
    else if (act === 'pick-folder') await fromFolder();
    else if (act === 'source-git-url') { cur.fromFolder = false; toRepository(); }
    else if (act === 'source-folder') { cur.model = { ...cur.model, source: 'import' }; cur.fromFolder = true; render(); }
    else if (act === 'create-issue') {
      const button = e.target.closest('[data-act]');
      await createIssue(Number(button.dataset.finding), button.dataset.prioritize !== undefined);
    }
    else if (act === 'next') await next();
    else if (act === 'back') { cur.model = M.back(cur.model); if (!cur.projectId) cur.onboarding = null; render(); } // #107: a refusal stays on step 2
    else if (await onFailureClick(act)) return;
    // #738: the fork suggestion's two choices; the answer (cloned, the fork chosen) moves on to analysis
    else if (FORK_CALLS[act] && cur.projectId) await call(() => api[FORK_CALLS[act]](cur.projectId));
    // #725: the workflows column's two ways in; Analyze the repository starts the analysis (the paid part too; #20: an earlier Skip no longer holds), or runs again a failed profile job
    else if (act === 'workflows-manual') { cur.workflowsMode = 'manual'; render(); }
    // #127: the arrow back to the two ways in; starts nothing, the picks in cur.workflows stay
    else if (act === 'workflows-choose') { cur.workflowsMode = undefined; render(); }
    else if (act === 'workflows-analyze' && cur.projectId) await analyze();
    else if (act === 'setup') openSetup();
  }

  // a failed import's Retry and Edit the URL; true when the click was one of them
  async function onFailureClick(act) {
    if (act === 'retry' && cur.projectId) await call(() => api.retryOnboarding(cur.projectId));
    else if (act === 'retry') { cur.onboarding = null; await next(); } // #107: a refused import, started again
    else if (act === 'edit-repo') {
      // a new import from the same fields; the failed one stays in the tray with its Retry
      cur = { ...cur, projectId: null, onboarding: null, estimate: undefined, profileEstimate: undefined, estimatedAt: undefined, workflowsMode: undefined, manifest: undefined, manifestFor: undefined, repoWorkflows: undefined, alsoApp: false, types: {}, ...freshReview() };
      render();
      document.getElementById('wizard-repo')?.focus?.();
    }
    else return false;
    return true;
  }

  // typing updates the model and the parts that depend on it, never the whole markup (the caret stays)
  function onInput(e) {
    const id = e.target?.id || e.target?.dataset?.testid;
    if (!cur) return;
    if (id === 'wizard-review-idea') { cur.idea = String(e.target.value || ''); return; }
    if (e.target?.dataset?.testid === 'wizard-kind-select') { pickKind(String(e.target.value || '')); render(); root.querySelector('[data-testid="wizard-kind-select"]')?.focus?.(); return; } // #735; #781: "Detected" goes at once
    // #630: the owner's pick of a suggested workflow's variant (kept across renders)
    if (e.target?.dataset?.testid === 'wizard-workflow-select') { cur.workflows = { ...cur.workflows, [e.target.dataset.workflowKind]: String(e.target.value || '') }; return; }
    if (workModel.onInput(e)) { render(); return; } // #633: the work model's radios
    if (column.onTypeInput(e)) { render(); root.querySelector(`[data-testid="${e.target.dataset.testid}"]`)?.focus?.(); return; } // #291: a type's workflow, the focus kept
    if (onCreateInput(e, id) || docs.onInput(e, id)) return;
    // the list only: the caret stays; #122: the blur's change repeats the last input, and a redraw then would drop
    // the click on the repository whose press blurred the filter
    if (id === 'wizard-repo-filter') { const value = String(e.target.value || ''); if (value !== (cur.repoFilter || '')) { cur.repoFilter = value; repoSlot(); } return; }
    if (id === 'wizard-repo' || id === 'wizard-name') onRepoNameInput(e, id);
  }
  function onRepoNameInput(e, id) { // the URL or the name typed: the model, the name that follows it (#739), the list
    const value = String(e.target.value || '');
    cur.model = { ...cur.model, [id === 'wizard-repo' ? 'repository' : 'name']: value };
    // #739: the name follows the URL until the owner types one; cleared, it follows again
    if (id === 'wizard-name') cur.nameTyped = value.trim() !== '';
    else if (!cur.nameTyped) {
      cur.model = { ...cur.model, name: M.displayNameFromUrl(value) };
      const nameField = /** @type {HTMLInputElement | null} */ (document.getElementById('wizard-name'));
      if (nameField) nameField.value = cur.model.name;
    }
    if (id === 'wizard-repo') repoSlot(); // the list marks the repository the typed URL names
    afterRepoInput();
  }

  // what follows the URL or the name typed, in place
  function afterRepoInput() {
    // the provider toggle follows the URL (its buttons keep their place: the caret stays)
    const on = litProvider(); // #122: none for a local path
    for (const id of providers()) {
      const b = document.getElementById(`wizard-provider-${id}`);
      b?.setAttribute?.('aria-pressed', String(on === id));
      b?.classList?.toggle?.('active', on === id);
    }
    const into = document.getElementById('wizard-clone-into');
    if (into) into.textContent = cloneInto();
    // #107: a refused import's error goes once the URL or the name changes (Next works again)
    if (!cur.projectId && cur.onboarding?.status === 'failed') { cur.onboarding = null; root.querySelector?.('[data-testid="wizard-error"]')?.remove?.(); }
    const nextBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('wizard-next'));
    if (nextBtn) nextBtn.disabled = !canNext();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'Tab') window.Dialog?.trap?.(e, root); // #389: Tab stays inside the dialog (dialog.js)
    else if (e.key === 'Enter' && e.target?.tagName === 'INPUT') next();
  }

  function open({ projectId = null, classic = false } = {}) {
    if (!classic && window.ProjectImport?.enabled?.()) return window.ProjectImport.open({ projectId }); // #606: the new import, behind its switch
    opener = document.activeElement || null;
    if (!root) {
      root = document.createElement('div');
      root.setAttribute('id', 'project-wizard');
      root.setAttribute('data-testid', 'project-wizard');
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'project-wizard-title');
      root.className = 'project-wizard';
      root.addEventListener('click', (e) => { if (!resume.onClick(e) && !activity.onClick(e) && !terminal.onClick(e)) onClick(e); }); // #741: the "already exists" notice first; #781: the Backlog's Retry
      root.addEventListener('input', onInput);
      root.addEventListener('change', (e) => { onInput(e); if (cur) resume.save(); }); // #741: a pick made without a render
      root.addEventListener('keydown', onKey);
      root.addEventListener('focusout', (e) => { if (cur?.stale && /** @type {HTMLElement | null} */ (e.target)?.id === 'wizard-review-idea') { cur.stale = false; render(); } });
      document.body.appendChild(root);
    }
    // #389: one overlay at a time (the Setup stays); an opener inside a drawer: the focus the drawer gave back
    window.Dialog?.closeOthers?.(null, { keep: '#setup-modal' });
    if (opener?.closest?.('#drawer, #sup-drawer, #notification-center')) opener = document.activeElement || null;
    // Import is selected when the wizard opens (mock-1); #632: the create step's choices start at mock-3's
    cur = { model: { ...M.initialState(), source: 'import' }, projectId: null, onboarding: null, estimate: undefined, profileEstimate: undefined, estimatedAt: undefined, busy: false, accounts: undefined, repos: {}, starts: 'readme', remote: false, remoteProvider: null, answers: { ...M.CREATE_DEFAULTS }, docs: {}, workflowsMode: undefined, workModel: undefined, nameTyped: false, alsoApp: false, types: {}, ...freshReview() };
    root.hidden = false;
    render();
    tray.refresh(); // #724: hidden while the wizard is open
    root.querySelector('.wizard-panel')?.focus?.();
    loadAccounts();
    loadTaken();
    if (projectId) resume.load(projectId);
  }

  function close() {
    cur = null;
    activity.stop(); // #781
    terminal.stop(); // #140
    tray.refresh(); // #724: back with what still needs attention
    // #741: the open Projects screen reads its cards again (an onboarding closed before Finish reads "not finished")
    if (state.view === 'projects') window.ProjectsView?.refresh?.().catch(() => {});
    if (!root) return;
    root.hidden = true;
    root.innerHTML = '';
    const back = opener;
    opener = null;
    if (back?.isConnected !== false) back?.focus?.();
  }

  // #732: the Projects list (state.projects, read by Analyze, the backlog's pickers, the header) follows the
  // onboarding: read again when a project shows up and at each status change (its clone done: its folder)
  const listedStatus = new Map(); // projectId → the status the list was last read at
  let listReads = 0; // only the latest read applies: an older answer arriving late never wins
  async function refreshProjectList(ev) {
    if (!ev?.projectId || listedStatus.get(ev.projectId) === ev.status) return;
    listedStatus.set(ev.projectId, ev.status);
    const read = ++listReads;
    let list;
    try { list = await api.listProjects(); } catch { return; } // the list stays as it was
    if (read !== listReads || !Array.isArray(list)) return;
    state.projects = list;
    const fresh = list.find((p) => p.id === ev.projectId);
    if (fresh && state.pv?.id === fresh.id && state.pv.project) state.pv.project = { ...state.pv.project, ...fresh };
    window.CurrentProject?.refresh?.();
    if (state.view === 'projects') window.ProjectsView?.render?.(); // the open Projects screen draws its cards again
  }

  if (typeof window.api?.onOnboardingChanged === 'function') {
    window.api.onOnboardingChanged(remember);
    window.api.onOnboardingChanged(refreshProjectList);
  }
  // #726: a live language switch draws the open wizard again, the owner's picks kept (cur.workflows)
  window.I18n?.onChange?.(() => render());

  window.ProjectWizard = {
    analyzing: (projectId) => ACTIVE.includes(states.get(projectId)?.status),
    close,
    fork: FORK_CALLS, // #606: the new import's fork offer and push warning (project-import.js)
    open,
    tray: { name: (pid, name) => names.set(pid, name), refresh: () => tray.refresh() }, // #606: the new import names its project and hides the tray
  };
  window.Actions.register('openProjectWizard', (opts) => open(opts || {})); // Setup's First project step asks for it (setup.js)
})();
