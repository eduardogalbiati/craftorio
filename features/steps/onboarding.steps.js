// Steps of fronts/build/features/project-wizard/*/onboarding-*.feature (#221 sub-suites; #641, onboarding step 4 of docs/work/first-project-onboarding/plan.md):
// the new-project wizard (fronts/build/views/projects/project-wizard.js) and the onboarding's progress
// tray. Opening the app reuses app.steps.js ("the app is open").
//
// What the screens expose (the renderer's contract for these steps), skills/ui-conventions:
// - data-testid="project-wizard": the wizard; its steps carry data-step="start|repository|analysis|review",
//   the current one aria-current="step";
// - wizard-source-import / wizard-source-new: step 1's cards; wizard-next / wizard-back / wizard-close;
// - wizard-repo, wizard-name: step 2's inputs; wizard-provider; wizard-import-status;
// - wizard-error (data-error="no-access" | "clone-failed"), with a role="button" named /Retry/;
//   wizard-cli-warning (gh / glab missing: a warning, the import goes on);
// - step 3 (layout rework and #100, 2026-11-26): wizard-analysis data-state="choose|analyzing|failed|analyzed|manual",
//   one screen per state. choose: only wizard-workflows-choice-analyze ("Analyze with AI", with
//   wizard-workflows-choice-cost) and wizard-workflows-choice-manual; wizard-next ("Continue") is disabled until the
//   workflows are defined and never starts the analysis; there is no wizard-skip. The jobs (wizard-cost,
//   wizard-cost-total, data-part="profile|projectMap", #730: no "ranking") are listed only while the analysis runs or
//   after a job failed. analyzed / manual: the rows, each row's choices as wizard-workflow-tile buttons (its
//   wizard-workflow-select not shown), then wizard-work-model;
// - data-testid="onboarding-tray": the progress tray, outside the wizard; each project a
//   data-testid="tray-item" with data-status="cloning|analyzing|ready|analyzed|failed", holding the
//   project's name, and when failed the reason in words and a role="button" named /Retry/.
//
// A reachable repository without network: a local git repository under the scenario's scratch folder,
// imported by its file:// URL (git ls-remote and git clone accept it; no provider, so no gh / glab check).
//
// #642 (onboarding step 5): the review and the project page's "Next steps" card.
// - data-testid="wizard-review": the review step's body; wizard-review-city (the project's city),
//   wizard-review-backlog (the backlog), wizard-review-refactors (the refactor backlog), its rows
//   data-testid="wizard-review-refactor", each a role="checkbox" named by the refactor's title (the pick),
//   the file's score (0 to 100) and its quadrant (Danger Zone, Cowboy Code, Fertile Ground, Healthy Closure);
//   wizard-review-idea: the idea's text field; wizard-finish: Finish (any time, never waits for an analysis);
// - data-testid="project-next-steps": the card on the project page, its entries links or buttons named by
//   what they do (the refactors to the roadmap, the first idea, the refactor cadence); next-steps-dismiss.
// An analysis still running: another holder of the analysis slot (packages/engine/engine/machine-slot.js) in
// a folder of the scenario's own (CRAFTORIO_LOCKS_DIR), so the project map waits and the analysis stays on.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL, fileURLToPath } = require('url');
const { execFileSync } = require('child_process');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('./fixtures');
// a size off by a pixel or two still matches the baseline (features/support/baseline-size.js)
const { fitToBaseline } = require('../support/baseline-size');
const { ISSUE_TYPES, typeList, expectWorkflow, pickWorkflow, expectBadge } = require('../support/issue-types');

const LOAD_TIMEOUT = 30000;
// the access check (git ls-remote, up to 30 s in the engine) and a local clone
const IMPORT_TIMEOUT = 45000;

const tray = (page) => page.getByTestId('onboarding-tray');
// the name is its own element (the tray's <strong>), read as text with no word after it: "missing-641failed" has no \b
const trayItem = (page, name) => tray(page).getByTestId('tray-item').filter({ has: page.getByText(name, { exact: true }) });
// an amount of money ("$0.42", "$ 1", "0.42 USD") or an estimate said unknown (onboarding-model's
// costSummary: a missing estimate is null, never $0)
const AMOUNT = /\$\s?\d|\d(\.\d+)?\s*USD\b|unknown|not known|no estimate/i;

// a source file with branches (a measurable complexity), its version n so later commits change it
const sourceFile = (n) => `function route(kind, value) {\n  if (kind === 'a') return value + ${n};\n  if (kind === 'b') { for (let i = 0; i < value; i++) if (i % 2) return i; }\n  switch (kind) { case 'c': return -value; case 'd': return value * 2; default: return ${n}; }\n}\nmodule.exports = { route };\n`;

