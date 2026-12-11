// #246 characterization, before each front module gets one typed entry: what the page, `npm run check`'s
// `layers` rule and the page typecheck do today, pinned above the contract the refactor changes (the entries,
// packages/contract/page-globals.js, fronts/modules.json's `globals`, scripts/layers.js's exports).
// Seams: the whole page run in a vm (packages/ui-kit/test/renderer-app-harness.js loadApp), the `layers` rule
// of scripts/check.js (runChecks with that rule, `<rule>: <message>` lines) on a fixture repository, and
// `tsc --noEmit -p jsconfig.pages.json` (the posttypecheck script).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const { loadApp } = require('../packages/ui-kit/test/renderer-app-harness');
const { RULES, runChecks } = require('../scripts/check.js');

const LAYERS_RULE = RULES.filter(([name]) => name === 'layers');

// ---- the page's globals -------------------------------------------------------------------------------------

// The globals four modules define on today's page, by `typeof` after the whole page ran (literal snapshot).
const PAGE_GLOBALS = {
  'base/design-kit': {
    function: ['$', 'canRunCommands', 'closeModal', 'commandHint', 'confirmDialog', 'dateOf', 'errMsg', 'esc',
      'fmtCost', 'fmtDur', 'fmtNum', 'fmtRelative', 'followCommandExit', 'missingChannel',
      'onSuggestedCommandExit', 'openModal', 'openToast', 'runOnEngine', 'runSuggestedCommand', 'showToast',
      'timeOf', 'uiLocale'],
    object: ['commandExitListeners'],
    string: ['NEEDS_RESTART', 'NO_TERMINAL_HINT', 'PLAY_ICON'],
  },
  'shell/frame': {
    function: ['agentLabel', 'applyDeveloperMode', 'applyRunEvent', 'applySimulationMode', 'developerMode',
      'drawInto', 'drawItems', 'drawNav', 'finishedPause', 'getTurn', 'groupBox', 'hydrateRun', 'init', 'initAccount', 'initKeepAwake',
      'initNotificationCenter', 'initNotifications', 'isLabView', 'isRunLive', 'itemLabel', 'keepAwakeAvailable',
      'keepDrawnInto', 'labHiddenReason', 'labScreenBlocked', 'labShown', 'liveRuns', 'loadActiveRuns',
      'markupOf', 'navKey', 'navText', 'navigatingDrop', 'ncAgo', 'newRunView',
      'nodesOf', 'notificationDestination', 'onEvent', 'onPauseEvent', 'onSupervisorDecision', 'openGateOf',
      'openArea', 'openNavItem', 'openNextGate', 'openNotification', 'openNotificationTarget', 'openPastRun', 'openSaveAfterAccept',
      'orch', 'paintLabNav', 'paintNav', 'parsedNodes', 'pendingGates', 'pruneRuns', 'railButton', 'railKeys', 'redrawMarkup',
      'reduceEvent', 'refreshKeepAwake', 'refreshUnpushed', 'refreshWorkflowsAcceptance', 'registerView',
      'relabelNav', 'render', 'renderAccount', 'renderHeader', 'renderKeepAwake', 'renderNotificationCount',
      'renderNotificationPanel', 'renderTicking', 'renderWorkspacePaths', 'repaintNodes',
      'reportNotifyContext', 'runEventEffects', 'runInfo', 'runSessionStatus', 'runStepNames',
      'runningElsewhere', 'scheduleActiveSync', 'scheduleRender', 'selectRun', 'selectedView', 'setKeepAwake',
      'setRunView', 'showArea', 'showGateToast', 'showRun', 'showView', 'shownRunId', 'signIn', 'simulationMode',
      'statusLabel', 'takeSnapshot', 'toggleNotificationCenter', 'totals', 'upgradedTail', 'viewAvailable',
      'viewOf', 'wantsSimulation'],
    object: ['ARTIFACT_EVENTS', 'CATEGORIES', 'LABELLED', 'NO_RUN', 'PROJECT_REFRESH_EVENTS',
      'RUN_EVENT_REDUCERS', 'RUN_ROW_EVENTS', 'ViewRegistry', 'drawnMarkups', 'hydrating', 'keepAwake',
      'nav', 'notificationCenter', 'state', 'viewRegistry'],
    string: ['LAB_BADGE', 'RUN_VIEW_KEY', 'USAGE_SCOPE_KEY'],
  },
  'base/run-kit': {
    boolean: ['IS_MAC'],
    function: ['accountTitle', 'activateTab', 'analyzeRun', 'applyProjectHints', 'applyProjectInputs',
      'approxTitle', 'artKindIcon', 'artifactFilter', 'artifactRowHtml', 'askPrStates', 'askWatch',
      'baseNoticeText', 'baseStartedToast', 'canResume', 'capShare', 'checkCodeVersion',
      'checkFailedAppUpdate', 'checkRelease', 'childRunBadges', 'childrenCostHtml', 'choiceDialog',
      'cliBlocked', 'cliName', 'closeDrawer', 'closeSupervisor', 'closeTab', 'closeUsagePopover',
      'confirmGateAnswer', 'confirmInterruptRuns', 'copyFromTerm', 'costByModelHtml', 'costEstimateNote',
      'costInTokens', 'costMarks', 'countBy', 'createXterm', 'defaultAwaitingEntry', 'deferSlowReads',
      'drawRelease', 'drawerChain', 'drawerChoice', 'editRunTitle', 'ensureRunArtifacts', 'ensureRunRepo',
      'fitActive', 'flashTermMsg', 'fmtCostOf', 'fmtSize', 'fmtTok', 'fmtTokCost', 'fmtUsd', 'foldCard',
      'gateAgainstRecommendation', 'gateAnswerText', 'gateAnswers', 'gateBriefHtml', 'gateButtonsHelpHtml',
      'gateCardHtml', 'gateChoiceButtonHtml', 'gateChoices', 'gateCloseFeedback', 'gateDependenciesHtml',
      'gateEnvironmentText', 'gateFacts', 'gateFeedbackHtml', 'gateFeedbackLabel', 'gateFeedbackPlaceholder',
      'gateFooterHtml', 'gateHelpOf', 'gateKeyOf', 'gateNextTurnsHtml', 'gateNotesParts', 'gateOpenFeedback',
      'gateOptionsHtml', 'gatePickOption', 'gatePickedButton', 'gateReportParts', 'gateScenariosHtml',
      'gateShapeOf', 'gateShapeRecommend', 'gateSideHtml', 'gateStatusBadgeHtml', 'gateStatusClass',
      'gateToolsHtml', 'gateTriesChange', 'groupArtifacts', 'hasCap', 'heldSupervisorAnswerHtml',
      'hiddenFromStart', 'highlightJson', 'initCodeBanner', 'initStartDrawer', 'initSupervisorDrawer',
      'initTerminalDock', 'initUsageWidget', 'ioTok', 'isOrchSession', 'isPathInput', 'issueFallbackBadge',
      'issueRefs', 'issuesOfRun', 'keptWorkDialog', 'lastCapture', 'lastOutput', 'loadCliStatus',
      'loadRunListPage', 'loadUsage', 'loadUsageThrottled', 'loadWatch', 'mainField', 'markExited',
      'markdownHtml', 'meterHtml', 'meterRaw', 'monthLabel', 'mountGateScenarios', 'mountGateSides',
      'navRunState', 'navRunsList', 'nestChildRuns', 'newestFirst', 'nextTurnCell', 'nextTurnWords',
      'noteRunMeta', 'onGateTool', 'onRunMeta', 'onWatch', 'oneRunAtATime', 'openDrawer', 'openResumeDialog',
      'openSupervisor', 'openSupervisorForCurrent', 'openTerminal', 'openUsagePopover', 'paintGateApps',
      'parseAmount', 'parseDelimited', 'pasteFields', 'pasteIntoTerm', 'pastedImages', 'pauseRun', 'pctStatus',
      'pickKeys', 'placePopover', 'placeShown', 'planWorst', 'popOutActive', 'prBadge', 'progressAvatar',
      'progressChip', 'projectRunBody', 'providerModel', 'queuePending', 'readInputs', 'readOnlyTerm',
      'recCard', 'refreshRunRow', 'renderAnalysisEstimate', 'renderAwaitingNote', 'renderDelimited',
      'renderDrawerCategories', 'renderDrawerPipeline', 'renderEnvStatus', 'renderJsonText', 'renderNavRuns',
      'renderProjectInfo', 'renderProjectOptions', 'renderRealNote', 'renderRunControls', 'renderRunList',
      'renderRunListsSoon', 'renderScopeToggles', 'renderSpending', 'renderStartChecks', 'renderSupervisor',
      'renderTermTabs', 'renderUsageAll', 'renderUsagePopover', 'renderUsageWidget', 'renderWatch',
      'renderWorkflowOptions', 'renderWorkflowRuns', 'replayPending', 'repoBranchHtml', 'restartApp',
      'resumeEffects', 'resumeFields', 'resumeGateConfirm', 'resumeInputChanges', 'resumeInputFields',
      'resumeInputKeys', 'resumeInputRan', 'resumeInputSelect', 'resumeLimitNote', 'resumeStepHtml',
      'resumeStepLabel', 'resumeStepName', 'robotAvatar', 'runAppCommandHtml', 'runAppConfirmHtml',
      'runAppInstallHtml', 'runAppLabel', 'runAppSavedToast', 'runAppSetupHtml', 'runArtifactsColumn',
      'runColumnsBlock', 'runCostByModel', 'runCostText', 'runDiffTitle', 'runLabel', 'runListRow',
      'runMetaOf', 'runPr', 'runPrBadge', 'runProgressStrip', 'runRecommendation', 'runRepositoryColumn',
      'runTaskBlock', 'runTitle', 'runTitleHtml', 'runningStepsOf', 'runsTableHtml', 'sanitizeHtml',
      'saveWatchPick', 'scenarioLabel', 'selectWorkflow', 'sendStart', 'sendToSupervisorHtml',
      'sendToSupervisorTitle', 'sessionCostCell', 'sessionCostText', 'sessionProviderCell',
      'sessionsCostMarks', 'sessionsTotalRow', 'setCliStates', 'setDockCollapsed', 'setDockHeight',
      'setRunPreview', 'setStartDisabled', 'setUsageScope', 'setWatch', 'shortSha', 'showBaseNotice',
      'showCodeBanner', 'showDock', 'showRestartInterrupted', 'showRunAppSetup', 'showsTokens', 'skipDialog',
      'slugify', 'startRun', 'startRunApp', 'startablePipelines', 'stepName', 'stepsTip', 'stopRun',
      'stopRuns', 'supervisorAnswerHtml', 'supervisorChat', 'termAction', 'termButtons', 'tickRunLists',
      'toggleGateTerminal', 'toggleUsagePopover', 'tokensCell', 'updateRelease', 'usageBusy', 'usageStale',
      'watchPick', 'watchWithSupervisor', 'wireRunCards', 'wireTerminal', 'workflowRunsVisible', 'worstStatus',
      'xtermTheme'],
    number: ['ART_PAGE', 'GATE_MAX_PACKAGES', 'MAX_CHIPS', 'POP_EDGE', 'REPO_PAGE', 'RUN_PAGE'],
    object: ['ANALYSIS_WORKFLOWS', 'ART_KIND', 'CHIP_ROBOT_STATE', 'COST_BY_MODEL_IDS', 'GATE_STATUSES',
      'LOG_KINDS', 'PURIFY', 'RUN_FILTERS', 'SCENARIO_PILL', 'STATUS_RANK', 'STATUS_TEXT', 'SUP_ACTIONS',
      'TOKEN_PARTS', 'avatarCache', 'codeState', 'dock', 'openScenarios', 'prAsked', 'rowTimers',
      'scenarioShots'],
    string: ['ENGINE_SVG', 'LS_KEY', 'PENCIL_SVG', 'PERSON_SVG', 'PIPE', 'RESTART_KEY', 'TERM_HEIGHT_KEY',
      'WATCH_PICK_KEY', 'WATCH_TITLE'],
  },
  'build/run': {
    function: ['askResumed', 'askScratch', 'childRunsCost', 'childRunsCostText', 'childRunsStrip',
      'detailsBlock', 'focusRunGate', 'hasChanges', 'initFullTextPopover', 'inputImagesHtml', 'inputText',
      'inputValueCell', 'liveDuration', 'looksLikePath', 'mountInputImages', 'mountRunEvents',
      'mountSecurityNotes', 'nextTurnMetric', 'onChainBannerClick', 'onPauseBannerClick',
      'onRunActionsMoreClick', 'onRunEventsClick', 'onRunGateClick', 'openRunLog', 'pipelineRunOf',
      'reasoningNote', 'releaseMap', 'renderChainBanner', 'renderDetail', 'renderEvents', 'renderItem',
      'renderPauseBanner', 'renderRunBanner', 'renderRunEventChips', 'renderRunGates', 'renderRunProgressRow',
      'renderRunScreen', 'renderRunSummary', 'renderRunTabRow', 'renderRunTitle', 'renderSessions',
      'renderSteps', 'replayMap', 'resumePausedRun', 'runActionButton', 'runActionPlan', 'runActionsHtml',
      'runActionsMenuHtml', 'runArtifactsPanel', 'runCostDetail', 'runCrumbRef', 'runEventFamily',
      'runEventMatches', 'runEventRow', 'runEventScalar', 'runEventSummary', 'runEventTypeLabel',
      'runEventsMarkup', 'runOnlyWaits', 'runStations', 'runStationsHtml', 'scratchHtml',
      'securityNoteSentKey', 'securityNotesHtml', 'securityNotesOf', 'stepLogs', 'stepsThatDontApply',
      'subagentLabel', 'suiteCardsHtml', 'switchTab', 'testedPillHtml', 'testsPlanHtml'],
    number: ['RUN_EVENTS_MAX_ROWS', 'SUITE_REASONS_SHOWN'],
    object: ['ISSUE_URL_RE', 'PIPE_CATEGORIES', 'RUN_COST_DETAIL_IDS', 'RUN_EVENT_FAMILIES',
      'RUN_EVENT_FAMILY_LABELS', 'RUN_EVENT_SUMMARIES', 'RUN_EVENT_SUMMARY_FIELDS', 'RUN_KEY_INPUTS',
      'RUN_STATION_GLYPH', 'RUN_STATION_PILL', 'chainUi', 'resumedOfRun', 'runEventsView', 'scratchOfRun',
      'sentSecurityNotes'],
  },
};

