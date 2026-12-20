# Super Agent pilot

These files are an opt-in adapter for a separate Super Agent pilot export. They do not install a workflow, register skills globally or start a run. The bundled Feature workflow and its gates are unchanged.

## Prepare a local pilot copy

Use a disposable copy of the pilot, with a trusted, clean Craftorio checkout for measurements. The engine must include the two template filters from this PR. Keep the pilot's own runner, providers, policy gates and publication settings.

1. In the pilot's package, replace the two corresponding skill files with the files under `skills/`. Keep the manifest entries and verify that the rendered guide points to those files. Use `PROMPT.md` as the agent system prompt.
2. Generate the host workflow as usual. Run `node poc/super-agent/upgrade.cjs original.yaml > review.yaml` from this checkout, using distinct paths. Review the generated copy. The adapter expects the ephemeral developer plus three retrospective paths. It refuses an unrecognized handoff template.
3. During task preparation replace the old handoff policy and checklist block with the output of `context` below. Retain the existing map measurements, runner location, issue and project rules. Use the matching engine checklist from this branch. The map reads tracked files at the selected revision, never executes issue text and lists possible matches only.
4. Run `verifyPaths` on the finished prompt. Newly introduced missing contract references stop preparation. Unresolved issue references remain for the normal contract gate. This check does not approve a gate.

```js
const { context, verifyPaths } = require('./poc/super-agent/prepare.cjs');
const policy = context({ repo, files, base, checklist });
const prompt = renderTask({ body, policy });
const pending = verifyPaths(repo, body, prompt);
```

Here `repo` is the measured checkout, `base` its full origin/main SHA, `files` the expected repository-relative paths, and `checklist` the text of packages/engine/AGENTS.md. The host supplies the issue body and renderer. Import aliases and dynamically assembled paths can escape static analysis.

## What reaches the next session

The developer receives the previous output through `last_delivery`. The retrospective uses `{{ steps.develop | delivery_history(trail) }}` on success and both stop paths. It sees up to eight visits in order. Each visit includes a bounded handoff or a labeled summary, reported checks and up to ten observed tool markers. The theme counter remains independent. The engine includes up to sixteen recent check statuses. Text is redacted and wrapped as untrusted data.

Tool markers cover recognized Read and Bash results within this process. They provide clues and never grant approval. A restart can leave only the last completed output. The prompt reports unavailable visits and does not reconstruct absent proof from guesses.

## Verify offline

Run `node --test test/super-agent-pilot.test.js packages/engine/test/run/delivery-history.test.js` with `CRAFTORIO_SIMULATION_ONLY=1`. The tests build a minimal temporary workflow and a test repository. No external pilot, real credentials or provider calls are required.
