// #220 (step 5 of 8 of the regrouping): acceptance tests written before the code.
//
// The 19 smaller E2E suites merge their scenarios into journeys per screen:
//   - no two scenarios of one of these suites keep the same walk (the same Given/When steps): the
//     merge rule's minimum, which the stop rule keeps even for a suite that saves little;
//   - none of their scenarios stays @quarantine (rewritten in a journey, moved to a release lane,
//     or dropped);
//   - shell/language keeps about 8 tours; the other Portuguese-text checks move to the i18n unit tests;
//   - every @issue-<n> tag these suites carry today is still carried by a scenario, or named (`#<n>`)
//     by an i18n unit test the check moved to;
//   - e2e-suites.json: each suite's scenario budget is lowered to its new count, its step-definition
//     budget never raised, and the 19 suites together have fewer scenarios than today;
//   - docs/agents/testing/e2e-suites.md shows a journey as the example to follow.
// Seams: e2e-suites.json, scripts/e2e-inventory.js inventory({ root }) / parseFeature(text),
// the repository's feature files and i18n test files, the doc.
// Assumptions:
// - "Today" is the checkout of 2026-12-02 (the counts and tags below are literals taken from it; the
//   issue's table counted on 2026-12-01 and differs for a few suites).
// - "About 8 tours" is read as at most 10 scenarios in shell/language.
// - A walk is the scenario's Given/When steps (And/But take the keyword before them), compared by
//   their text as playwright-bdd does (the keyword does not matter to it).
// - A moved Portuguese check names its issue as `#<n>` in an `i18n-*.test.js` of apps/desktop/test
//   or packages/shared/test, as the existing i18n tests do.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const loadInventory = () => require('../scripts/e2e-inventory');
const readSuites = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'e2e-suites.json'), 'utf8')).suites;

