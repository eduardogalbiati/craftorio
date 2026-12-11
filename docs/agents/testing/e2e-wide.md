# E2E for a change every screen loads

A change to code every screen loads (`everyScreen` of `e2e-suites.json`) runs every E2E suite, never none (#522).

## The list: `everyScreen`

Besides `suites`, `e2e-suites.json` lists the code every screen loads: `packages/shared/**`, the
ui-kit's root files (`packages/ui-kit/*.js`, `*.css`) and the renderer shells (`apps/*/renderer/**`).
A `!glob` leaves files out: tests, Markdown and the i18n strings (one changed string is not a reason
to run 46 suites; the #507 probe stays narrow). The rule lives in `packages/engine/engine/e2e-wide.js`
(`everyScreenFiles`, `wideChange`).

## What selects every suite

A changed file that matches `everyScreen`, is not left out, and that no suite's `sources` names. A
file a suite names stays with that suite: `packages/shared/roadmap-model*` selects the roadmap
sub-suites only. Why: the #508 probe changed `packages/shared/run-inputs.js`, which matched no
suite, and its run had no E2E at all.

## Who reads it

- `scripts/e2e-screens.js` `selectE2e` (the run's `--changed` and CI's `scripts/e2e-affected.js`):
  every suite, logged in one line ("E2E: every suite (46): packages/shared/run-inputs.js reach every
  screen"). An engine-only change (no suite, nothing in `everyScreen`) keeps the smoke set; a file of
  one screen keeps its suite. In CI every suite runs in shards ([ci-e2e.md](ci-e2e.md), #563).
- `workflows/feature.yaml`: the transitions to the `e2e` step also take it when the branch changed such
  a file (`(worktree_dir | e2e_wide(inputs.base_branch)) | length`, `e2e_selection` not `smoke`), even
  when the issue got no scenario of its own; with `e2e_selection: full` (the default, #571) the step
  runs the whole suite with no filter. The Fix workflow has no E2E step.
- A project without `everyScreen` keeps the selection by `sources` only.

## An option: `everyScreenInRuns: false`

With `"everyScreenInRuns": false` in `e2e-suites.json`, a run's `--changed` takes the suites of the screens it touched
plus `@smoke`, and says which files reach every screen; every suite then has to run on the base from time to time.
Without the key everything is as above. This repository used it for one morning. Owner, 2026-12-11: its runs and its
pull requests take every suite, so that only what passed everything reaches `main` and a release has nothing left to find.
