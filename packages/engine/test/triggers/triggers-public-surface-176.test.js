// Characterization of the triggers module before its typed entry (#176): the exports other modules
// and the service use today (service/areas/triggers.js, service/areas/pr-review.js,
// domains/project/project-manifest.js) and what the pure ones return. Pins what the code does now.
const test = require('node:test');
const assert = require('node:assert/strict');

const triggers = () => require('../../domains/triggers/triggers');
const platformEvents = () => require('../../domains/triggers/platform-events');

const typeOf = (v) => (Array.isArray(v) ? 'array' : typeof v);

test('#176 pin: the triggers exports used outside the module', () => {
  const surface = {
    triggers: [triggers(), ['claimEvent', 'createTriggerWatcher', 'eventNotice', 'readTriggerState', 'validateTriggers']],
    'platform-events': [platformEvents(), ['authorizeActor', 'readEvents', 'readGithubEvents', 'readGitlabEvents']],
  };
  for (const [file, [mod, names]] of Object.entries(surface)) {
    for (const name of names) assert.equal(typeOf(mod[name]), 'function', `${file}.${name}`);
  }
});

test('#176 pin: eventNotice warns only for a pull request comment', () => {
  const { eventNotice } = triggers();
  const notice = eventNotice({ kind: 'pr_comment' });
  assert.equal(notice.startsWith('This run was started by a comment on a pull request (author unknown).'), true);
  assert.equal(notice.endsWith('\n\n'), true);
  assert.equal(eventNotice({ kind: 'comment', author: 'bob', text: 'do x' }), '');
  assert.equal(eventNotice({ kind: 'push' }), '');
});

test('#176 pin: validateTriggers keeps the valid rules and refuses an unknown event', () => {
  const { validateTriggers } = triggers();
  assert.deepEqual(validateTriggers([], { workflows: ['feature.yaml'] }), { triggers: [], problems: [], refused: [] });
  assert.deepEqual(
    validateTriggers([{ on: 'issue_labeled', label: 'go', workflow: 'feature.yaml' }], { workflows: ['feature.yaml'] }),
    { triggers: [{ on: 'issue_labeled', workflow: 'feature.yaml', inputs: {}, label: 'go' }], problems: [], refused: [] },
  );
  const problem = 'triggers[0]: unknown event "nope" (one of issue_labeled, pr_comment, ci_failed, config_changed).';
  assert.deepEqual(validateTriggers([{ on: 'nope', workflow: 'zzz.yaml' }], { workflows: ['feature.yaml'] }), {
    triggers: [],
    problems: [problem],
    refused: [{ on: 'nope', label: null, mention: null, branch: null, workflow: 'zzz.yaml', problem }],
  });
});
