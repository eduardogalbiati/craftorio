# Nothing long on the engine's thread (#657)

The engine serves every screen and every run from one thread: what may run on it, what goes to a worker thread, and how a program is called.

- **The rule**: while a synchronous call runs, no channel answers, so the app draws no menu and no
  list. Work that grows with the project (reading or parsing its files) never runs on that thread.
- **The import graph** (affected-tests.js) goes through `packages/engine/engine/import-graph.js`:
  `testMap`, `affectedTests`, `relatedTests` and `classifyFailures` with the same arguments and result
  as a Promise, run in one worker thread (`import-graph-worker.js`). Engine code never calls those
  four in affected-tests.js directly; scripts do, since nobody waits for them. Measured on this
  repository: the map held the engine for 10 s and the affected tests for 6 s. `changedFiles` (several
  git calls) goes through the same file and worker.
- **Another long computation**: a worker file of its own started with `workerClient`
  (`packages/engine/domains/machine/worker-client.js`), which keeps one worker for the next calls.
  Only plain data crosses (no functions, no class instances).
- **After the `await`**: Stop may have been pressed, or another agent of the step may have run, while the
  work was awaited. Check `this.abort.signal.aborted` before starting anything, and take a counter's
  value before the `await`, never after it.
- **A program** (git, a CLI, a build): an asynchronous call (`git` of worktree.js, `runCommand`). A
  synchronous one stays only where it was measured short, or where nothing may run in between (the
  roadmap's dispatch, `roadmap-files.js`), and then never bare (`execFileSync`, `spawnSync`): git goes
  through `gitSync` (`engine-git.js`) and anything else through `timed(what, fn)` (`blocking.js`), so the
  measurement below names it.
- **The commit or the branch of a folder**: `headOf(dir)` (`git-head.js`), which reads git's files and
  starts no program. What git says of a full commit id never changes: keep it (`gitAtCommit` of
  `repository-workflows.js`).
- **What rarely changes is not worked out again on every list**: a workflow file is parsed and checked
  once per text (`run/load.js`, `workflowVersion(file)`); each caller of `loadWorkflow` gets its own copy.
- **What changes often is pushed, not asked for**: the engine sends `runs:queue-changed` when the run
  queue changed (`service/run-queue-push.js`); a window asks for `runs:queue` only as it opens, when its
  connection comes back and once a minute.
- **Still synchronous, on purpose**: the roadmap's dispatch, the template filters that read git
  (`run/templates.js`: a template is drawn in one go), the ship guard and the local docs' commits. All
  are short git calls, counted by the measurement.

## Measuring it

- **While the app runs** (`service/areas/engine-load.js`): every channel is timed and a beat every 100 ms
  tells how late the event loop runs. The engine's log has an `engine load: …` line for an answer that
  took 500 ms or more and for a hold of 250 ms or more, with what held it and the channels that waited.
  The channel `engine:load` gives the whole report (times and names, never an argument).
- **On demand**: `npm run engine:load` starts seven simulated runs on a clone of this repository, asks the
  menu's and the lists' channels and prints each one's p50, p95 and longest answer. `-- --busy N` adds N
  processes that only use CPU. It exits 1 when a channel is over **the target: 95 answers in 100 in
  under 500 ms** (`engine-load-657.slow.test.js` checks the same).
- **The numbers of #657** (seven runs, 80 questions per channel, the same computer): the slowest p95 went
  from 128 ms to 26 ms, and with `--busy 40` from 9.9 s to 153 ms. The longest hold with `--busy 40` went
  from 905 ms, 41 holds, to 505 ms, one hold: the first `workflows:list`, which reads every workflow.
- **Looking for what holds it**: read `synchronous work` in that report first. Many short calls add up:
  `workflows:list` parsed every workflow and started git twice per question.
- **A test** proves it by order, never by a clock: ask a channel again and again while the work runs
  and count the answers given before it ends
  (`packages/engine/test/service/engine-answers-during-test-graph-657.test.js`).