let app;
const page = () => {
  if (!app) app = loadApp();
  return app;
};

// 816 on main; 823 with cancelChoiceDialog (#511), KeepAwakeLabel, keepAwakeWork and keepAwakeText (#519),
// LabPanel and hideToast (#388), Dialog (#389); 824 with openHomeRun (#566: Home opens a document's gate in Documents);
// 826 with the import rules and their data (#595, packages/shared/import-rules*.js);
// 827 with Question (#591: the UI kit's question component);
// 828 with SecurityFindingState (#597: the finding rules the Security tab and the project grades share);
// 829 with OracleReadyAnswers (#602: the Oracle's ready answers beside a question);
// 831 with ProjectBranches and renderHotfixBranches (#611: packages/shared/project-branches.js, the Start panel's hotfix note);
// 833 with ProjectImport and ProjectImportScreens (#606: the full-screen project import, behind its switch);
// 840 with the bar of areas and their menu (#622: view-registry.js draws them, navGroupBox gone);
// 841 with paintNoProject (#622: the project page's state with no project chosen);
// 838 once the old dialog left (#607: the ProjectWizard* globals out, the ProjectImport* parts in)
// 839 with runWaitText (#646: the run's header says what it waits for and since when)
test('#246 the whole page runs without errors and adds 839 globals to the window', () => {
  const full = page();
  assert.equal(full.errors.length, 0, full.errors.map((e) => `${e.script}: ${e.message}`).join('\n'));
  const before = new Set(Object.keys(loadApp({ only: () => false }).sandbox));
  const added = Object.keys(full.sandbox).filter((k) => !before.has(k));
  assert.equal(added.length, 839);
});

