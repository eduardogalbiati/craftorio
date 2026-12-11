# Tests on the project's CI (#614)

Where a run's tests run (`tests_where`, a project choice): on this computer (the default) or on the project's CI, and what the CI choice changes in the suite step, the `ci` wait and the run slots.

- **The choice**: the input `tests_where` (`local` | `ci`, `project: true`) of feature.yaml, fix.yaml,
  refactor.yaml and chore.yaml; a project saves it in Settings › Workflow parameters (or `.craftorio/project.yaml`
  `kinds.<kind>.tests_where: ci`, or the project page's run defaults, `project-run-defaults.js` OVERRIDABLE).
  `ci` needs Remote or Fork + PR and `ci: pr+release`: the input's `refuse: [{ when, reason }]` (run/setup.js
  checkRefusals, an expression over the inputs) fails the start with the reason otherwise.
- **The suite step** (`scope: changed`, run/machine-steps.js changedTestsRound, `machine.changedTests`): each round
  runs only the test files the run wrote or changed since the base (deleted ones left out) plus the guards
  (`test/guards.json`), never the whole suite; no such file is a `pass` with no command ("No test file to run
  here"). feature.yaml never goes to its E2E step. The rule checks (check-pipeline) run as before. A pass sets
  `tested: "awaiting CI"`; the pr-pipeline's `ci` clears it on green (`""`), or says `not tested on CI` when the
  repository's CI does not run on pull requests after all (`no_trigger_output`). The PR/MR body says where each
  suite ran (the `ci` prompt). Simulation: one simulated test file.
- **The wait holds no slot**: while the `ci` step polls its checks (`pollAgain`, a `pr_checks` wait of a `ci` run)
  the run has `ciWait` set, and the service's onlyWaits counts it in no limit, like a PR monitor (#423); runs:slots
  gives `onCi` ("· 2 on their pull request" on the Runs list and the Roadmap). Work clears it and waits for a free slot first
  (`leaveCiWait` → waitForSlot): the agent woken by a red check (its delegation to the developer follows in the
  same slot), a loop limit, a non-green end; a green end goes on to the PR monitor with no wait. A runner lost is
  re-run once by the engine (wait-probe.js rerunFailedJobs) with no slot. A run the app died in while it polled
  (its next step's last event a `poll` / `rerun` probe, recover.js inCiWait) continues without a slot.
- **Merged only green**: the PR monitor and the project's auto merge (#422) are unchanged: they merge only when
  every required check passed on the last commit.
