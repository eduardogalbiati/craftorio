---
order: 115
---

<!-- section:workflows -->
**Tests: on or off, per workflow and per run** (#203; inputs `unit_tests` and `e2e_tests`, shown
like `mode` in the Start drawer, the roadmap item's Edit form and the Backlog's Assign dialog, with
the workflow's default). The test step is the largest cost of a run (about half of it), so:
- `unit_tests`: **Write and run** (default) = the test writer writes the change's tests and runs the
  focused ones, then the orchestrator runs the whole suite; **Run existing** = no test writer for
  unit tests, the suite runs once without an agent and its failures go to the developer; **Off** =
  no suite at all.
- `e2e_tests`: **Write** (default) = the issue's BDD scenarios are written and checked to parse (run
  at release by `e2e-release`); **Write and run** = also run here (slow: it starts the app);
  **Off** = none.
- Both off: the run goes from the code review straight to the build (no test step); the build,
  the evidence, the verification and the merge always run. Nothing off is reported as tested: the
  run's Details show a badge per input ("Unit tests: Off", the source on hover: workflow default or
  chosen for this run), and the gates and the verifier get the same sentence. To test later, all
  together: the `test-backfill` workflow.
- Your own defaults: change `default:` of these inputs in the workspace copy of the workflow. A
  copy changed only in its inputs' defaults still gets the app's new versions (your values kept).

**The orchestrator runs the suite, not an agent** (#177): after the test writer's turn, the `suite`
step (no agent) runs the project's whole test suite once (`test_command`, else found from the
project's files: `npm test`, `go test ./...`, `mvn test`, `dotnet test`, `pytest`…), saves the output
in the run's `logs/suite-<round>.log` and gives the test writer only the failing tests (name, file,
first lines of the error) and the log's path: at most 2 rounds, then the `test_failed` gate. Tests
that also fail on the base (the test writer's pre-existing failures) are reported, never chased.
The test writer runs only focused tests; a whole-suite command it starts anyway is noted in the
run as a warning. The summary counts the suite runs (`suite_runs: { engine, agents }`).
**Suite scope** (#175, project setting `suite_scope`): **Whole suite** (default since #571, for a new
and an imported project) runs every test file each round; a map found in the repository changes
nothing, only a saved setting turns a selection on (Craftorio saves By module in its
`.craftorio/project.yaml`). Turn a selection on only when the project has modules with contracts
(`modules.json`) or a described map; a selected round says how many of the suite's test files it ran.
**By module** runs, every round, the tests of
the modules the change touches and of the modules that use them directly (from
`packages/engine/modules.json`; #178: only their `contract.test.js` when the changed module's contract
hash in `packages/contract/module-contracts.json` is unchanged and they use only its entry), plus the changed tests, the tests reading a changed file, the
repository guards and the other workspaces' tests the change reaches; the whole suite runs at release
and, with Settings › Execution › Base check on, on each project's base when the Night watch ends (a red
test names the runs that merged since the last green commit). By module runs no whole suite in the
run, so the run measures no coverage (coverage is measured only on a whole run).
The front follows the same rule (#244, from `fronts/modules.json`): a changed screen or kit file runs
every test of its module (page tests included), and the modules using it directly (requiring its files
or calling its page globals) run only their `contract.test.js`, or all their tests when its public
globals (its entry's `entry_hash`) changed; one level up only. A changed channel schema runs the
screens calling it, a changed catalog the modules owning its keys' namespaces; a test reading a changed
file still runs, and a front file in no module selects as Affected.
A project without that map, or a change in no module, selects as **Affected** (the tests the change
reaches through imports). Either way the selected tests are the run's gate (#521): the whole suite
runs in the run only when the selection reaches more than half of the test files or none of the
changed code, or cannot be computed; it runs at release and every night
(`.github/workflows/unit-nightly.yml`).
A suite is never cut for its total time (#570): a round is stopped only when nothing moved for 10
minutes (no output and no work by its processes), and the gate says "stopped: nothing moved" apart
from failing tests. A suite step's `timeout:` in your own workflow is still a limit on its total
time; the bundled workflows set none.
A round that was stopped is checked like a failure (#396): each test file still running reruns
alone on the branch and, when it hangs there too, alone on the base (each with its own timeout, at
least 2 min); a file that passes alone, or hangs or fails on the base too, is reported outside the
change instead of failing "the whole suite".

<!-- section:local-hero -->
- **Tests on or off** (#203): the same `unit_tests` / `e2e_tests` inputs and the same `suite` step (the orchestrator runs the run's selected tests each round, #177, #521) in both modes. With unit tests off nothing is reported as tested: `verify_failed` and the verifier say so, and the run's Details show it.
- **Suite red outside the change** (#396, input `suite_red_outside_change`): *Ask* (default) = a red suite opens `test_failed` as before; *Continue* = a suite whose failures are all outside the change goes on to the build and the merge, the run marked **Not tested green** (Run screen, chat, `summary.json` `tested`). A failure in the change still opens the gate.
- **A project with no tests** (#71, input `no_tests`, Feature and Fix): *Continue* (default) = with no test command and no test file the suite is not run and the run goes on, marked **Not tested: the project has no tests**; *Ask* = the gate waits for you. Test files with no known command always ask for `test_command`.
