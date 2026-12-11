/* global api, developerMode, errMsg, loadCliStatus, showToast, state, t */
// @ts-check
// #606: the new project import, part 1 (craftorio-docs assets/issues/project-import/: mockup.html, layout.md): choosing
// the project, the reading while the person waits (the Oracle along, #599's facts as they are read) and "What I
// understood". window.ProjectImport = { close(), enabled(), isOpen(), open({ projectId? }) }.
// - The switch: enabled() is Developer mode and the setting newProjectImport (Settings › Advanced) both on; then every
//   New project entry (ProjectWizard.open: Projects › New project, a card's Continue, the Setup's First project) opens
//   this import instead of today's wizard (project-wizard.js), which stays until the questions (the next part) are done.
// - #project-import (data-testid="project-import"): a <section> named by its one h1 (#project-import-title) that takes
//   the whole window under the title bar, not a dialog (no role="dialog", no aria-modal); data-screen = choose | folder
//   | reading | understood, one thing at a time. Escape never discards it; import-back goes one screen back (from the
//   reading: a new choice, the started import stays in the progress tray); import-later closes it while the onboarding
//   goes on (the tray, project-wizard-tray.js, shows it: hidden while the import is open).
// - choose: GitHub first (api.onboardingAccounts, then api.onboardingRepos of each signed-in account), the filter, any
//   git address, a folder, a new empty project (api.createOnboarding, its folder name taken: project-wizard-new-folder.js);
//   api.startOnboarding({ name, repo }) answers: refused (no projectId) → import-error here, the address kept; a
//   finished project of that repository → "already a project"; else the reading.
// - reading → understood: the engine's state (api.onOnboardingChanged); the fork offer and the push warning call the
//   wizard's channels (ProjectWizard.fork: forkOnboarding, workLocallyOnboarding, switchToSshOnboarding, setupGitOnboarding).
// - Leaving and coming back: the screen and the picks (picks.corrections: { <fact key>: text }) are saved with the
//   project at each change (api.saveOnboardingWizard, once the project exists); open({ projectId }) reads
//   api.onboardingStatus(projectId).wizard and goes on from there (the engine takes OnboardingModel.IMPORT_STEPS; no
//   step of its own saved: the reading, a new project's understood). A step of today's wizard (repository with picks |
//   analysis | review) opens today's wizard; 'repository' with no picks is where the engine starts every onboarding.
//   That's right (import-confirm) saves the picks and hands the project to today's wizard at its workflows step until
//   the questions exist (its resume keeps picks.corrections).
// - The name shown (shownName()) is the repository's own ("loja-web") while the project has the name read from its
//   address ("Loja Web", the record's, #739), else the name the person typed.
// - No AI CLI ready on this computer (loadCliStatus, SetupModel.noAgentReady) is said as a failed AI job is (import-no-ai).
// - Focus: a new screen moves it to its h1 (tabindex="-1"); a redraw of the same screen puts it back on the control
//   that had it.
// The markup: project-import-screens.js. Reused from the wizard: project-wizard-repos.js (the filter's rules),
// project-wizard-folder.js (a folder's state), project-wizard-new-folder.js (a name taken), project-wizard-terminal.js.
// Uses app.js globals (api, developerMode, errMsg, showToast, state, t), start-drawer.js's loadCliStatus,
// window.OnboardingModel, window.Platforms and window.SetupModel.

