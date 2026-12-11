// #595: details of import-rules.js the acceptance tests leave open: the rules of the approved regras.json (its
// examples), the option lists of onboarding-model.js, names in reasons, hidden questions, settings with the facts.
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../import-rules');
const { PROFILE, CHOICES } = require('../onboarding-model');

const optionsOf = (id) => rules.questions.find((q) => q.id === id).options;
const options = (recs) => Object.fromEntries(Object.entries(recs).map(([id, r]) => [id, r.option]));

// regras.json `exemplos`, its facts in this module's names
const BASE = {
  folder: 'none', remote: 'platform', canPush: 'yes', history: 'yes', people: 'one', landing: 'direct',
  testBranch: 'no', testBranchPublishes: 'nothing', previews: 'no', releaseBranches: 'no', tests: 'none', ci: 'none',
  mainPublishes: 'nothing', versions: 'none', rc: 'no', tagPublishes: 'no', sensitive: 'none', online: true,
};

test('#595 the changes, tests, CI and release options are the onboarding model\'s own lists', () => {
  assert.deepEqual(optionsOf('changes'), PROFILE.mode);
  assert.deepEqual(optionsOf('release'), Object.keys(CHOICES.release));
  for (const t of PROFILE.tests) assert.equal(rules.FACTS.tests.includes(t), true);
  assert.deepEqual(rules.FACTS.ci, PROFILE.ci);
});

test('#595 example "alone, only main, no tests": nothing goes out alone', () => {
  const r = options(rules.recommend({ ...BASE, repo: 'you/my-site' }, {}));
  assert.equal(r.changes, 'local');
  assert.equal(r.test_environment, 'none');
  assert.equal(r.when_release, 'decide');
  assert.equal(r.push, 'no');
  assert.equal(r.ai_merge, 'no');
  assert.equal(r.test_order, 'after');
});

test('#595 example "a team with stage to test and main in production"', () => {
  const facts = {
    ...BASE, people: 'many', landing: 'reviewed', testBranch: 'yes', testBranchPublishes: 'environment', tests: 'unit',
    ci: 'pr+release', mainPublishes: 'customers', versions: 'manual', tagPublishes: 'yes', sensitive: 'found',
    baseBranch: 'stage', releaseBranch: 'main', testFile: '.github/workflows/deploy-stage.yml', n: 4,
  };
  const recs = rules.recommend(facts, {});
  const r = options(recs);
  assert.equal(r.changes, 'remote');
  assert.equal(r.test_environment, 'branch');
  assert.match(recs.test_environment.reason, /deploy-stage\.yml.*`stage`/);
  assert.equal(r.work_branch, 'stage');
  assert.equal(r.promote, 'direct');
  assert.equal(r.publisher, 'automation');
  assert.equal(r.ask_first, 'marked');
  assert.equal(r.ai_merge, 'yes');
  assert.match(recs.changes.reason, /4 people/);
});

test('#595 example "open source with a fork": the AI never merges, merging alone is unavailable', () => {
  const facts = { ...BASE, canPush: 'no', people: 'many', landing: 'reviewed', tests: 'unit+e2e', ci: 'pr+release', versions: 'milestone', rc: 'yes', tagPublishes: 'yes' };
  const recs = rules.recommend(facts, {});
  assert.equal(recs.changes.option, 'fork');
  assert.equal(typeof recs.changes.unavailable.remote, 'string');
  assert.equal(recs.test_environment.hidden, true);
  assert.equal(recs.ai_merge.option, 'no');
  assert.equal(typeof recs.ai_merge.unavailable.yes, 'string');
  assert.deepEqual(recs.ai_merge.options, ['no', 'yes']);
});

test('#595 a tests fact left null with no test command reads as no tests (onboarding-model noTests)', () => {
  const recs = rules.recommend({ tests: null }, {});
  assert.equal(typeof recs.ai_merge.discouraged.yes, 'string');
  assert.equal(rules.recommend({ tests: null, testCommand: 'npm test' }, {}).ai_merge.discouraged, undefined);
});

test('#595 with online unknown, the test environment is asked and delivery is not', () => {
  const recs = rules.recommend({}, {});
  assert.equal(recs.test_environment.hidden, false);
  assert.equal(recs.delivery.hidden, true);
});

test('#595 a hidden question ignores the person\'s answer and says why it is hidden', () => {
  const recs = rules.recommend({ remote: 'platform' }, { changes: 'remote', push: 'yes' });
  assert.equal(recs.push.hidden, true);
  assert.equal(recs.push.option, 'no');
  const changes = rules.whatChanged({ remote: 'platform' }, { changes: 'local' }, { changes: 'remote' });
  const push = changes.find((c) => c.question === 'push');
  assert.deepEqual(push.hidden, { before: false, after: true });
  assert.match(push.reason, /working alone/);
});

test('#595 with the facts, a hidden question\'s answer is not a setting', () => {
  assert.equal(rules.toSettings({ changes: 'remote', push: 'yes' }, { remote: 'platform' }).push_after_merge, undefined);
  assert.equal(rules.toSettings({ changes: 'local', push: 'yes' }, { remote: 'platform' }).push_after_merge, 'yes');
});

test('#595 a name with $ signs stays as it is in a reason', () => {
  const recs = rules.recommend({ baseBranch: 'a$&b' }, {});
  assert.equal(recs.work_branch.option, 'a$&b');
  assert.match(recs.work_branch.reason, /`a\$&b`/);
});

test('#595 settings missing a field read back without that answer', () => {
  assert.deepEqual(rules.fromSettings({ baseBranch: 'main' }), { work_branch: 'main' });
  assert.deepEqual(rules.fromSettings(undefined), {});
  assert.deepEqual(rules.toSettings(undefined), {});
});