for (const [mod, byType] of Object.entries(PAGE_GLOBALS)) {
  test(`#246 the page defines the globals of ${mod} with today's types`, () => {
    const wrong = [];
    for (const [type, names] of Object.entries(byType)) {
      for (const name of names) {
        const got = page().run(`typeof ${name}`);
        if (got !== type) wrong.push(`${name}: ${got} (expected ${type})`);
      }
    }
    assert.deepEqual(wrong, []);
  });
}

test('#246 the shared models\' globals and window.api are on the page', () => {
  const types = ['I18n', 't', 'TimeZone', 'RoadmapModel', 'window.api'].map((g) => `${g}:${page().run(`typeof ${g}`)}`);
  assert.deepEqual(types, ['I18n:object', 't:function', 'TimeZone:object', 'RoadmapModel:object', 'window.api:object']);
});

// ---- npm run check's `layers` rule --------------------------------------------------------------------------

test('#246 the layers rule of npm run check finds nothing on this repository', async () => {
  assert.deepEqual(await runChecks(ROOT, LAYERS_RULE), []);
});

const MODULES = {
  about: 'fixture',
  modules: {
    'zz/models': { layer: 0, files: ['packages/shared/**'], globals: [], channels: [] },
    'zz/kit': { layer: 1, files: ['packages/ui-kit/zz-kit.js', 'packages/ui-kit/package.json'], globals: [], channels: [] },
    'zz/frame': { layer: 2, files: ['packages/ui-kit/zz-frame.js'], globals: [], channels: [] },
    'zz/screen-ai': { layer: 4, files: ['fronts/ai/**'], globals: [], channels: [] },
    'zz/screen-build': { layer: 4, files: ['fronts/build/**'], globals: [], channels: [] },
    'zz/page': { layer: 5, files: ['apps/desktop/renderer/**', 'fronts/modules.json'], globals: [], channels: [] },
  },
};
const SCRIPTS = ['packages/shared/zz-model.js', 'packages/ui-kit/zz-kit.js', 'packages/ui-kit/zz-frame.js', 'fronts/ai/zz-a.js', 'fronts/build/zz-b.js'];
const DEFAULTS = {
  'packages/shared/zz-model.js': 'function zzModel(x) { return x; }\nif (typeof module !== \'undefined\') module.exports = { zzModel };\n',
  'packages/ui-kit/zz-kit.js': 'function zzPill(s) { return String(s); }\n',
  'packages/ui-kit/zz-frame.js': 'function zzEsc(s) { return String(s); }\n',
  'fronts/ai/zz-a.js': 'function zzOpenA() { return 1; }\n',
  'fronts/build/zz-b.js': 'function zzOpenB() { return 2; }\n',
};

