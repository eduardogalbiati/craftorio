// @ts-check
// The run's own machine steps, the one entry the run loop (engine/workflow.js) reaches them through (#179):
// the WorkflowRun methods of each step module, mixed into the prototype after the kernel's (outputs,
// transitions, gates, sessions, turns, accounts, costs, supervision, checkout, resume, setup), and the
// type → method table of the plain machine steps. The kernel files of packages/engine/engine/run/ require
// no step module; a new step module joins the run by being listed here. The steps of the modules above the
// run (security, releases, refactor) join through the step registry (run/step-registry.js, #177).

'use strict';

const { methods: affectedRoundMethods } = require('./affected-round');
const { methods: breakOnPurposeMethods } = require('./break-on-purpose');
const { methods: historyGuardMethods } = require('./history-guard');
const { methods: commitCheckStepMethods } = require('./commit-check-step');
const { methods: dependencyCheckStepMethods } = require('./dependency-check-step');
const { methods: formatCheckStepMethods } = require('./format-check-step');
const { methods: issuePreconditionsMethods } = require('./issue-preconditions'); // #609
const { methods: machineStepsMethods } = require('./machine-steps');
const { methods: measureStepMethods } = require('./measure-step');
const { methods: projectMapStepsMethods } = require('./project-map-steps');
const { methods: recordReleaseStepMethods } = require('./record-release-step');
const { methods: secretScanStepMethods } = require('./secret-scan-step');
const { methods: testRequestsMethods } = require('./test-requests');
const { methods: throwawayCopyMethods } = require('./throwaway-copy');
const { PLAIN_MACHINE_STEPS } = require('./plain-machine-steps'); // machine steps: type → method

/** @typedef {typeof affectedRoundMethods & typeof breakOnPurposeMethods & typeof commitCheckStepMethods & typeof dependencyCheckStepMethods & typeof formatCheckStepMethods & typeof historyGuardMethods & typeof issuePreconditionsMethods & typeof machineStepsMethods & typeof measureStepMethods & typeof projectMapStepsMethods & typeof secretScanStepMethods & typeof testRequestsMethods & typeof throwawayCopyMethods} StepParts */

// the step modules' method sets, in the order they join WorkflowRun.prototype
const STEP_METHODS = [
  affectedRoundMethods,
  breakOnPurposeMethods,
  historyGuardMethods,
  commitCheckStepMethods,
  dependencyCheckStepMethods,
  formatCheckStepMethods,
  issuePreconditionsMethods,
  machineStepsMethods,
  measureStepMethods,
  projectMapStepsMethods,
  recordReleaseStepMethods,
  secretScanStepMethods,
  testRequestsMethods,
  throwawayCopyMethods,
];

module.exports = {
  PLAIN_MACHINE_STEPS,
  STEP_METHODS,
};
