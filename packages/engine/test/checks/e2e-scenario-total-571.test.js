// #571: a selected E2E round says how many of the project's scenarios it ran ("37 of the 686 scenarios"):
// featureScenarioCount (visual-baselines.js) counts the .feature files' scenarios, runSuite's
// scenarioTotal names them in the message and in output.scenarios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { featureScenarioCount } = require('../../engine/visual-baselines');
const { runSuite } = require('../../engine/suite-step');

function tmpRepo(t) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'scenario-total-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('#571 featureScenarioCount: one per scenario, one per Examples row of an Outline, @quarantine out', (t) => {
  const dir = tmpRepo(t);
  fs.mkdirSync(path.join(dir, 'features', 'a'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'features', 'a', 'one.feature'), [
    'Feature: One',
    '  Scenario: first',
    '    Given a thing',
    '  @quarantine',
    '  Scenario: parked',
    '    Given a thing',
    '  Scenario Outline: many',
    '    Given <x>',
    '    Examples:',
    '      | x |',
    '      | 1 |',
    '      | 2 |',
    '      | 3 |',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'features', 'two.feature'), 'Feature: Two\n  Scenario: only\n    Given a thing\n');
  fs.mkdirSync(path.join(dir, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'x', 'skip.feature'), 'Feature: X\n  Scenario: no\n');
  assert.equal(featureScenarioCount(dir), 5);
});

test('#571 featureScenarioCount: null without any .feature file (the total is unknown)', (t) => {
  assert.equal(featureScenarioCount(tmpRepo(t)), null);
  assert.equal(featureScenarioCount(''), null);
});

test('#571 runSuite: a selected E2E round says "N of the M scenarios", not just "passed"', async () => {
  const out = await runSuite({ command: 'npm run test:e2e -- --grep "@smoke"', mock: true, round: 1, scenarioTotal: 686 });
  assert.equal(out.status, 'pass');
  assert.equal(out.scenarios.total, 686);
  assert.ok(Number.isInteger(out.scenarios.ran));
  assert.match(out.message, new RegExp(`^The selected E2E scenarios \\(${out.scenarios.ran} of the 686 scenarios\\) passed`));
});

test('#571 runSuite: a selected round of a project without .feature files says its total is unknown', async () => {
  const out = await runSuite({ command: 'npm run test:e2e -- --grep "@smoke"', mock: true, round: 1, scenarioTotal: -1 });
  assert.equal(out.scenarios.total, null);
  assert.match(out.message, /^The selected E2E scenarios \(.*the project's total is unknown\)/);
});

test('#571 runSuite: a whole round (no scenarioTotal) keeps its message and has no scenarios', async () => {
  const out = await runSuite({ command: 'npm run test:e2e', mock: true, round: 1 });
  assert.match(out.message, /^The suite passed/);
  assert.equal(out.scenarios, undefined);
});
