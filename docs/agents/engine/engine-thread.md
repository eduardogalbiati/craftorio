# Nothing long on the engine's thread (#657)

The engine serves every screen and every run from one thread: what may run on it, what goes to a worker thread, and how a program is called.

- **The rule**: while a synchronous call runs, no channel answers, so the app draws no menu and no
  list. Work that grows with the project (reading or parsing its files) never runs on that thread.
- **The import graph** (affected-tests.js) goes through `packages/engine/engine/import-graph.js`:
  `testMap`, `affectedTests`, `relatedTests` and `classifyFailures` with the same arguments and result
  as a Promise, run in one worker thread (`import-graph-worker.js`). Engine code never calls those
  four in affected-tests.js directly; scripts do, since nobody waits for them. Measured on this
  repository: the map held the engine for 10 s and the affected tests for 6 s.
- **Another long computation**: a worker file of its own started with `workerClient`
  (`packages/engine/domains/machine/worker-client.js`), which keeps one worker for the next calls.
  Only plain data crosses (no functions, no class instances).
- **After the `await`**: Stop may have been pressed, or another agent of the step may have run, while the
  work was awaited. Check `this.abort.signal.aborted` before starting anything, and take a counter's
  value before the `await`, never after it.
- **A program** (git, a CLI, a build): an asynchronous call (`git` of worktree.js, `runCommand`). A
  synchronous one (`gitSync`, `execFileSync`, `spawnSync`) stays only where it was measured short, or
  where nothing may run in between (the roadmap's dispatch, `roadmap-files.js`).
- **A test** proves it by order, never by a clock: ask a channel again and again while the work runs
  and count the answers given before it ends
  (`packages/engine/test/service/engine-answers-during-test-graph-657.test.js`).