// a git repository with one commit (fixed identity, no machine config); withCode: a few source files
// and more commits on one of them, so the analysis has files to score (complexity and churn)
// files: more files of the first commit, { <relative path>: <text> } (#30: package-lock.json)
function makeRepository(scratch, name, { withCode = false, pkg = {}, files = {} } = {}) {
  const folder = path.join(scratch, 'folders', name);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'README.md'), `# ${name}\n`);
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, private: true, scripts: { test: 'node -e ""' }, ...pkg }, null, 2));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
    fs.writeFileSync(path.join(folder, rel), text);
  }
  if (withCode) {
    fs.mkdirSync(path.join(folder, 'src'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'src', 'router.js'), sourceFile(0));
    fs.writeFileSync(path.join(folder, 'src', 'util.js'), 'const add = (a, b) => a + b;\nmodule.exports = { add };\n');
  }
  const config = path.join(scratch, 'empty.gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_AUTHOR_DATE: '2026-10-01T10:00:00Z', GIT_COMMITTER_DATE: '2026-10-01T10:00:00Z' };
  const git = (args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: folder, env, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'First commit']);
  if (withCode) {
    for (let n = 1; n <= 3; n++) {
      fs.writeFileSync(path.join(folder, 'src', 'router.js'), sourceFile(n));
      git(['commit', '-q', '-am', `Change the router (${n})`]);
    }
  }
  return pathToFileURL(folder).href;
}

Given('a local git repository is ready to import', async ({ e2e }) => {
  if (!e2e.scratch) throw new Error('no scratch folder: open the app first');
  e2e.localRepo = makeRepository(e2e.scratch, 'sample-repo');
});

// ---- #844: a repository whose history the ways of working must read right -----------------------------------
// A local git repository (file:// URL, as above) whose history is built commit by commit with its own author and
// date: the owner's pushes straight to main, outside contributors' pull requests merged by the owner as GitHub
// does ("Merge pull request #<n> from <login>/<branch>", --no-ff), tags, and package.json with or without a test
// command. Git identities: the owner commits under every identity left once each other person has one (same
// name or same e-mail: "Ana Lima <ana@shop.dev>", "Ana Lima <ana.lima@gmail.com>", "ana <ana@shop.dev>"...).
const OWNER_IDENTITIES = [['Ana Lima', 'ana@shop.dev'], ['Ana Lima', 'ana.lima@gmail.com'], ['ana', 'ana@shop.dev'], ['A. Lima', 'ana.lima@gmail.com'], ['ana-lima', 'ana@shop.dev']];
const OUTSIDERS = [['Bruno Reis', 'bruno@outside.dev', 'bruno-reis'], ['Carla Dias', 'carla@outside.dev', 'carla-dias'], ['Davi Sousa', 'davi@outside.dev', 'davi-sousa'], ['Eva Rocha', 'eva@outside.dev', 'eva-rocha']];

function historyRepository(scratch, name, { scripts = {}, files = {} } = {}) {
  const folder = path.join(scratch, 'folders', name);
  fs.mkdirSync(folder, { recursive: true });
  const config = path.join(scratch, 'empty.gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '');
  let day = 0;
  const git = (args, [who, email] = OWNER_IDENTITIES[0]) => {
    day += 1;
    const date = new Date(Date.UTC(2026, 6, 1) + day * 86400000).toISOString();
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: who, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    return execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: folder, env, encoding: 'utf8' });
  };
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
    fs.writeFileSync(path.join(folder, rel), text);
  };
  write('README.md', `# ${name}\n`);
  write('package.json', JSON.stringify({ name, private: true, scripts }, null, 2));
  write('src/router.js', sourceFile(0));
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'First commit']);
  // a change on main by `identity`, its file the n-th version of the router
  let n = 0;
  const push = (identity, message) => { n += 1; write('src/router.js', sourceFile(n)); git(['commit', '-q', '-am', message], identity); };
  // a pull request of `login` (its commit by `identity`) merged into main by the owner, as GitHub merges it
  let pr = 10;
  const pull = (identity, login) => {
    pr += 1;
    const branch = `change-${pr}`;
    git(['checkout', '-q', '-b', branch]);
    n += 1;
    write(`src/change-${pr}.js`, `module.exports = ${n};\n`);
    git(['add', '-A']);
    git(['commit', '-q', '-m', `Change ${pr}`], identity);
    git(['checkout', '-q', 'main']);
    git(['merge', '-q', '--no-ff', '-m', `Merge pull request #${pr} from ${login}/${branch}`, branch]);
    git(['branch', '-q', '-D', branch]);
  };
  const tag = (name) => git(['tag', name]);
  return { folder, push, pull, tag, url: pathToFileURL(folder).href };
}

Then('the progress tray shows the project {string} as {word}', async ({ e2e }, name, status) => {
  await expect(trayItem(e2e.window, name)).toHaveAttribute('data-status', status, { timeout: IMPORT_TIMEOUT });
});

