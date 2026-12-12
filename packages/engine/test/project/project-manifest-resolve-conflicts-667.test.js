// #667: the off switch of the run resolving its own PR's conflict with the base, read from the project's settings.
// On by default. Acceptance tests, written before the code.
//
// Seams (the interface these tests assume):
//   const { parseManifest } = require('../../domains/project/project-manifest');
//   parseManifest(text) -> { ...as today, resolve_conflicts }   // .craftorio/project.yaml `resolve_conflicts: false`
//     no key -> true; `false` -> false; anything else -> true
//   run.resolveRunSettings(raw) (engine/run/setup.js, #439) -> { ...as today, resolve_conflicts?: false }
//     the start gives the project's value with the inputs; only `false` is kept (absent = on), so a resume keeps it
//     and the PR monitor reads `ctx.resolve_conflicts === false` (pr-monitor-conflict-667.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');

const manifest = () => require('../../domains/project/project-manifest');
const setup = () => require('../../engine/run/setup');

const WORKFLOWS = `version: 1
workflows:
  - name: software-development
    category: team
`;

test('#667 a manifest without resolve_conflicts reads it on', () => {
  assert.equal(manifest().parseManifest(WORKFLOWS).resolve_conflicts, true);
});

test('#667 resolve_conflicts: false in the manifest turns it off', () => {
  assert.equal(manifest().parseManifest(`${WORKFLOWS}resolve_conflicts: false\n`).resolve_conflicts, false);
});

test('#667 a resolve_conflicts value that is not a boolean leaves it on', () => {
  assert.equal(manifest().parseManifest(`${WORKFLOWS}resolve_conflicts: maybe\n`).resolve_conflicts, true);
});

test('#667 the project\'s switch off reaches the run as a run setting (resolve_conflicts false)', () => {
  const { methods } = setup();
  const out = methods.resolveRunSettings.call({}, { resolve_conflicts: false });
  assert.equal(out.resolve_conflicts, false);
});

test('#667 no switch given: the run setting is left out (on by default)', () => {
  const { methods } = setup();
  const out = methods.resolveRunSettings.call({}, {});
  assert.equal('resolve_conflicts' in out, false);
});