// scenarios and budgets on 2026-12-02 (budget = count for every suite then); main later raised
// build/run-pull-requests' step budget to 85 (#226), then to 92 (#227: the Files changed, diff, per-commit,
// since-review, viewed and Commits steps), then to 16 scenarios and 108 steps (#228: review threads, the review
// draft and the permission-refused review; reason in 225-prs-list-states.feature), then to 17 scenarios and 114
// steps (#229: the Checks tab, the failed log, rerun and the fix run), then to 18 scenarios and 116 steps (#230:
// a GitLab project's merge requests, a new path), then to 117 steps (#231: the run's PR card opens the PR on the
// PRs screen), then to 119 steps (#422: the PR's auto-merge state), then to 19 scenarios and 120 steps (#402: the Merge station shows why the deterministic PR watcher
// did not wake the agent, from a seeded PR snapshot; a new path, reason in run-pr-checks-wait-184.feature),
// so its ceiling follows main; build/projects' step budget rose to 68 (#267: the project settings in
// sections and the per-kind workflow parameters, 8 scenarios: the new one opens a 1100x800 window from the start), then to 75 (#290: the
// Documents section's "Commit and push automatically" switch and its public-repository warning, 4 new phrases
// and 3 definitions the suite did not use yet; reason in projects.feature), then to 77 (#278: each issue type's
// workflow listed in the Workflows section and chosen there, 2 new phrases; reason in projects.feature);
// and 3 definitions the suite did not use yet; reason in projects.feature), then to 78 (#291: the Workflows by issue
// type table, its badges, filters, Restore defaults and the manifest note, extending the settings scenario; reason
// in projects.feature);
// analyser/security's step budget rose to 109 (#255: a package folded to 20 findings, "Show n more" / "Show less",
// "Uncheck all" / "Check all", the folders subject, the split hint, a file-less finding's label and the seed of a
// package over 20 findings, extending the existing code-finding scenario), then to 115 (#256: a finding's file opens
// in a read-only view with its lines marked, the finding's context, the missing-file message, the masked secret and
// "Show on the map"; the one new scenario walks the file view);
// plan/documents' step budget rose to 76 (#308: a manifest naming a documents repository not in the workspace, its
// Add button and the unreachable repository: 7 new phrases in docs.steps.js and 3 Project Settings definitions of
// build/projects; two new scenarios, the paths start from another state);
// shell/shell-and-home's step budget rose to 132 (#417: the bell scenario sets up a one-stage roadmap, runs it and
// reads the centre's items, their issue keys and destinations: 4 new phrases and the backlog-local suite's
// "I run stage {int} of the roadmap as a simulation"; reason in features/steps/app.steps.js);
// analyser/reports-and-analyses' step budget rose to 53 (#507: the Seeds section's lead line, one new phrase
// "the Seeds section's lead says {string}" extending the recorded-tool scenario; no step of the suite reads the lead);
// plan/mockups' and shell/shell-and-home's step budgets rose to 116 and 133 (#503: "every icon on the screen comes
// from the kit", one new phrase in features/steps/app.steps.js extending one scenario of each; no step read an
// icon's origin)
const TODAY = {
  'ai/agents-and-oracle': { scenarios: 32, stepDefinitions: 106 },
  'ai/night-watch': { scenarios: 15, stepDefinitions: 48 },
  'analyser/reports-and-analyses': { scenarios: 16, stepDefinitions: 53 },
  'analyser/security': { scenarios: 26, stepDefinitions: 115 },
  'build/artifacts': { scenarios: 10, stepDefinitions: 32 },
  'build/backlog': { scenarios: 37, stepDefinitions: 161 },
  'build/product-owner': { scenarios: 25, stepDefinitions: 126 },
  'build/projects': { scenarios: 8, stepDefinitions: 88 }, // #611: the Start panel says an urgent fix's two branches in Remote mode (+1 reused definition new to the suite, the Start panel's Mode; +2 new phrases: turning a yes/no input on, the hotfix note; extending the settings scenario, reason in projects.feature); #588: the work and production branches set in the project settings (1 new phrase, extending the settings scenario; no existing step sets two fields); #422: the Project Settings auto-merge switch and its method / score controls (2 new phrases, extending the settings scenario); #433: the Mode tiles laid out without overlap (1 new phrase, extending two scenarios); #420: the repository's content language on the project page (3 new phrases: the repository sets it, the page says it with the reason, the page does not say it; extending the tabs scenario)
  'build/releases': { scenarios: 24, stepDefinitions: 103 }, // #613: 5 phrases of the Local release whose origin is ahead + "the gate card says {string}" reused (reason in releases.feature); #588: the Ship gate card says what goes up and to which branch (1 new phrase, extending an existing scenario); #285: the release flow switch's steps; #286: the Release process card's steps; #280: the version suggestion's reason step
  'build/run-pull-requests': { scenarios: 19, stepDefinitions: 123 }, // #421: the review's status, score and cost on the PRs screen (3 new phrases, extending the existing PR scenarios); #422: a project with auto-merge on and the PR's auto-merge state on the PRs screen (2 new phrases, extending the existing PR scenarios); #402: the Merge station's watcher reason (1 new scenario, 1 new phrase)
  'build/runs-list': { scenarios: 14, stepDefinitions: 81 }, // #406: Simulation mode lists simulated runs by default, the hidden line with its count and its Show action, a new path (the workspace in Simulation mode): 1 scenario, 7 new phrases (60 → 67); #424: the run queue's Queue and Waiting sections on the Runs screen and the sidebar indicator's panel, a new path (every slot busy): 1 scenario, 14 new phrases (67 → 81)
  'build/workflows': { scenarios: 32, stepDefinitions: 142 },
  'plan/discovery': { scenarios: 18, stepDefinitions: 73 },
  'plan/documents': { scenarios: 22, stepDefinitions: 131 }, // #566: the review that fails, a new path (the simulated reviewer always answers): 1 scenario, 21 → 22, and 130 → 131 (7 phrases added, 6 removed with the old flow; reasons in docs.feature "Budget (#566)"); #325, #326: the editor redesign's new steps (90, 2026-12-06); #327: the open decisions' option cards, a new path (a draft with open decisions): 1 scenario, 5 new phrases; #331: the plan sign-off's scenario (no scenario accepted a plan): 1 scenario, 11 phrases; #328: the writer's queue in context and the run's moments from recorded events, a new path (a recorded run reopened): 1 scenario, 5 new phrases after the rebase on #329/#331 (106 → 111; #329's "with the review note's text" merged into the drawer-state step); #332: the document language preference, editing in pt-BR and the read-only original in the More menu, a new path (the preference set in Settings): 1 scenario, 5 new phrases (111 → 116); #376: the C5b sign-off (preview in the document's place, score band, one accept, creating line, row state and repository, skipped stepper stages, two Settings steps reused from features/steps), no scenario added (116 → 121 after the rebase on #332/#374: 8 phrases added, 3 merged away, see docs.feature "Budget (#376)"); #333: the intent interview before the draft, a new path (no scenario walks an interview): 1 scenario, 20 → 21, and 121 → 130 after the rebase on #376 (11 phrases added, 2 merged away; its "N decision cards" step stays its own, main had already rewritten that card step as "only the decision card"; reasons in docs.feature "Budget (#333)")
  'plan/inbox': { scenarios: 6, stepDefinitions: 24 },
  'plan/mockups': { scenarios: 23, stepDefinitions: 116 }, // #360: the toolbar as the frozen frame Ca: Draw | Interact pressed, the visual baseline's 1440x900 dark opening and its screenshot (3 new phrases); #343: the canvas shell's fit / zoom / pan / focus scenario: 11 new phrases, 1 removed; #344: the designer drawer, its drawing / queue / failed moments and the versions strip: 12 new phrases; #345: the UI kit inside the screen (frames Ci, Cj): kit build delay, build-kit next step with the draft hint, choose on the Mockups screen, the build's moments, no Freeze in the bar, a mockup with kit and new components, the Kit drawer's lists, outlined uses and outlines cleared (9 new phrases, extending existing scenarios)
  'shell/language': { scenarios: 42, stepDefinitions: 145 },
  'shell/setup-and-clis': { scenarios: 15, stepDefinitions: 70 },
  'shell/shell-and-home': { scenarios: 30, stepDefinitions: 133 },
};
const SUITES = Object.keys(TODAY);