// ---- #669: step 1 as in docs/work/first-project-onboarding/images/mock-1.jpg -----------------------------
// - the title is a heading of the wizard, the intro line its own text;
// - data-testid="wizard-steps": the numbered steps, each a data-testid="wizard-step-pill" reading its
//   number then its label ("1 Start"), the current one aria-current="step";
// - each card of step 1 (wizard-source-import / wizard-source-new) holds a data-testid="wizard-card-icon"
//   and its points as list items; Create new project is disabled (or aria-disabled);
// - data-testid="wizard-other-sources": "Other sources:" and its links (or buttons) named by the source;
// - data-testid="wizard-footer": wizard-cancel (Cancel, left) and wizard-next (Next, right).

// ---- #642: the review, Finish and the project page's "Next steps" card ----------------------------------

// the simulated analysis: the free part and the project map (#730: no refactor ranking), without a model call
const ANALYSIS_TIMEOUT = 90000;
// Finish never waits for an analysis: the wizard is gone well before any job could end
const FINISH_TIMEOUT = 5000;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const projectPage = (page) => page.getByTestId('project-page').filter({ visible: true }).first();
const nextSteps = (page) => projectPage(page).getByTestId('project-next-steps');
// an entry of the card (mock-7): its title and line say what it does ("roadmap", "idea"…), its button
// acts ("File and add", "Open Inbox", "Turn on"); the first entry whose text has the words
const nextStepsEntry = (page, words) => nextSteps(page).getByTestId(/^next-step-/)
  .filter({ hasText: new RegExp(escapeRe(words), 'i') }).first();
const nextStepsAction = (page, words) => nextStepsEntry(page, words).getByRole('button').first();

Then('the project page shows the Next steps card', async ({ e2e }) => {
  await expect(nextSteps(e2e.window)).toBeVisible({ timeout: LOAD_TIMEOUT });
});

// ---- #632: Create new project (docs/work/first-project-onboarding/images/mock-3.jpg, spec R4 / D5 B) ------
// - wizard-new-name: the project name; wizard-new-starts: the "Starts with" radios (value readme | empty),
//   named "README and .gitignore" / "Empty"; wizard-new-remote: "Also create a private repository on …"
//   (disabled with no gh / glab signed in, as in the simulated E2E app); wizard-new-remote-provider;
//   wizard-new-folder: the folder line "<workspace>/repos/<slug>" (#99; "<workspace>/projects/<slug>" before);
// - data-testid="wizard-question" data-question="mode|ci|release": a question group, its title ("Where
//   changes land", "CI", "How you release") and its chips (class wizard-chip, role button, the chosen one
//   aria-pressed="true"), each chip reading its label first ("Local merge, pushed only when you turn it on").
// The repository is made in the scratch workspace (CRAFTORIO_WORKSPACE, features/support/app.js).

