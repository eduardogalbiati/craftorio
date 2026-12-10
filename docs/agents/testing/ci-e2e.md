# The E2E of a pull request in CI

What `ci.yml` runs of the E2E suite on a pull request, in how many shards, and how a shard that runs out of time is reported (#563).

## What runs

A pull request runs the smoke set and the suites of the screens it touched (owner decision of
2026-12-07, the mapping of #218). A file every screen loads selects every suite (#522). A PR that
touches no screen runs the smoke set alone. The full suite still runs every night (`e2e-nightly.yml`).

By hand (Actions › CI › Run workflow) the smoke set runs alone; `e2e_every_suite` runs every suite in
shards, as a PR that touches every screen would. Use it to measure the E2E part of such a PR.

## Two jobs: `e2e-plan`, then `e2e (<i>/<n>)`

- **`e2e-plan`**: `scripts/e2e-affected.js` maps the PR's files to suites and splits them in shards
  (`shardPlan`). Its log names each suite with the files that chose it, then each shard.
- **`e2e (<i>/<n>)`**: one job per shard, Ubuntu (the `-linux` visual baselines), one worker
  (auto on a 4-vCPU runner). Both lanes of `playwright.config.js` run, `@visual` one at a time.
- **`test`**: needs both; green only when every shard is. It stays the one check name to watch.

Why shards: one job with one worker was cancelled at its 20-minute limit on every PR that selected
every suite (about 690 scenarios, ~10 s each on a hosted runner: close to two hours).

## How the selection is split

- **Whole suites**: every scenario has exactly one `@screen-` tag, so it runs in exactly one shard.
- **The smoke set in shard 1**: the other shards pass `--grep-invert @smoke`, so a smoke scenario of a
  suite in shard 3 runs once, in shard 1.
- **Size**: about 40 scenarios a shard (~7 min), at most 15 shards (`PER_SHARD`, `MAX_SHARDS`). Up to
  40 scenarios (the smoke set and a suite or two) stay one job. Suites go to the least loaded shard,
  largest first, counted in the default lanes (no `@slow`, `@webgl`, `@exploratory`).
- **Nothing left out**: past 15 shards the shards grow instead; the log says so. Nothing is left to
  the nightly run.

`test/e2e-shards-563.test.js` checks the split on the repository's feature files: every selected
scenario is picked by exactly one shard's grep, for one suite, every suite and none.

## Limits and the shard's summary

- **Playwright's `--global-timeout`, 15 min**: it ends a slow shard and still writes
  `.test-output/e2e/results.json`. The step's own limit is 17 min, the job's 20.
- **`scripts/e2e-shard-summary.js`** (always): adds the shard, its suites and the passed, failed and
  not-run counts to the job summary. A shard that ran out of time says so, with how many scenarios
  were left and which, and adds an `::error` annotation, instead of a bare "cancelled".
- **Artifacts**: a failed shard uploads its results and traces as `e2e-results-<i>-of-<n>`.

## Forks and runners

No secret is used: a fork's PR runs the same shards. The free plan runs 20 jobs at once and a
PR's other jobs take about 14, so some shards may queue; a job's limit counts from its start.
