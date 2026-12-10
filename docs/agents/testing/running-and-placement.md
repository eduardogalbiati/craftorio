# Running tests and where a new test goes

What `npm test` runs, CI, and the folder and file a new test belongs in.

## Running and CI

- `npm test` = node:test unit tests (`test/*.test.js`, `test/<area>/*.test.js` and every workspace's
  `<workspace>/test/` (`packages/shared/test/`, phase 2 of the reorganisation study; `npm test -w
  packages/shared` runs one workspace's), listed by
  `scripts/test.js`) + a full mock run of software-development.

## Where a new test goes

- **An engine test goes in its module's folder** (#174, step 2 of #172): `packages/engine/test/<module>/`
  (a slow one in `packages/engine/test/slow/<module>/`), never at the root of `test/` and never in a
  folder that is no module (`npm run check`'s `test-owners` rule, `scripts/test-owner-rule.js`, names
  the file). The module is the one the test mainly tests (the module of its direct requires); a test
  that needs several modules together (a whole simulated run, the service composition) goes to the
  highest module it requires (`service`, `run`), not to a shared bucket. The modules are the
  folders of `packages/engine/test/` (`MODULES` in `scripts/test-owner-rule.js`): the domains
  `usage` and `analytics` are `insights`, `machine` and `cli` are `platform`, `account` and
  `session` are `workspace`, `discovery`, `local` and `seed` are `project`, `supervisor` is `run`.
- **A front test goes in its module's folder** (#506, #241): the `tests` folder of the module of
  `fronts/modules.json` it mainly tests (the module of its direct requires or of
  `loadApp({ modules })`), one owner per test. A screen test: `fronts/<front>/test/<suite>/` (the
  screen's E2E suite name, e.g. `fronts/build/test/backlog/`); a kit test:
  `packages/ui-kit/test/<module>/` (`design-kit`, `frame`, `run-kit`, `settings`, `language`,
  `setup-and-clis`, `shell-and-home`, `page-api`, `composition`); the base models and catalogs stay
  in `packages/shared/test/`. A slow one: `<package>/test/slow/<folder>/`. A test covering two
  screens is split, or placed with the one it asserts on. Never at the root of a front's or the
  kit's `test/` nor in a folder that is no module: `npm run check`'s `front-test-folders` rule
  (`scripts/front-test-folders.js`) names the file and its folder. The tests not moved yet are
  frozen in `scripts/front-test-roots.json`, a list that only shrinks (moving one: `node
  scripts/front-test-folders.js --write` drops it). A new module names its `tests` folder.
- Into the existing file of its area, never appended to a catch-all file. The service's tests are
  one file per area in `packages/engine/test/service/<area>.test.js`, matching `packages/engine/service/areas/<area>.js` (and the
  channel files in `packages/engine/service/channels/`), with the shared scratch workspace and fake host in
  `packages/engine/test/service/helpers.js`.
- A new area (a new `packages/engine/service/areas/<area>.js`, a new module) gets a new test file; no list to
  edit: `scripts/test.js` finds it.
- A domain module's tests (`packages/engine/domains/<domain>/<module>.js`) live in the folder of its module
  in `packages/engine/test/<module>/`, the Electron
  host's (`apps/desktop/host/`) in `test/host/`; a workspace package's tests in its own `test/` folder, required
  relative to it (`../<module>`), and from another package through the package name
  (`@craftorio/shared/test/i18n-sandbox`, `@craftorio/engine/test/service/contract/harness`):
  `packages/engine/test/` holds the engine's by module (`<module>/`, the service's in `service/`, the
  contract suite in `service/contract/`), the slow runs (`slow/<module>/`), the fixtures (`fixtures/`) and the helpers
  `engine-helpers.js`, `worktree-helpers.js` (required as `../<helper>`); `packages/shared/test/` the shared modules'. The root
  `test/` keeps the repository's own tests (scripts, docs, packaging, the test runner), the renderer's
  and the host's until phase 2's desktop package, and their helpers (`mini-dom.js`, …), required as
  `../<helper>`.
- **A page test names its modules** (#242): `loadApp({ modules: ['build/backlog'] })`
  (`packages/ui-kit/test/renderer-app-harness.js`) and `loadPage({ modules })`
  (`agent-chat-page-harness.js`) run the base layers (`fronts/modules.json`, below its
  `screen_layer`) plus the named modules, in the page's order; an unknown name throws.

  Name the screen under test and the screens it calls at run time, as literals in the call (the
  discovery board: `plan/discovery`, `plan/documents`, `plan/inbox`). The test selection
  (`packages/engine/engine/affected-tests.js`) reads those names.

  A change to a module's script selects the page tests that load it; a base-layer change (`toast.js`)
  or a change to `index.html` selects every page test. A call with no `modules` loads the whole page.
- Tests never read live documents (#695): a document under `docs/work/` is edited by people and
  docs PRs that run no test, so a test copies it into its `test/fixtures/` and reads the copy.
  `npm run check`'s `test-fixtures` rule (`scripts/test-fixture-rule.js`) names each test file and
  line that reads a path under `docs/work/`.
- Generated files fail before the suite, not in it: `npm run check`'s `generated` rule
  (`scripts/generated-files.js`, run by a run's rule_check after every developer commit) says when
  `packages/contract/contract.json` or the contract hash pinned in
  `packages/engine/test/service/one-front-composition-590.test.js` is behind the engine (`npm run
  contract` rewrites both; add a changeset for `@craftorio/contract`), and when a `docs/agents/` file
  grows over 200 lines (split it into `docs/agents/<topic>/`, then `npm run docs`).
- Node 24's test reporter is "spec", not TAP: look for `ℹ pass N` / `✖`, not `# pass`.
- `npm test` must pass on Windows, Linux and macOS: `ci.yml` runs a matrix (checks `test (<os>)`)
  plus a combined `test` check that is green only when every planned OS is. PRs run Ubuntu +
  Windows; macOS only for platform-sensitive paths or the `ci:macos` label, weekly and on manual
  runs (`scripts/ci-plan.js`, Actions minutes: macOS counts ×10). `preview.yml`/`deploy.yml` build
  on each OS (see [environment.md](../environment.md)) and skip `npm test` when CI already passed on the same code (the `ci/tested`
  status CI records on the PR head, with the tree it tested: pending at the start of each run, then
  its result, so only the latest run counts). Tests that pass
  locally can still fail on another OS: CI is the judge.
- The Electron part of `test/checks/screenshot.test.js` (every view of `scripts/screenshot.js` opens and
  quits by itself, ~1 min, ~25 windows) only runs with `CRAFTORIO_UI_TESTS=1`: CI's Windows and
  Ubuntu jobs have a step for it, with the E2E smoke (after `node node_modules/electron/install.js`;
  the matrix sets `ELECTRON_SKIP_BINARY_DOWNLOAD`; Ubuntu under `xvfb-run`, with unprivileged user
  namespaces allowed for Chromium's sandbox). Run it locally when you change the script or add a view.
- **The app's E2E suite (#222)**: Playwright + playwright-bdd, `npm run test:e2e` (`scripts/e2e.js`:
  `bddgen`, then `playwright test`; `-- --grep @smoke`: the 6 critical journeys, ~30 s; `-- --grep
  @issue-<n>`: one issue; `-w fronts/<id>`: one front's features, phase 3 of the reorganisation
  study). Feature files in their screen suite's folder (#217): a new scenario goes into its suite's
  `folder` of `e2e-suites.json` (`features/<suite>/` for the shell's, `fronts/<front>/features/<suite>/`
  for a front's), every scenario tagged `@screen-<suite>` (once, a Feature-level tag counts) and
  `@issue-<n>`; `npm run check`'s `e2e-suites` rule refuses a feature file outside a suite folder and a
  scenario without its one `@screen-` tag (suites and grep: [e2e-suites.md](e2e-suites.md)). Steps next to them
  (`<folder>/steps/`, every steps folder loaded whatever runs), the launch in
  `features/support/app.js` (`_electron` on a fresh demo workspace seeded with scripts/screenshot.js's
  data, simulation only, window off-screen; `CRAFTORIO_E2E_SHOW=1` shows it). Steps assert through
  `getByRole` / `getByTestId` (the renderer's `data-testid`s). Visual baselines:
  `features/__screenshots__/<name>-<platform>.png`, committed, `maxDiffPixelRatio` in
  `playwright.config.js`; rewrite one on purpose only (`npm run test:e2e:update -- --grep @visual`).
  A new `@visual` scenario's baseline comes with the change (#696): `baseline_check` sends develop
  back when one is missing; if one still reaches the E2E step, Playwright writes it (its default
  `updateSnapshots: 'missing'`, never `-u`, so an existing baseline is never rewritten), the step
  lists it in `new_baselines` and passes, and only a pixel difference fails and goes to the healer.
  Results: `.test-output/e2e/results.json`; a failed scenario keeps `trace.zip` (with the window's
  screencast: Playwright's recordVideo stalls Electron 44) and `failure.png` under
  `.test-output/e2e/artifacts/` (`npx playwright show-trace <zip>`). CI's Windows job runs `@smoke`.
  Two lanes (#365, Playwright projects in `playwright.config.js`): `behaviour` runs every scenario
  that is neither `@visual` nor `@serial` in `CRAFTORIO_E2E_WORKERS` workers, fully
  parallel, without the machine's screenshot slot; `visual` runs the `@visual` (and `@serial`)
  scenarios one at a time, each launch holding the screenshot slot (#199), so a run capturing
  screenshots elsewhere still makes it wait. A scenario that shares state with another one (a fixed
  file, port or the clipboard) gets `@serial` with the reason in a comment; `CRAFTORIO_E2E_WORKERS=1`
  is the old serial suite. One lane only: `npm run test:e2e -- --project behaviour`.
  What runs when (#218, table in [e2e-suites.md](e2e-suites.md)): a development run's E2E step runs
  the whole suite by default (#571, `e2e_selection: full`); with the saved setting `changed`
  (Craftorio's own) it runs the smoke set, the issue's `@issue-<n>` scenarios and the suite of each screen it changed
  (`npm run test:e2e -- --changed <base_branch> --grep "@issue-<n>(?![0-9])|@smoke"`; `--screens <a,b>`
  names suites directly; input `e2e_selection: smoke` for the smoke set only). `@slow` (scenarios over
  20 s) and `@webgl` (city and 3D) are out of both lanes by default:
  `CRAFTORIO_E2E_SLOW=1` / `CRAFTORIO_E2E_WEBGL=1` bring them back, `--all-lanes` sets both (the
  release's E2E step runs every lane; there is no nightly full E2E run yet). There is no quarantine
  (#223): a failing scenario is fixed in its journey, moved to `@slow`/`@webgl` or dropped with the
  reason in the PR, never set aside with a tag that hides it.
  Workers (#366): unset or `auto` sizes the behaviour lane from the machine,
  `clamp(1, 4, min(floor(threads / 4), floor((freeGB - 4) / 1.5)))` (16 threads and 13 GB free give 4,
  a 4-vCPU runner 1; constants and measurements in `scripts/e2e-workers.js`: the analyser front took
  249 s with 2 workers, 150 s with 4 and 128 s with 6 in WSL on 16 threads, 2026-11-25); a number forces it, an
  invalid value falls back to auto with a warning. The suite's first line says the choice
  ("E2E: 4 workers (auto: 16 threads, 13.2 GB free)"). On a slow machine, or when scenarios time out
  while other work runs, set `CRAFTORIO_E2E_WORKERS=1`; on a big idle one, a number above auto.
  The app is dark-only today: the light and dark baselines guard `prefers-color-scheme` both ways.
  E2E visual scenarios render at a fixed clock, never the real one (#362): `the app is open in the
  <theme> theme` seeds the workspace and starts the app's main process at `VISUAL_NOW`
  (`features/support/fixed-clock.js`, CRAFTORIO_E2E_NOW), so a baseline with days or hours (the
  hours heatmap) passes at any hour; never fix a clock-dependent diff by raising the limit. A step
  that searches or filters waits for the filtered list itself (no row left from before), never for a
  row that was already there or a fixed sleep (`I search the runs for`).
