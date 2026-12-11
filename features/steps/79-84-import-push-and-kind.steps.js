// Steps of features/79-84-import-push-and-kind.feature (#79, #84), written before the code.
// Reused: "the app is open", the wizard's steps (onboarding.steps.js), the Start panel and its simulated run
// (fronts/build/features/steps/run.steps.js), the gate card (run-environment.steps.js).
// Locators are roles and data-testid only (skills/ui-conventions).
//
// What the screens expose (the renderer's contract for these steps):
// - #79 data-testid="wizard-push-notice" (NEW): in the import wizard, shown before Finish (on the analysis or
//   the review step) when the clone cannot push: it says so ("can't push" / "cannot push") and names the command
//   to run, e.g. `gh auth setup-git`; it holds data-testid="wizard-push-fix" (NEW), a button that runs it and
//   checks the push again; the notice goes away once the push works;
// - #79 the "CI failed" gate (ci_failed) of a run whose CI step opened no pull request reads
//   "no PR was opened: <reason>" (data-testid="run-gate", existing), never "CI on  did not pass";
// - #84 data-testid="wizard-clone-into" (existing): the Repository step's line naming where the clone goes,
//   "<workspace>/repos/<folder>"; a local folder path's clone folder is its own folder's name;
// - #84 data-testid="wizard-kind-tile" in the review (the select wizard-kind-select is not shown): a docs-only
//   repository does not open on "backend"; it opens on a documentation kind, or on no kind, the tile "Detect from
//   the files" picked.
//
// E2E HOOKS THE DEVELOPER MUST ADD, read only when CRAFTORIO_SIMULATION_ONLY=1:
// - CRAFTORIO_E2E_GIT_PUSH=0: the import's push check of the clone fails as git does without credentials (gh,
//   through CRAFTORIO_E2E_REPO_PUSH=1, says the owner may push); the simulated `gh auth setup-git` run by
//   wizard-push-fix succeeds and the next check passes. No gh, no git push, no network.
// - CRAFTORIO_E2E_CI_NO_PR=<reason>: a simulated run's CI step (fragments/pr-pipeline.yaml `ci`) answers
//   { pr_url: '', pr_number: 0, ci_status: 'failed', failure_class: 'infra', failure_log: <reason> }, so the run
//   goes to the ci_failed gate.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { expect } = require('@playwright/test');
const { Given, When, Then } = require('./fixtures');

const LOAD_TIMEOUT = 30000;
// the access check and a local clone (onboarding.steps.js IMPORT_TIMEOUT)
const IMPORT_TIMEOUT = 45000;
const ANALYSIS_TIMEOUT = 120000;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const gateCard = (page) => page.getByTestId('run-gate').filter({ visible: true }).first();

// a git repository with one commit of the given files (fixed identity, no machine config), under the
// scenario's scratch folder at folders/<rel>
function makeRepository(scratch, rel, files) {
  const folder = path.join(scratch, 'folders', ...rel.split('/'));
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text);
  const config = path.join(scratch, 'empty.gitconfig');
  if (!fs.existsSync(config)) fs.writeFileSync(config, '');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config, GIT_AUTHOR_DATE: '2026-10-01T10:00:00Z', GIT_COMMITTER_DATE: '2026-10-01T10:00:00Z' };
  const git = (args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: folder, env, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'First commit']);
  return folder;
}

// ---- #79: the clone can push, or the wizard says what to run ------------------------------------------------------

Given("the app is open where a simulated run's CI step opens no pull request because {string}", async ({ e2e }, reason) => {
  await e2e.open({ env: { CRAFTORIO_E2E_CI_NO_PR: reason } });
});

// anywhere in the card, its collapsed Details (the gate's message) included
Then('the gate card does not say {string}', async ({ e2e }, words) => {
  const card = gateCard(e2e.window);
  await expect(card).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(card).not.toContainText(new RegExp(escapeRe(words), 'i'));
});

// ---- #198: SSH first; a clone that cannot push over HTTPS but can over SSH offers "Switch to SSH" -----------------
// What the screens expose (NEW, the renderer's contract for these steps):
// - data-testid="wizard-push-switch-ssh": inside wizard-push-notice, a button "Switch to SSH", shown only when the
//   push check found that origin cannot push while its SSH URL can; it sets origin to the SSH URL and checks the
//   push again (the notice goes away once the push works);
// - data-testid="wizard-clone-transport": in the import wizard once the clone is made, the line naming the
//   transport the clone used and why, e.g. "Cloned over SSH (SSH key found)" or "Cloned over HTTPS (no SSH key:
//   HTTPS with the gh login)".
// E2E HOOK THE DEVELOPER MUST ADD, read only when CRAFTORIO_SIMULATION_ONLY=1 (simulation.js, next to e2eGitPush):
// - CRAFTORIO_E2E_GIT_SSH=1: this computer has an SSH key the git host accepts: under CRAFTORIO_E2E_GIT_PUSH=0 the
//   push check (machinePushCheck) finds that origin's SSH URL can push, so the notice offers Switch to SSH; the
//   simulated switch makes the next check pass; the clone's transport reads SSH, "SSH key found".
//   CRAFTORIO_E2E_GIT_SSH=0 or unset: no SSH key: SSH cannot push either, no Switch to SSH (the #79 scenario, which
//   does not set it, keeps only the setup-git button); the transport reads HTTPS, "no SSH key".
//   No ssh, no git push, no network.

Given('the app is open where git cannot push to the repositories I import over HTTPS but can over SSH', async ({ e2e }) => {
  await e2e.open({ env: { CRAFTORIO_E2E_REPO_PUSH: '1', CRAFTORIO_E2E_GIT_PUSH: '0', CRAFTORIO_E2E_GIT_SSH: '1' } });
});

// ---- #84: a local folder's name, a docs-only repository's kind ----------------------------------------------------

const tileLabels = (tiles) => tiles.evaluateAll((els) => els.map((el) => (el.getAttribute('title') || '').trim()));
// ---- #57: a new project asks its kind, an import keeps "Detect from the files" ---------------------------------
// Steps of features/850-851-852-project-wizard-step3-review.feature's @issue-57 scenarios, written before the code.
// For a new project the tiles are the kinds (Frontend, Full-stack, Backend (no UI)...) with no "Detect from the
// files" (onboarding.kind_detect); for an import whose kind is not known yet that tile is there, picked. The kind
// picked is saved on the project at Finish (the project's `kind`).