// a fixture repository whose app page loads SCRIPTS, with `files` replacing the defaults
function tree(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'module-globals-246-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const html = `<!doctype html>\n<html><body>\n${SCRIPTS.map((s) => `<script src="../../../${s}"></script>`).join('\n')}\n</body></html>\n`;
  const all = {
    'package.json': JSON.stringify({ name: 'fixture', workspaces: ['packages/*', 'fronts/*'] }),
    'packages/engine/package.json': JSON.stringify({ name: '@craftorio/engine' }),
    'packages/shared/package.json': JSON.stringify({ name: '@craftorio/shared' }),
    'packages/ui-kit/package.json': JSON.stringify({ name: '@craftorio/ui-kit' }),
    'fronts/ai/package.json': JSON.stringify({ name: '@craftorio/front-ai', craftorio: { front: 'ai' } }),
    'fronts/build/package.json': JSON.stringify({ name: '@craftorio/front-build', craftorio: { front: 'build' } }),
    'fronts/modules.json': JSON.stringify(MODULES, null, 2),
    'apps/desktop/renderer/index.html': html,
    ...DEFAULTS,
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    const abs = path.join(dir, ...file.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return dir;
}

// the fixture's `layers:` lines that are about its own zz- files
const fixtureLines = async (dir) => (await runChecks(dir, LAYERS_RULE)).filter((l) => l.includes('zz'));

test('#246 a fixture whose scripts read no other module\'s global passes the layers rule', async (t) => {
  assert.deepEqual(await fixtureLines(tree(t)), []);
});

test('#246 a kit script reading a frame global is one `layers:` line naming the reader, the definer, the global and both modules', async (t) => {
  const dir = tree(t, { 'packages/ui-kit/zz-kit.js': 'function zzPill(s) {\n  return zzEsc(s);\n}\n' });
  const lines = await fixtureLines(dir);
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.equal(lines[0].startsWith('layers: '), true, lines[0]);
  for (const part of ['packages/ui-kit/zz-kit.js:2', 'packages/ui-kit/zz-frame.js', 'zzEsc', 'zz/kit', 'zz/frame']) {
    assert.equal(lines[0].includes(part), true, `the line names ${part}: ${lines[0]}`);
  }
});

test('#246 a screen reading a sibling screen\'s global is one `layers:` line naming both screens', async (t) => {
  const dir = tree(t, { 'fronts/ai/zz-a.js': 'function zzOpenA() { return zzOpenB(); }\n' });
  const lines = await fixtureLines(dir);
  assert.equal(lines.length, 1, lines.join('\n'));
  for (const part of ['fronts/ai/zz-a.js', 'fronts/build/zz-b.js', 'zzOpenB', 'zz/screen-ai', 'zz/screen-build']) {
    assert.equal(lines[0].includes(part), true, `the line names ${part}: ${lines[0]}`);
  }
});

test('#246 reading a name no page script defines (a browser global, a misspelling) is no finding', async (t) => {
  const dir = tree(t, { 'fronts/ai/zz-a.js': 'function zzOpenA() { return document.title + zzNowhere() + localStorage.length; }\n' });
  assert.deepEqual(await fixtureLines(dir), []);
});

test('#246 a name the reading script declares itself is no read of another module\'s global', async (t) => {
  const dir = tree(t, { 'fronts/ai/zz-a.js': 'function zzOpenA() { const zzOpenB = () => 3; return zzOpenB(); }\n' });
  assert.deepEqual(await fixtureLines(dir), []);
});

// ---- the page typecheck -------------------------------------------------------------------------------------

test('#246 the page typecheck (tsc -p jsconfig.pages.json) passes and covers the contract, the kit, the frame and the screens', () => {
  const tsc = require.resolve('typescript/bin/tsc');
  const ok = spawnSync(process.execPath, [tsc, '--noEmit', '-p', 'jsconfig.pages.json'], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`.slice(0, 4000));
  const list = spawnSync(process.execPath, [tsc, '--listFilesOnly', '-p', 'jsconfig.pages.json'], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  assert.equal(list.status, 0, list.stderr);
  const files = list.stdout.split(/\r?\n/).filter(Boolean).map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
  for (const f of ['packages/contract/page-globals.js', 'packages/ui-kit/agent-chat.js', 'packages/ui-kit/app.js','fronts/build/views/backlog/backlog.js']) {
    assert.equal(files.includes(f), true, `the page typecheck covers ${f}`);
  }
});