const workspaceFolder = (e2e, rel) => {
  if (!e2e.scratch) throw new Error('no scratch folder: open the app first');
  return path.join(e2e.scratch, 'workspace', ...rel.split('/'));
};
// git in the created repository, with no machine config (the scratch's empty one)
function gitIn(e2e, folder, args) {
  const config = path.join(e2e.scratch, 'empty.gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config };
  return execFileSync('git', ['-C', folder, ...args], { env, encoding: 'utf8' }).trim();
}

// ---- #725: step 3's "Suggested workflows" column: two choices first, an analyzing look, failed jobs -------
// What the screen exposes (to be added by #725):
// - wizard-workflows-column: the right column (its heading, the choices or the rows, the analyzing notice);
// - wizard-workflows-choice-analyze / wizard-workflows-choice-manual: the two choices, buttons named
//   "Analyze the repository" / "Define manually", shown until one is chosen (no row before);
// - wizard-workflows-rows: the rows' list (the wizard-workflow rows of #630), aria-busy="true" while dimmed;
// - wizard-workflows-analyzing (#781): the role="status" wrapper over the dimmed rows (no spinner in the column; its
//   activity lines gave way to the analysis terminal, #140);
// - a failed job's row of the left column (data-part="<job>", as the cost's parts) holds
//   wizard-job-error-<job> (the reason under its title) and wizard-job-retry-<job> (Retry:
//   api.retryOnboarding(projectId)); its amount reads "—";
// - wizard-next: the footer's Continue to the review, enabled all along step 3; wizard-analyze is gone.
//
// E2E HOOKS THE DEVELOPER MUST ADD (none exists yet), read by the simulated onboarding's jobs
// (packages/engine/service/areas/project-onboarding.js, its `jobs`, only when CRAFTORIO_SIMULATION_ONLY=1):
// - CRAFTORIO_E2E_ONBOARDING_HOLD=<job>[,<job>]: that job stays `running` until the app closes (a promise
//   that never settles), so its in-progress look can be checked and screenshotted;
// - CRAFTORIO_E2E_ONBOARDING_FAIL=<job>[,<job>]: that job throws "The simulated <job> failed (e2e)."
//   so it ends `failed` with that error as its reason (a Retry fails again the same way).

// the analyses in the owner's words → the onboarding's job ids
const ONBOARDING_JOB = { 'ways of working': 'profile', 'project map': 'projectMap', facts: 'facts' };
const jobId = (words) => {
  const id = ONBOARDING_JOB[words];
  if (!id) throw new Error(`unknown analysis "${words}": one of ${Object.keys(ONBOARDING_JOB).join(', ')}`);
  return id;
};
// ---- #726: the suggested workflows column in the interface language ------------------------------------
// Every text of step 3's "Suggested workflows" column (and the left column's ways of working profile line)
// follows the interface language: the reasons, the selectors' options, the "Why" of each reason. What the
// screen exposes:
// - data-testid="wizard-workflow-why" (new): in each wizard-workflow row with a reason, the word "Why:" /
//   "Por quê:" as an element of its own, bold and in the accent colour (var(--accent)), before the reason;
// - wizard-workflow-select's options: the labels of packages/shared/onboarding-model.js CHOICES, now read
//   from the catalogs (an entry whose English value is the label, e.g. "Local merge · tests first").
// A language switch with the wizard open: what Settings › General › Language saves (window.api.setSettings,
// 'settings:set'), pushed to every window as 'settings:changed' (packages/ui-kit/interface-language.js);
// the wizard re-renders in the new language and keeps the owner's picks (cur.workflows).
// The expected text in a language is read from the catalogs (packages/shared/i18n/<lang>.json), as
// interface-language.steps.js does, so the steps never depend on the Portuguese wording.

const I18N_DIR = path.join(__dirname, '..', '..', 'packages', 'shared', 'i18n');
const LANGUAGE_CODES = { English: 'en', 'Português (Brasil)': 'pt-BR' };
const languageCode = (language) => {
  const code = LANGUAGE_CODES[language];
  if (!code) throw new Error(`no catalog for the language "${language}" (known: ${Object.keys(LANGUAGE_CODES).join(', ')})`);
  return code;
};
const catalogOf = (code) => JSON.parse(fs.readFileSync(path.join(I18N_DIR, `${code}.json`), 'utf8'));
// none of the texts anywhere in the element: its text, its titles and aria-labels (case-sensitive)
async function expectNoEnglishTexts(el, table, what) {
  await expect(el).toBeVisible({ timeout: IMPORT_TIMEOUT });
  const texts = table.raw().map((r) => String(r[0] || '').trim()).filter(Boolean);
  await expect.poll(async () => {
    const all = await el.evaluate((n) => [n, ...n.querySelectorAll('*')]
      .map((x) => `${x === n ? x.textContent : ''} ${x.getAttribute('title') || ''} ${x.getAttribute('aria-label') || ''}`).join(' '));
    return texts.filter((t) => all.includes(t));
  }, { message: `English texts left in ${what}`, timeout: LOAD_TIMEOUT }).toEqual([]);
}

// ---- #724: the tray never covers the wizard; #739: the name from the URL; #743: cloning in place ---------
// What the screens expose (#724 / #743):
// - wizard-spinner: the circular spinner of a running import inside the wizard's footer, in
//   wizard-clone-progress (the import's name and state; data-status="running|done|failed" = the clone
//   job's status; when failed its reason and a role="button" named /Retry/) or in wizard-next while it
//   reads "Cloning <name>…" (#743: the Repository step's Next turned into the cloning state; disabled only
//   while the start call is in flight, then a click goes on to the analysis with the clone running);
// - wizard-panel: the dialog's panel (.wizard-panel), measured for its size on every step;
// - tray-spinner: the spinner of a running import's tray-item;
// - the toast "<name> imported" (the shell's data-testid="toast") with its button "Open the project".
// The tray (onboarding-tray) is hidden while the wizard is open, whatever the imports' states.
//
// The E2E hooks of the clone, read by the simulated onboarding (packages/engine/service/areas/
// project-onboarding.js, only when CRAFTORIO_SIMULATION_ONLY=1):
// - CRAFTORIO_E2E_ONBOARDING_HOLD=clone: the clone stays running (status cloning) until the app closes;
// - CRAFTORIO_E2E_ONBOARDING_CLONE_DELAY_MS=<ms>: the clone waits that long, then runs as usual.

const CLONING = (name) => new RegExp(`Cloning\\s+${escapeRe(name)}\\s*(…|\\.\\.\\.)`);
// the size of the wizard's panel, unchanged to the pixel
const SIZE_TOLERANCE = 1;
Given('the app is open where the clone of an import takes {int} seconds', async ({ e2e }, seconds) => {
  await e2e.open({ env: { CRAFTORIO_E2E_ONBOARDING_CLONE_DELAY_MS: String(seconds * 1000) } });
});

// ---- #731: the onboarding's city analysis draws the city plan ----------------------------------------------
// The "Cidade e arquitetura" job (projectMap) draws the city plan (the cartographer's city-plan.json, as the
// Architecture tab's "Analyze this project" does), then runs the Oracle. Once it is done the project's City
// is grouped by the plan's districts, not by folder. What the screen exposes (existing test ids):
// - the review's "Open the city" (wizard-open-city) finishes the wizard and opens the project's
//   City tab (#730; window.ProjectArchitecture.openCity);
// - the City tab: project-city-header ("<n> districts", "plan covers <share>"), no project-city-no-plan;
//   its action (architecture-analyze or project-city-analyze; #782: "Analyze again" on a current plan) is
//   offered with a plan too, its title the refresh one ("a refresh keeps the names you saw").
//
// E2E HOOK THE DEVELOPER MUST ADD, read by the simulated onboarding's projectMap job only when
// CRAFTORIO_SIMULATION_ONLY=1: CRAFTORIO_E2E_CITY_PLAN_FAIL=1 makes drawing the city plan throw
// "The simulated city plan failed (e2e)." so the job ends `failed` with that reason (a Retry fails again).

// ---- #730: no refactor ranking in the analysis; the review files the Oracle's findings -----------------------
// The analysis's jobs are the free part and the project map (the city plan, then the Oracle): no "ranking" job,
// so wizard-cost has no data-part="ranking" row and no word of a ranking or of the Product Owner. The findings of
// the Oracle's report are sent nowhere on their own. What the review exposes (to be added by #730):
// - data-testid="wizard-review-findings": the findings' list, one data-testid="wizard-review-finding" per
//   finding (its title), each with the buttons data-testid="wizard-review-create-issue" ("Create issue")
//   and "wizard-review-create-issue-prioritize" ("Create issue and prioritize"); once filed, the link
//   data-testid="wizard-review-finding-issue" ("#<n>", and the roadmap stage when prioritized) takes the
//   buttons' place (the same ids as fronts/build/test/project-wizard/project-wizard-findings-730.test.js).

// ---- #744: the Next steps card's PO step, no empty refactors step, the reason of a disabled step ---------------------
// What the card exposes (project-next-steps, as #642):
// - its entries keep data-testid="next-step-<id>" (the PO's first: next-step-po-issue, as the unit tests of
//   #744 name it), each holding its button; the testids nested in an entry (next-step-po-issue-open,
//   next-step-po-issue-link, next-step-reason) hold no button, so the entries are the "next-step-…" holding one;
// - the PO entry reads "Create an issue with the PO", its button "Open the PO": the Product Owner's drawer
//   (aside "Product Owner") opens on "Register an issue" (its "Registering an issue for <name>" line; #785: the
//   mode toggle is gone), for the card's project, its message box (agent-chat-input) focused;
// - with no refactor proposals (once read) there is no next-step-refactors entry and no "… and add 0" button;
// - a disabled button's reason: its title (or its wrapper's, as a disabled button gets no hover), the same text
//   shown as a line of the entry.
const nextStepsEntries = (page) => nextSteps(page).getByTestId(/^next-step-/).filter({ has: page.getByRole('button') });
const poChat = (page) => page.getByRole('complementary', { name: 'Product Owner', exact: true });

// ---- #738: Fork + PR, a repository the owner can't push to ------------------------------------------------------
// When gh answers permissions.push=false for the imported repository, the wizard suggests a fork. What the
// screen exposes (to be added by #738):
// - data-testid="wizard-fork-notice": the notice "You can't push to <owner/repo>. Create a fork in your account
//   to contribute?", holding wizard-create-fork ("Create a fork": gh repo fork, origin = the fork, upstream =
//   the original) and wizard-work-locally ("Work locally": the Local way of working, no pull request);
// - data-testid="wizard-way-of-working": in step 3's suggested workflows column, the chosen way of working
//   ("Local", "Remote" or "Fork + PR"; Local says "no pull request").
//
// E2E HOOK THE DEVELOPER MUST ADD, read only when CRAFTORIO_SIMULATION_ONLY=1 (the simulated onboarding,
// packages/engine/service/areas/project-onboarding.js): CRAFTORIO_E2E_REPO_PUSH=0|1 stands for gh's answer
// (permissions.push false | true) for the imported repository, a local file:// one included, without calling
// gh; with 0 "Create a fork" is simulated (no gh repo fork, no network): the project's origin becomes the
// simulated fork and upstream the original.

Given("the app is open where I can't push to the repositories I import", async ({ e2e }) => {
  await e2e.open({ env: { CRAFTORIO_E2E_REPO_PUSH: '0' } });
});

// ---- #781: the analysis says what it is doing and what it found -------------------------------------------------
// Acceptance tests, written before the code. What the screens expose (ActivityLine, packages/ui-kit/activity-line.js:
// its root carries data-state = pending | running | done | failed | skipped and the line's test id; done starts with ✓):
// - step 3's activity lines gave way to the analysis terminal (#140, its own steps file);
// - step 4: wizard-review-languages in the project card holds the Health tab's language bar
//   (architecture-languages-bar, architecture-language-segment, architecture-language-legend,
//   architecture-language-entry, the text "JavaScript 74.3%"; ordered by share, Other last);
// - wizard-kind-select opens on the detected kind, with no "Detect from the files" option, and
//   wizard-kind-detected says "Detected: <kind>"; wizard-review-backlog-activity: the Backlog card's line.

// ---- #846: Finish opens the project page without the Start panel; no second analysis of the project -------------
// The Start panel is the app's drawer (index.html #drawer): closed it is visibility:hidden, so its own Start button
// (data-testid="start-workflow") is hidden. While the onboarding's analysis runs, a Start of analyze-project on the
// project says an analysis is already running (in the panel or a notice) and starts no run of its own.
// The settle time lets a Start panel opened late (after the project page) show up before it is checked.
const START_PANEL_SETTLE = 1500;

// the scratch workspace's started runs whose workflow is that one (a name or a file): features/support/started-runs.js
const { startedRuns, workflowBase } = require('../support/started-runs');
const startedRunsOf = (e2e, name) => startedRuns(e2e).filter((ev) => workflowBase(ev.workflow) === workflowBase(name));

// a table | repository | updated |, newest first (updated: a date, YYYY-MM-DD)
Given('the app is open where my GitHub account has the repositories:', async ({ e2e }, table) => {
  const repos = table.hashes().map((r) => ({ name: String(r.repository).trim(), private: false, updatedAt: `${String(r.updated).trim()}T10:00:00Z` }));
  await e2e.open({ env: { CRAFTORIO_E2E_GITHUB_REPOS: JSON.stringify(repos) } });
});

// ---- #845: a repository with Issues turned off is a state, not a failed Backlog read ------------------------------
// What the screens expose (to be added by #845):
// - in the review's wizard-review-backlog: data-testid="wizard-review-backlog-issues-disabled", the line "Issues are
//   turned off in this repository" (no wizard-review-backlog-retry), holding the link
//   data-testid="wizard-review-backlog-settings-link" (an <a> to https://github.com/<owner>/<repo>/settings);
// - on the Backlog screen: data-testid="backlog-issues-disabled", the same line, instead of the sync error (#bl-error
//   stays empty).
// A network or auth failure keeps today's failed line (wizard-review-backlog-activity data-state="failed") with its
// reason and wizard-review-backlog-retry.
//
// E2E HOOK THE DEVELOPER MUST ADD, read only when CRAFTORIO_SIMULATION_ONLY=1: CRAFTORIO_E2E_ISSUES_FAIL=
// disabled|network stands for gh issue list on any project's backlog read (the review's getBacklog / syncBacklog and
// the Backlog screen's sync), a local file:// import included, which then stands for the GitHub repository
// https://github.com/e2e-owner/<the local folder's name>; without calling gh the read fails as gh does:
// - disabled: "gh issue list failed: the 'e2e-owner/<name>' repository has disabled issues";
// - network: "gh issue list failed: error connecting to api.github.com".
const ISSUES_DISABLED = 'Issues are turned off in this repository';
// ---- #40: the repository's own default workflow waits for the owner's acceptance ------------------------------------
// What the screens expose (NEW, to be added by #40):
// - data-testid="wizard-default-awaiting-acceptance": on step 3 (analysis) and on step 4 (review), the notice that the
//   project's default workflow (named in it) must be reviewed and accepted before it runs, with a link or button
//   "Review and accept" (pt-BR "Revisar e aceitar") to the Definitions page;
// - data-testid="next-step-accept-workflows": the project page's Next steps entry "Accept the repository's workflows"
//   (pt-BR "Aceitar os workflows do repositório"), shown until the repository's workflows are accepted.

// ---- #20 #21: step 3 of an import with "Define manually", and step 3 of a new project ------------------------------
// Acceptance tests, written before the code (features/20-21-project-wizard-import-manual-new-step3.feature). They use
// what the screens already expose: step 3's job rows (wizard-cost's list items, the paid ones data-part="<job>", each
// with its checkbox named by the analysis, its status dot a role="img" named by the status: "waiting", "running",
// "done"...; a failed one wizard-job-error-<job>, one left for later wizard-job-later-<job>), the footer's
// wizard-back, the review (wizard-review) and its cards' data-state (pending | ready | failed | skipped | later).

// ---- #22: the project page reads what the onboarding recorded --------------------------------------------------------
// A project "just onboarded" is what the wizard's Finish leaves (written here, not through the wizard): the project
// record with its `kind` ('backend' | 'frontend' | 'full-stack') and its `workflows` (the Feature one with the variant
// picked in step 3), the Next steps card left open (localStorage craftorio.nextSteps = { <projectId>: 'open' }), and
// the idea typed in the review kept as an Inbox card (api.createDiscoveryCard, column inbox) or none.
// What the card exposes (project-next-steps, as #642/#744):
// - next-step-idea ("Capture the first idea", its button "Open the Inbox"): with an idea in the project's Inbox
//   (api.listDiscoveryCards(projectId, 'inbox')) it shows data-testid="next-step-idea-done" and no "Open the Inbox",
//   or the entry is left out; with none it stays as before;
// - next-step-screenshots: absent for a backend project, or disabled with a no-interface reason
//   ("projeto sem interface" in Portuguese); frontend / full-stack projects keep it.
// the Feature variants of step 3 by their label: features/support/workflows.js
const { FEATURE, FEATURE_VARIANTS } = require('../support/workflows');
const NO_INTERFACE = /no (user )?interface|without (an? |a user )?interface|no UI\b|sem interface/i;

async function seedOnboardedProject(e2e, name, { kind, variant = 'local-e2e', idea = null }) {
  const root = path.join(__dirname, '..', '..');
  const workspace = require(path.join(root, 'packages', 'engine', 'domains', 'workspace', 'workspace'));
  const projects = require(path.join(root, 'packages', 'engine', 'domains', 'project', 'projects'));
  const ws = workspace.setupWorkspace(path.join(e2e.scratch, 'workspace'), { persist: false });
  const created = await projects.createProject(ws.projects, { name, description: 'A project just onboarded (simulated data)' });
  const project = projects.updateProject(ws.projects, created.id, {
    repo: `https://github.com/example/${name}`,
    kind,
    workflows: [{ name: FEATURE.name, origin: 'bundled', category: 'build', variant }],
    defaultWorkflow: FEATURE.name,
  });
  await e2e.window.reload();
  await e2e.window.waitForLoadState('domcontentloaded');
  const res = await e2e.window.evaluate(async ({ projectId, idea }) => {
    try {
      localStorage.setItem('craftorio.nextSteps', JSON.stringify({ ...JSON.parse(localStorage.getItem('craftorio.nextSteps') || '{}'), [projectId]: 'open' }));
      if (idea) await window.api.createDiscoveryCard(projectId, idea, idea, 'idea');
      return {};
    } catch (e) {
      return { thrown: String(e?.message || e) };
    }
  }, { projectId: project.id, idea });
  expect(res?.thrown, `the onboarding of "${name}" could not be recorded`).toBeFalsy();
}

Given('the workspace has a just-onboarded {string} project {string} with the idea {string} in its Inbox', async ({ e2e }, kind, name, idea) => {
  await seedOnboardedProject(e2e, name, { kind, idea });
});

Given('the workspace has a just-onboarded {string} project {string} with no idea in its Inbox', async ({ e2e }, kind, name) => {
  await seedOnboardedProject(e2e, name, { kind });
});

Given('the workspace has a just-onboarded {string} project {string} whose Feature workflow is {string}', async ({ e2e }, kind, name, label) => {
  const variant = FEATURE_VARIANTS[label];
  if (!variant) throw new Error(`"${label}": expected one of ${Object.keys(FEATURE_VARIANTS).join(', ')}`);
  await seedOnboardedProject(e2e, name, { kind, variant });
});

Then('the Next steps card shows the first idea as captured', async ({ e2e }) => {
  const card = nextSteps(e2e.window);
  await expect(card).toBeVisible({ timeout: LOAD_TIMEOUT });
  // done, or left out: never an "Open the Inbox" to capture what is already there
  await expect(card.locator('button[data-next-step="idea"]:not([disabled])')).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  const entry = card.getByTestId('next-step-idea');
  if (await entry.count()) await expect(card.getByTestId('next-step-idea-done'), 'the idea step marked done').toBeVisible();
});

Then('the Next steps card still offers {string} for the first idea', async ({ e2e }, label) => {
  const entry = nextSteps(e2e.window).getByTestId('next-step-idea');
  await expect(entry).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(entry.getByRole('button', { name: label, exact: true })).toBeEnabled();
  await expect(nextSteps(e2e.window).getByTestId('next-step-idea-done')).toHaveCount(0);
});

Then('the Next steps card does not propose investigating screenshots', async ({ e2e }) => {
  const card = nextSteps(e2e.window);
  await expect(card).toBeVisible({ timeout: LOAD_TIMEOUT });
  const entry = card.getByTestId('next-step-screenshots');
  if (!(await entry.count())) return;
  // or kept, disabled, saying the project has no interface
  const button = entry.getByRole('button').first();
  await expect(button, 'the screenshots step of a project with no interface').toBeDisabled();
  await expect(entry, 'the reason: the project has no interface').toContainText(NO_INTERFACE);
});

Then('the Next steps card still lists the screenshots step', async ({ e2e }) => {
  const entry = nextSteps(e2e.window).getByTestId('next-step-screenshots');
  await expect(entry).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(entry).not.toContainText(NO_INTERFACE);
});

// #75: no screenshots step at all (a disabled one is not enough), once the card has drawn what it reads and after
// the settle time (the kind may be read after the card's first drawing)
Then('the Next steps card has no screenshots step', async ({ e2e }) => {
  const card = nextSteps(e2e.window);
  await expect(card).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(card.getByTestId('next-step-po-issue')).toBeVisible();
  await expect(card.getByTestId('next-step-screenshots')).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  await e2e.window.waitForTimeout(START_PANEL_SETTLE);
  await expect(card).toBeVisible();
  await expect(card.getByTestId('next-step-screenshots')).toHaveCount(0);
});

// ---- #74: what the import's analyses cost, before they run and in the review ---------------------------------
// Acceptance tests, written before the code (features/onboarding.feature, @issue-74). What the screens expose
// (the renderer's contract for these steps):
// - step 3's profile row gets data-part="profile" (as the paid rows have their data-part); its amount, like
//   theirs, is in the row: the estimate before the analysis, never "free" when the Oracle may complete the
//   profile; wizard-cost-total sums both;
// - data-testid="wizard-review-costs"       NEW: the review's costs, one data-part="<job>" per analysis that ran
//   (profile, projectMap) with its amount; absent when the analyses were skipped;
// - data-testid="wizard-review-cost-total"  NEW: inside it, the total.
//
// E2E HOOK THE DEVELOPER MUST ADD (it does not exist yet), read by the simulated onboarding
// (packages/engine/service/areas/project-onboarding.js, only when CRAFTORIO_SIMULATION_ONLY=1):
// - CRAFTORIO_E2E_ONBOARDING_COSTS=<JSON {"profile":0.42,"projectMap":0.74}>: the simulated analyses act as paid
//   ones, with no model call: the profile is one the Oracle completes once the analysis starts (not before),
//   these amounts are both rows' estimates before anything runs, and what each records as its cost when it
//   ends (jobs.<job>.costUsd).

// "$0.42" / "US$ 0,42": the space of a currency may be a no-break one, and no digit follows
const amountText = (amount) => new RegExp(`${escapeRe(amount).replace(/\s+/g, '\\s*')}(?!\\d)`);
// ---- #107: a failed import says its own cause, in the interface's language, and leaves no project -----------------
// What the screen exposes (to be added by #107): step 2's wizard-error (the existing failure box of an import) with
// data-error="repo-not-found" | "repo-no-access" | "not-a-git-repo" (the codes the engine's start() answers, see
// packages/engine/test/project/import-failure-107.test.js; besides today's "clone-failed" / no-network), its text
// in the interface's language naming that cause; "credentials" only for repo-no-access. A failed import is not kept in
// the Projects list (data-testid="project-card" of projects-screen).
//
// E2E HOOK THE DEVELOPER MUST ADD, read only when CRAFTORIO_SIMULATION_ONLY=1 (the access check of the simulated
// onboarding, packages/engine/service/areas/project-onboarding.js / projects.checkAccess): CRAFTORIO_E2E_REPO_ACCESS=
// not-found|no-access stands for git ls-remote and gh's answer on any http(s) repository URL, without the network:
// not-found = the repository does not exist; no-access = it exists, private, and the account has no access to it.
// A local folder (file:// URL) is never simulated: the real folder without .git fails as git does.
const IMPORT_CAUSE = {
  'the repository does not exist': 'repo-not-found',
  'I have no access to the repository': 'repo-no-access',
  'the folder is not a git repository': 'not-a-git-repo',
};
Given('the app is open where GitHub says the repository I import does not exist', async ({ e2e }) => {
  await e2e.open({ env: { CRAFTORIO_E2E_REPO_ACCESS: 'not-found' } });
});

// an imported project: a git repository (one commit) cloned into <workspace>/<rel>, recorded with the engine's own
// functions as a project with that folder and a GitHub URL, then the app reloads to read the project list again.
// Its name differs from the folder, so the folder's name is still free as a new project's id.
Given('the workspace has a project {string} imported into the folder {string}', async ({ e2e }, name, rel) => {
  const folder = workspaceFolder(e2e, rel);
  const slug = rel.split('/').pop();
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'README.md'), `# ${name}\n`);
  gitIn(e2e, folder, ['init', '-q', '-b', 'main']);
  gitIn(e2e, folder, ['add', '-A']);
  gitIn(e2e, folder, ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', 'commit', '-q', '-m', 'First commit']);
  e2e.importedHead = { folder, head: gitIn(e2e, folder, ['rev-parse', 'HEAD']) };
  const projects = require('@craftorio/engine/domains/project/projects');
  const ws = require('@craftorio/engine/domains/workspace/workspace').setupWorkspace(path.join(e2e.scratch, 'workspace'), { persist: false });
  await projects.createProject(ws.projects, { name, folder, repo: `https://github.com/example/${slug}`, description: 'An imported project (simulated data)' });
  await e2e.window.reload();
  await e2e.window.waitForLoadState('domcontentloaded');
});