(function () {
  const CLASSIC = ['repository', 'analysis', 'review'];

  let root = null;
  let shown = null; // the screen drawn last: a new one moves the focus to its title
  /** @type {any} the open import's state; null when closed */
  let cur = null;
  /** @type {any} */
  let parts = null;
  const sent = new Map(); // projectId → the last step and picks saved (JSON)
  const M = () => window.OnboardingModel;
  const saved = () => M().IMPORT_STEPS; // the import's own steps, saved with the project
  // a step of today's wizard takes the project; the engine starts every onboarding at 'repository' with no picks,
  // which is a new import's start, not a wizard's step
  const classic = (/** @type {any} */ w) => CLASSIC.includes(w?.step) && !(w.step === 'repository' && !Object.keys(w.picks || {}).length);
  const platformById = (/** @type {string} */ id) => window.Platforms?.findPlatform?.(id) || null;
  const repoUrl = (/** @type {string} */ name) => `https://${platformById(cur.provider)?.host || ''}/${name}`;

  // the wizard's modules load after this file (the page's order): made at the first opening
  function setup() {
    if (parts) return parts;
    const repos = window.ProjectWizardRepos({ cur: () => cur, pickedProvider: () => cur.provider, platformById, repoUrl });
    const folder = window.ProjectWizardFolder({ cur: () => cur, render: () => render() });
    const newFolder = window.ProjectWizardNewFolder({ cur: () => cur });
    const terminal = window.ProjectWizardTerminal({ cur: () => cur, jobOf: (/** @type {string} */ id) => cur?.onboarding?.jobs?.[id] || {}, jobs: M().ONBOARDING_JOBS, renderSoon: () => render(), ids: { toggle: 'import-terminal', log: 'import-terminal-log' } });
    const screens = window.ProjectImportScreens({ canNext: () => canNext(), cur: () => cur, folder, nameTaken: () => nameTaken(), newFolder, repos, shownName: () => shownName(), terminal });
    parts = { folder, newFolder, repos, screens, terminal };
    return parts;
  }

  const enabled = () => typeof developerMode === 'function' && developerMode() && !!state?.settings?.newProjectImport;
  const isOpen = () => !!cur && !!root && !root.hidden;

  function fresh() {
    return {
      screen: 'choose', mode: null, provider: window.Platforms.DEFAULT_PLATFORM, accounts: undefined, repos: {},
      filter: '', url: '', submitted: '', model: { name: '', source: 'import', repository: '' }, nameTyped: false,
      projectId: null, onboarding: null, error: null, exists: null, busy: false, loading: false, folderPath: '', folderState: null,
      corrections: {}, correcting: null, repoWorkflows: undefined, takenRepos: new Set(), taken: [], terminalOpen: false, noAgent: false,
    };
  }

  // ---- what can go on -------------------------------------------------------------------------------------------

  // a new project's name: its folder holds a clone (or the engine refused it), or a project already has it (today's
  // wizard numbers the folder instead, #108)
  const nameTaken = () => parts.newFolder.taken() || (!!cur.model.name.trim() && (cur.taken || []).includes(M().slugify(cur.model.name)));

  function shownName() {
    const { name, repository } = cur.model;
    return repository && name === M().displayNameFromUrl(repository) ? M().repoShortName(repository) : name;
  }

  function canContinue() {
    if (!cur || cur.busy || !cur.model.name.trim()) return false;
    if (cur.mode === 'new') return !nameTaken();
    return !!cur.folderPath.trim() && !['unknown', 'reading'].includes(parts.folder.state()) && !parts.folder.blocks();
  }
  // the reading goes on once the clone is there (a fork offer waits for the person's choice)
  const canNext = () => !!cur?.projectId && M().CLONED.includes(cur.onboarding?.status) && !M().forkPending(cur.onboarding);

  // ---- drawing ----------------------------------------------------------------------------------------------------

  // the focused control, to find it again once the screen is drawn anew: its id, else its test id and the key or
  // repository that tells it from its siblings
  function focusedMark() {
    const el = /** @type {HTMLElement | null} */ (document.activeElement);
    if (!el || el === root || !root.contains?.(el)) return null;
    return { id: el.id || '', testid: el.dataset?.testid || '', key: el.dataset?.key || el.dataset?.repo || '' };
  }

  /** @param {{ id: string, testid: string, key: string } | null} mark */
  function refocus(mark) {
    if (!mark) return;
    try {
      const same = (/** @type {any} */ el) => (el.dataset?.key || el.dataset?.repo || '') === mark.key;
      const el = mark.id ? document.getElementById(mark.id)
        : mark.testid ? [...root.querySelectorAll(`[data-testid="${mark.testid}"]`)].find(same) : null;
      el?.focus?.();
    } catch { /* a control gone with the new screen */ }
  }

  function render() {
    if (!cur || !root) return;
    const { screens, terminal } = parts;
    const moved = shown !== cur.screen;
    const mark = moved ? null : focusedMark();
    shown = cur.screen;
    root.setAttribute('data-screen', cur.screen);
    root.innerHTML = `${screens.header()}<div class="pi-body">${screens[cur.screen]()}</div>`;
    paintSlots();
    // a new screen: the focus on its title (a screen reader says where the person is); else back where it was
    if (moved) focus('project-import-title');
    else refocus(mark);
    save();
    terminal.scroll();
  }

  // the parts typing changes, written in place (the caret stays): the repository list, the name's note, the actions
  function paintSlots() {
    if (!cur || !root) return;
    const html = String(root.innerHTML || '');
    const slot = (/** @type {string} */ id, /** @type {() => string} */ fill) => {
      if (!html.includes(`id="${id}"`)) return;
      const el = document.getElementById(id);
      if (el) el.innerHTML = fill();
    };
    slot('import-repo-slot', parts.screens.repoList);
    slot('import-name-note', parts.screens.nameNote);
    slot('import-actions', () => parts.screens.actions(canContinue()));
  }

  const focus = (/** @type {string} */ id) => document.getElementById(id)?.focus?.();

  // ---- saving and coming back ---------------------------------------------------------------------------------------

  const picks = () => ({ corrections: { ...cur.corrections }, name: cur.model.name, repository: cur.model.repository, source: cur.model.source });

  const snapshot = () => ({ step: cur.screen, picks: picks() });
  const markSaved = () => sent.set(cur.projectId, JSON.stringify(snapshot()));

  function save() {
    if (!cur?.projectId || cur.loading || !saved().includes(cur.screen)) return;
    const snap = snapshot();
    const key = JSON.stringify(snap);
    if (sent.get(cur.projectId) === key) return;
    sent.set(cur.projectId, key);
    const projectId = cur.projectId;
    // a failed save never stops the import: the next change sends it again
    Promise.resolve().then(() => api.saveOnboardingWizard({ projectId, ...snap })).catch(() => { if (sent.get(projectId) === key) sent.delete(projectId); });
  }

  /** the saved screen and picks onto the import @param {any} wizard */
  function apply(wizard) {
    const p = wizard?.picks && typeof wizard.picks === 'object' ? wizard.picks : {};
    if (p.corrections && typeof p.corrections === 'object') cur.corrections = { ...p.corrections };
    if (typeof p.name === 'string' && p.name) { cur.model.name = p.name; cur.nameTyped = true; }
    if (typeof p.repository === 'string' && p.repository) cur.model.repository = p.repository;
    if (p.source === 'new' || p.source === 'import') cur.model.source = p.source;
    // no step of its own saved: a new project has nothing to read (what it is goes on at once), an import reads
    const own = saved().includes(wizard?.step);
    cur.screen = own ? wizard.step : cur.model.source === 'new' ? 'understood' : 'reading';
    // only what the engine gave back counts as saved: a first screen is still to send (with the source it came from)
    if (own) markSaved();
    else sent.delete(cur.projectId);
  }

  // today's wizard takes the project (a step of its own saved, or That's right)
  function toWizard(projectId) {
    close();
    window.ProjectWizard?.open?.({ projectId, classic: true });
  }

  async function resume(projectId) {
    const mine = cur;
    cur.projectId = projectId;
    cur.loading = true;
    cur.screen = 'reading';
    render();
    let status = null;
    try { status = await api.onboardingStatus(projectId); } catch (e) { showToast(t('onboarding.action_failed'), errMsg(e)); }
    if (cur !== mine) return;
    cur.loading = false;
    if (status && typeof status === 'object') cur.onboarding = { ...status, projectId };
    if (classic(status?.wizard)) { toWizard(projectId); return; }
    apply(status?.wizard);
    if (!cur.model.name) cur.model.name = (state?.projects || []).find((/** @type {any} */ p) => p.id === projectId)?.name || '';
    if (!status) markSaved(); // not read: the default screen never overwrites what the engine keeps
    window.ProjectWizard?.tray?.name?.(projectId, shownName() || projectId);
    afterScreen();
  }

  // ---- the engine -------------------------------------------------------------------------------------------------

  /** the engine's state: the open import's project only @param {any} s */
  function remember(s) {
    if (!cur || !s?.projectId || s.projectId !== cur.projectId || cur.loading) return;
    cur.onboarding = s;
    if (cur.correcting) return; // the line being corrected keeps its caret: Done or Cancel draws what came
    if (cur.screen === 'understood') loadRepoWorkflows();
    render();
    parts.terminal.follow();
  }

  // a channel's answer is the engine's new state; a refusal says why in a toast
  async function call(/** @type {() => any} */ fn) {
    cur.busy = true;
    render();
    try { remember(await fn()); } catch (e) { showToast(t('onboarding.action_failed'), errMsg(e)); } finally { if (cur) { cur.busy = false; render(); } }
  }

  // gh / glab's sign-in, then each signed-in account's repositories (as the wizard reads them)
  async function loadAccounts() {
    const mine = cur;
    const accounts = await Promise.resolve().then(() => api.onboardingAccounts()).catch(() => null);
    if (cur !== mine || !Array.isArray(accounts)) return;
    cur.accounts = accounts;
    paintSlots();
    await Promise.all(accounts.filter((a) => a.signedIn).map(async (a) => {
      const list = await Promise.resolve().then(() => api.onboardingRepos(a.provider)).catch(() => null);
      if (cur !== mine) return;
      cur.repos[a.provider] = Array.isArray(list) ? list : [];
      paintSlots();
    }));
  }

  // the AI CLIs of this computer: none ready is said on the screens (not read: nothing is said)
  async function loadAgents() {
    const mine = cur;
    const tools = await loadCliStatus();
    if (cur !== mine || !window.SetupModel?.noAgentReady(tools)) return;
    cur.noAgent = true;
    if (['reading', 'understood'].includes(cur.screen) && !cur.correcting) render();
  }

  // the projects already in Craftorio: their repositories (listed as taken) and folders (a new project's name taken)
  async function loadProjects() {
    const mine = cur;
    const list = await Promise.resolve().then(() => api.listProjects()).catch(() => null);
    if (cur !== mine || !Array.isArray(list)) return;
    parts.newFolder.remember(list);
    cur.takenRepos = new Set(list.map((p) => window.Platforms?.parseRepoUrl?.(p.repo)).filter(Boolean).map((/** @type {any} */ r) => `${r.host}/${r.path}`.toLowerCase()));
    paintSlots();
  }

  // #142: the repository's own workflows (the understood screen's workflows line)
  function loadRepoWorkflows() {
    const mine = cur;
    const projectId = cur.projectId;
    if (!projectId || cur.repoWorkflows !== undefined || typeof api.listWorkflows !== 'function') return;
    cur.repoWorkflows = null;
    Promise.resolve().then(() => api.listWorkflows({ projectId, repositoryOnly: true })).catch(() => [])
      .then((list) => { if (cur !== mine) return; cur.repoWorkflows = Array.isArray(list) ? list : []; if (!cur.correcting) render(); });
  }

  function afterScreen() {
    if (cur.screen === 'understood') loadRepoWorkflows();
    render();
    parts.terminal.follow();
  }

  // ---- starting the import ----------------------------------------------------------------------------------------

  /** the engine's answer to a start or a create: refused, a project that exists, or the reading @param {any} answer @param {string} name */
  function started(answer, name) {
    if (answer?.status === 'failed' && !answer.projectId) { cur.error = answer; render(); return; }
    if (answer?.exists) { cur.exists = answer.projectId; render(); return; }
    if (!answer?.projectId) { cur.error = { code: 'failed' }; render(); return; }
    cur.projectId = answer.projectId;
    cur.onboarding = answer;
    cur.model.name = name;
    window.ProjectWizard?.tray?.name?.(answer.projectId, shownName());
    if (classic(answer.wizard)) { toWizard(answer.projectId); return; }
    apply(answer.wizard);
    afterScreen();
  }

  /** @param {string} repo @param {string} name */
  async function begin(repo, name) {
    if (!repo || !name || cur.busy) return;
    const mine = cur;
    Object.assign(cur, { busy: true, error: null, exists: null, submitted: cur.url });
    cur.model = { ...cur.model, name, repository: repo };
    render();
    let answer;
    try { answer = await api.startOnboarding({ name, repo }); } catch (e) { answer = { status: 'failed', code: 'failed', reason: errMsg(e) }; }
    if (cur !== mine) return;
    cur.busy = false;
    started(answer, name);
  }

  async function create() {
    if (!canContinue()) return;
    const mine = cur;
    const name = cur.model.name.trim();
    Object.assign(cur, { busy: true, error: null });
    render();
    try {
      const answer = await api.createOnboarding({ name, starts: 'readme', remote: null, answers: { ...M().CREATE_DEFAULTS } });
      if (cur !== mine) return;
      cur.busy = false;
      started(answer, name);
    } catch (e) {
      if (cur !== mine) return;
      cur.busy = false;
      if (!parts.newFolder.refused(errMsg(e))) cur.error = { code: 'failed', reason: errMsg(e) };
      render();
      focus('import-name');
    }
  }

  // a folder typed (and left) or chosen: what it is, read by the engine (its file:// URL, ProjectWizardFolder.fileUrl);
  // its name follows unless one was typed
  function inspectFolder() {
    const path = cur.folderPath.trim();
    if (!path) return;
    const url = parts.folder.fileUrl(path);
    if (cur.folderState?.url === url) return;
    cur.model = { ...cur.model, repository: url, source: 'import', name: cur.nameTyped ? cur.model.name : path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '' };
    cur.error = null;
    parts.folder.inspect(url);
    render();
  }

  // ---- the person's clicks -------------------------------------------------------------------------------------------

  function back() {
    if (cur.screen === 'understood') { cur.screen = 'reading'; cur.correcting = null; afterScreen(); return; }
    if (cur.screen === 'reading') { // a new choice: the started import goes on in the progress tray
      const { accounts, noAgent, repos, takenRepos, taken, takenFolders, recordFolders, provider } = cur;
      cur = { ...fresh(), accounts, noAgent, repos, takenRepos, taken, takenFolders, recordFolders, provider };
      parts.terminal.stop();
      render();
      return;
    }
    if (cur.screen === 'folder' || cur.mode === 'new') {
      Object.assign(cur, { screen: 'choose', mode: null, error: null, exists: null, nameTyped: false, folderPath: '', folderState: null });
      cur.model = { name: '', source: 'import', repository: '' };
      render();
      return;
    }
    close();
  }

  function finishCorrection() {
    const key = cur.correcting?.key;
    if (!key) return;
    const text = String(cur.correcting.text || '').trim();
    if (text) cur.corrections = { ...cur.corrections, [key]: text };
    cur.correcting = null;
    render();
  }

  // That's right: the picks saved, then today's wizard on its workflows step (until the questions, the next part)
  async function confirm() {
    const projectId = cur.projectId;
    if (!projectId || cur.busy) return;
    const mine = cur;
    cur.busy = true;
    render();
    try {
      await api.saveOnboardingWizard({ projectId, step: 'analysis', picks: picks() });
    } catch (e) {
      if (cur === mine) { cur.busy = false; render(); }
      showToast(t('onboarding.action_failed'), errMsg(e));
      return;
    }
    sent.delete(projectId);
    if (cur === mine) toWizard(projectId);
  }

  // each data-act of the screens and what it does (btn is the clicked control)
  /** @type {Record<string, (btn: HTMLElement) => any>} */
  const ACTIONS = {
    back: () => back(),
    later: () => close(),
    provider: (btn) => { cur.provider = btn.dataset.provider; render(); },
    'pick-repo': async (btn) => { const repo = repoUrl(btn.dataset.repo || ''); if (btn.dataset.taken !== 'true') await begin(repo, M().displayNameFromUrl(repo)); },
    'url-continue': async () => { const repo = parts.repos.typedRepo(cur.url); await begin(repo, M().displayNameFromUrl(repo)); },
    'use-folder': () => { Object.assign(cur, { screen: 'folder', error: null, exists: null }); render(); focus('import-folder-path'); },
    'new-empty': () => { cur.mode = 'new'; cur.error = null; cur.model = { ...cur.model, source: 'new', name: '' }; render(); focus('import-name'); },
    'pick-folder': async () => { const path = await api.pickFolder(); if (path && cur) { cur.folderPath = String(path); inspectFolder(); } },
    continue: async () => { if (cur.mode === 'new') await create(); else if (canContinue()) await begin(cur.model.repository, cur.model.name.trim()); },
    'open-existing': (btn) => { const id = btn.dataset.project; close(); window.Actions?.call('openProject', id); },
    retry: async () => { if (cur.projectId) await call(() => api.retryOnboarding(cur.projectId)); },
    next: () => { if (canNext()) { cur.screen = 'understood'; afterScreen(); } },
    correct: (btn) => { const key = btn.dataset.key || ''; cur.correcting = { key, text: cur.corrections[key] ?? '' }; render(); focus('import-correct-input'); },
    'correct-done': () => finishCorrection(),
    'correct-cancel': () => { cur.correcting = null; render(); },
    'review-accept': (btn) => { const file = btn.dataset.file; close(); window.Actions?.call('showWorkflowDefinition', file); },
    confirm: () => confirm(),
  };

  async function onClick(e) {
    if (!cur) return;
    const btn = e.target?.closest?.('[data-act]');
    const act = btn?.dataset?.act;
    if (!act || parts.terminal.onClick(e)) return;
    const fork = window.ProjectWizard?.fork?.[act];
    if (Object.prototype.hasOwnProperty.call(ACTIONS, act)) await ACTIONS[act](btn);
    else if (fork && cur.projectId) await call(() => api[fork](cur.projectId));
  }

  // typing changes the state and only the parts that follow it (the caret stays). A field left unchanged draws nothing:
  // its change event comes between the press and the release on a button, and a button drawn anew loses that click
  function onInput(e) {
    if (!cur) return;
    const id = e.target?.id || '';
    const value = String(e.target?.value ?? '');
    if (id === 'import-repo-filter') { if (value !== cur.filter) { cur.filter = value; paintSlots(); } }
    else if (id === 'import-url') {
      cur.url = value;
      if (cur.error && value !== cur.submitted) { cur.error = null; root.querySelector?.('[data-testid="import-error"]')?.remove?.(); }
    }
    else if (id === 'import-folder-path') { if (value !== cur.folderPath) cur.folderPath = value; if (e.type !== 'input') inspectFolder(); }
    else if (id === 'import-name') { if (value !== cur.model.name) { cur.model = { ...cur.model, name: value }; cur.nameTyped = value.trim() !== ''; paintSlots(); } }
    else if (id === 'import-correct-input' && cur.correcting) cur.correcting.text = value;
  }

  // Enter goes on from a field; the arrows walk the repository list; Escape leaves a correction, never the import
  function onKey(e) {
    if (!cur) return;
    const id = e.target?.id || '';
    if (e.key === 'Enter' && id === 'import-url') { e.preventDefault?.(); onClick({ target: root.querySelector('[data-act="url-continue"]') }); }
    else if (e.key === 'Enter' && id === 'import-name') { e.preventDefault?.(); onClick({ target: root.querySelector('[data-act="continue"]') }); }
    else if (e.key === 'Enter' && id === 'import-correct-input') { e.preventDefault?.(); finishCorrection(); }
    else if (e.key === 'Escape' && id === 'import-correct-input') { cur.correcting = null; render(); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target?.closest?.('[data-testid="import-repo"]')) {
      e.preventDefault?.();
      const items = [...root.querySelectorAll('[data-testid="import-repo"]:not([disabled])')];
      const at = items.indexOf(e.target.closest('[data-testid="import-repo"]'));
      items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus?.();
    }
  }

  // ---- opening and closing --------------------------------------------------------------------------------------------

  /** @param {{ projectId?: string | null }} [opts] */
  function open({ projectId = null } = {}) {
    setup();
    if (!root) {
      root = document.createElement('section');
      root.setAttribute('id', 'project-import');
      root.setAttribute('data-testid', 'project-import');
      root.setAttribute('aria-labelledby', 'project-import-title');
      root.className = 'project-import';
      root.addEventListener('click', onClick);
      root.addEventListener('input', onInput);
      root.addEventListener('change', onInput);
      root.addEventListener('focusout', (e) => { if (/** @type {HTMLElement | null} */ (e.target)?.id === 'import-folder-path') onInput(e); });
      root.addEventListener('keydown', onKey);
      document.body.appendChild(root);
    }
    window.Dialog?.closeOthers?.(null, { keep: '#setup-modal' });
    cur = fresh();
    shown = null;
    root.hidden = false;
    render();
    window.ProjectWizard?.tray?.refresh?.(); // hidden while the import is open
    loadAccounts();
    loadAgents();
    loadProjects();
    if (projectId) resume(projectId);
    else focus('import-repo-filter');
  }

  function close() {
    cur = null;
    parts?.terminal.stop();
    if (root) { root.hidden = true; root.innerHTML = ''; }
    window.ProjectWizard?.tray?.refresh?.(); // back with the import that goes on
    if (state?.view === 'projects') window.ProjectsView?.refresh?.()?.catch?.(() => {});
  }

  if (typeof window.api?.onOnboardingChanged === 'function') window.api.onOnboardingChanged(remember);
  window.I18n?.onChange?.(() => render()); // a live language switch draws the open screen again

  window.ProjectImport = {
    close,
    enabled,
    isOpen,
    open,
  };
})();
