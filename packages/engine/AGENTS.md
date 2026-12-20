# packages/engine: agent notes

Read first: [engine.md](../../docs/agents/engine.md) (the topic index: read only the subtopic you
touch) and, for worktrees, merges or branches, [worktrees.md](../../docs/agents/worktrees.md).

- **Simulation only in checks and tests**: they run with `CRAFTORIO_SIMULATION_ONLY=1` (the engine
  refuses real runs, real providers and CLI terminals); never start a real run or a real CLI from a
  test. Use the mock provider (`--mock`, [testing.md](../../docs/agents/testing.md)).
- **Worktrees**: a mock run never creates a worktree; a worktree folder a process still holds
  (`EBUSY` on Windows) stays for the next cleanup pass. Compare paths with `canonicalPath` /
  `samePath` (`engine/worktree.js`), never `path.resolve` + lowercase.
- **Bundled defaults** (workflows, skills, fragments) come from the app root, never from this
  package's folder or `__dirname`.

## Before editing

- Measure the target files first. Most source files have a 1,000-line limit. Check
  `scripts/file-size-ratchet.js` for individual ceilings. Functions normally have a complexity
  limit of 25 (`scripts/code-health.js`). Existing exceptions must not grow.
- Check the space left in `packages/engine/engine/workflow.js`, `packages/engine/domains/roadmap/roadmap.js`, `packages/engine/service/areas/roadmap.js`,
  `packages/engine/service/areas/runs.js` and `fronts/build/views/run/run.js`. Extract a focused module when needed
  and leave a small call site. Keep the rendered Feature develop prompt below 36,000 characters
  (see `packages/engine/test/slow/run/develop-prompt-300.slow.test.js`).
- Preserve current routes when extending step outputs. Unless a sequence overrides it, the mock
  selects the first enum value and returns `true` for booleans. Put a neutral value such as
  `none` or `not_checked` first for evidence enums. Do not treat a boolean alone as evidence.
  Check missing values, explicit true and false, and stale evidence. Verify the final route before
  and after the change, including CI checks that never start on GitHub and GitLab when relevant.
- Read `docs/agents/decisions.md` before changing a standing rule. Only an owner-authorized product
  decision (for example Decision (owner) in the issue) changes it. Update the entry once in its
  latest form, naming what it replaces, the owner or issue date, issue number and explicit Why or
  because. Keep newest first and 3–16 entries. Preserve history and unrelated decisions. Check
  `scripts/doc-rules.js`. No new approval for an already authorized change. If authorization or
  a safe consolidation is missing, report the conflict in the handoff. Never invent consent.
  Technical choices belong in the handoff only. Record the reason for any reversal there too.

## Before the first commit

- For a new engine module, add `// @ts-check`, register the file in the sorted `CHECKED` list
  in `scripts/typecheck.js` and check ownership in `packages/engine/modules.json` and
  `scripts/layers.js`. For run mixins, install each method on `WorkflowRun` exactly once.
  Keep exports sorted and run `npm run lint:lists`.
- For a new channel with a schema, add a fixture in `packages/engine/test/service/contract/fixtures.js`.
  Run `npm run contract` and inspect the generated contract and the #590 pin in
  `packages/engine/test/service/one-front-composition-590.test.js`. Include a changeset for
  `@craftorio/contract` when its public contract changes.
- Run the workflow's focused `--check` command when provided, otherwise `npm run check`.
  Verify the final clean commit using the focused test policy. Distinguish existing base findings
  from new ones. Report missing evidence or timeouts.

## Focused regression checks

- When splitting run screen helpers, inspect the #30 and #183 gate tests in
  `packages/ui-kit/test/run-kit/`. They extract named functions for a VM sandbox.
  Make sure each extracted function can reach its helpers in that sandbox.
- To simulate a busy agent use `mockSequences.slow_tools`. A human gate simulates a wait.
- If derived documentation is missing, run `node scripts/docs.js --derived` from the repository
  root and rerun the affected tests. Keep generated, ignored files out of commits.
