// #611: the two-branch rule shared by the engine and the Start panel (packages/shared/project-branches.js), and
// run-inputs.js isOn: an invalid production name is no second branch on either side.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { pairBranches, runBranches, validBranchName } = require('../project-branches');
const { isOn } = require('../run-inputs');
const { projectBranches } = require('../../engine/domains/project/project-branches');
const baseRef = require('../../engine/engine/base-ref');

test('#611 pairBranches takes the first valid name of each list and pairs production with work by default', () => {
  assert.deepEqual(pairBranches(['', ' hml ', 'x'], [null, 'prod']), { work: 'hml', production: 'prod', twoBranches: true });
  assert.deepEqual(pairBranches(['hml'], []), { work: 'hml', production: 'hml', twoBranches: false });
  assert.deepEqual(pairBranches(['hml'], ['bad..name']), { work: 'hml', production: 'hml', twoBranches: false });
  assert.deepEqual(runBranches(pairBranches(['hml'], ['prod']), { urgent: true }), { from: 'prod', to: 'prod', bringTo: 'hml' });
});

test('#611 the engine names its sources and keeps the same rule', () => {
  assert.deepEqual(projectBranches({ runDefaults: { base_branch: 'hml' }, productionBranch: '-x' }), { work: 'hml', production: 'hml', twoBranches: false });
  assert.equal(baseRef.validBranchName, validBranchName);
});

test('#611 isOn reads a yes/no without throwing', () => {
  for (const v of [true, 'true', 'yes', 'on', '1', ' TRUE ']) assert.equal(isOn(v), true, String(v));
  for (const v of [false, 'false', 'no', '', null, undefined, 'maybe', 1]) assert.equal(isOn(v), false, String(v));
});