// the @issue- tags each suite's scenarios carry on 2026-12-02; #37 left with the old New project dialog (#607): its
// scenarios checked the Backlog card of the dialog's review step, which no longer exists
const ISSUES = {
  'ai/agents-and-oracle': [76, 77, 184, 208, 240, 241, 244, 263, 274, 297, 309, 783],
  'ai/night-watch': [87, 214, 239, 278, 279, 335, 337],
  'analyser/reports-and-analyses': [139, 275, 280, 308, 360, 362, 383],
  'analyser/security': [49, 154, 155, 158, 159, 169, 170, 196, 203, 208, 255, 256],
  'build/artifacts': [185, 225, 466, 477, 556],
  'build/backlog': [35, 38, 39, 73, 90, 193, 194, 196, 207, 222, 236, 237, 238, 243, 253, 445, 630, 784],
  'build/product-owner': [26, 95, 160, 161, 162, 234, 242, 481, 609, 670, 785, 806],
  'build/projects': [354, 730, 741, 742],
  'build/releases': [46, 171, 224, 260, 290, 376, 436, 454, 489, 556],
  'build/run-pull-requests': [184, 225, 402, 809, 810, 811, 812],
  'build/runs-list': [199, 310, 378, 631, 634, 650],
  'build/workflows': [27, 40, 474, 485, 488, 554, 568, 729, 790, 791, 794],
  'plan/discovery': [166, 257, 258, 259, 311, 648, 649],
  'plan/documents': [12, 182, 647, 650, 671, 696],
  'plan/inbox': [256, 322],
  'plan/mockups': [189, 191, 192, 194, 195, 625, 835, 836, 837],
  'shell/language': [23, 24, 28, 36, 41, 69, 70, 83, 110, 121, 165, 245, 330, 362, 423, 437, 443, 444],
  'shell/setup-and-clis': [69, 111, 134, 319, 472, 746],
  'shell/shell-and-home': [76, 143, 182, 222, 254, 255, 264, 279, 389, 409, 411, 412, 466, 603],
};

let cached = null;
const inv = () => (cached ||= loadInventory().inventory({ root: ROOT }));
// a suite #223 split into sub-suites (`parent`) counts its sub-suites' scenarios
const familyOf = (suite) => new Set([suite, ...readSuites()
  .filter((s) => s.parent && `${s.front}/${s.parent}` === suite).map((s) => `${s.front}/${s.suite}`)]);
const scenariosOf = (suite) => {
  const family = familyOf(suite);
  return inv().scenarios.filter((s) => family.has(s.suite));
};
// the budget of a suite, or of its sub-suites: scenarios add up, the step budget is the largest one
// (each sub-suite stays at or under its parent's step count of 2026-12-02)
function budgetOf(budgets, suite) {
  const own = [...familyOf(suite)].map((id) => budgets[id]).filter(Boolean);
  if (!own.length) return null;
  return {
    scenarios: own.reduce((a, b) => a + (b.scenarios || 0), 0),
    stepDefinitions: Math.max(...own.map((b) => b.stepDefinitions || 0)),
  };
}

// the walk of each scenario of a feature file: its Given/When step texts (And/But inherit)
function walks(featureFile) {
  const { parseFeature } = loadInventory();
  const out = [];
  for (const sc of parseFeature(fs.readFileSync(path.join(ROOT, featureFile), 'utf8'))) {
    let kind = 'Given';
    const steps = [];
    for (const st of sc.steps) {
      if (st.keyword !== 'And' && st.keyword !== 'But' && st.keyword !== '*') kind = st.keyword;
      if (kind === 'Given' || kind === 'When') steps.push(st.example || st.text);
    }
    out.push({ name: sc.name, walk: steps.join('\n') });
  }
  return out;
}

function i18nTestText() {
  let text = '';
  for (const dir of ['apps/desktop/test', 'packages/shared/test']) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) {
      if (/^i18n-.*\.test\.js$/.test(f)) text += fs.readFileSync(path.join(abs, f), 'utf8');
    }
  }
  return text;
}

test('#220 no two scenarios of one of the 19 suites walk the same Given/When steps', () => {
  const dupes = [];
  for (const suite of SUITES) {
    const features = [...new Set(scenariosOf(suite).map((s) => s.feature))];
    const seen = new Map();
    for (const f of features) {
      for (const w of walks(f)) {
        if (!w.walk) continue;
        if (seen.has(w.walk)) dupes.push(`${suite}: "${w.name}" walks like "${seen.get(w.walk)}"`);
        else seen.set(w.walk, w.name);
      }
    }
  }
  assert.deepEqual(dupes.slice(0, 30), [], `${dupes.length} scenarios repeat another one's walk: merge them into one journey`);
});

test('#220 no scenario of the 19 suites stays @quarantine', () => {
  const left = [];
  for (const suite of SUITES) {
    for (const s of scenariosOf(suite)) if (s.tags.includes('@quarantine')) left.push(`${suite}: ${s.name}`);
  }
  assert.deepEqual(left, [], 'rewrite each in its journey, move it to a release lane (@slow) or drop it with the reason');
});

test('#220 shell/language keeps about 8 tours (at most 10 scenarios)', () => {
  const n = scenariosOf('shell/language').length;
  assert.equal(n > 0, true, 'shell/language keeps its tours');
  assert.equal(n <= 10, true, `shell/language has ${n} scenarios`);
});

test('#220 every @issue tag of the 19 suites is kept by a scenario or named by the i18n unit test its check moved to', () => {
  const carried = new Set(inv().scenarios.flatMap((s) => s.issues));
  const i18n = i18nTestText();
  const lost = [];
  for (const suite of SUITES) {
    for (const n of ISSUES[suite]) {
      if (carried.has(n)) continue;
      if (new RegExp(`#${n}(?!\\d)`).test(i18n)) continue;
      lost.push(`${suite}: @issue-${n}`);
    }
  }
  assert.deepEqual(lost, [], 'issue tags no scenario carries any more and no i18n unit test names');
});

test('#220 e2e-suites.json lowers each suite\'s scenario budget to its new count and never raises a step budget', () => {
  const budgets = Object.fromEntries(readSuites().map((s) => [`${s.front}/${s.suite}`, s.budget || {}]));
  const wrong = [];
  let total = 0;
  for (const suite of SUITES) {
    const n = scenariosOf(suite).length;
    total += n;
    const b = budgetOf(budgets, suite);
    if (!b) { wrong.push(`${suite}: no budget`); continue; }
    if (b.scenarios !== n) wrong.push(`${suite}: budget ${b.scenarios}, ${n} scenarios`);
    if (!(b.scenarios <= TODAY[suite].scenarios)) wrong.push(`${suite}: scenario budget ${b.scenarios} over today's ${TODAY[suite].scenarios}`);
    if (!(b.stepDefinitions <= TODAY[suite].stepDefinitions)) wrong.push(`${suite}: step budget ${b.stepDefinitions} over today's ${TODAY[suite].stepDefinitions}`);
  }
  assert.deepEqual(wrong, []);
  const before = Object.values(TODAY).reduce((a, t) => a + t.scenarios, 0);
  assert.equal(total < before, true, `the 19 suites have ${total} scenarios, ${before} before the merge`);
});

test('#220 docs/agents/testing/e2e-suites.md shows a journey scenario as the example to follow', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs/agents/testing/e2e-suites.md'), 'utf8');
  const blocks = [...doc.matchAll(/```gherkin\n([\s\S]*?)```/g)].map((m) => m[1]);
  const journey = blocks.find((b) => /Scenario:/.test(b) && /@issue-\d+[\s\S]*@issue-\d+/.test(b) && /\bThen\b[\s\S]*\bWhen\b[\s\S]*\bThen\b/.test(b));
  assert.equal(Boolean(journey), true, 'a ```gherkin block with one Scenario that keeps several @issue tags and walks When … Then … When … Then');
  assert.match(doc, /journey/i);
});
