---
order: 152
---

<!-- section:engine -->
### Refreshing an issue before a run

When the Product Owner drafts an issue, it reads the code and records the checked revision and the day, in the time zone of Settings › General (#891). A plan may mark a later issue with `refine-on-pull` when earlier work will create files it needs.

Before starting a real roadmap item, the engine rereads its issues. It checks the label, the recorded base, merged dependencies and the presence of expected files. Files marked `(new)` may be absent. Older issues without a revision keep their previous behaviour unless explicitly labelled. A fresh issue uses no model call.

During refinement the item waits while other projects can continue. The Product Owner reads the dependency evidence and proposes replacement technical instructions and tests. The product description, owner choices, assumptions and dependency links stay in the issue. The engine keeps the previous text under the workspace backlog in `issue-refresh/<project>`. A successful refresh replaces the technical section, updates the revision and removes the provisional label. A new dispatch rereads the result before building the task.

The Product Owner's answer follows one contract (#956), the same in its instructions, in the `issue-writing` skill and in the engine's check:

- It starts with the technical heading and has `- [ ]` tasks.
- Under `Expected files`, each line lists its paths first. Each path exists on the base or is marked `(new)`. A path named only in the line's description is context and is not checked, now or when the engine decides whether the issue is still fresh.
- Its assumptions go under `## Assumptions`, or `## Suposições` in Portuguese. The engine merges them into the issue's own section, after the tasks and before the dependency links. An item that repeats an existing one, or starts with its whole text and extends it, takes its place. Any other item is added after the existing ones, and none is lost.
- It has no `Depends on`, `Blocks` or owner decisions section, no `Related:` line and no refinement stamp: the issue keeps its own.

#### When the answer is rejected

An answer that breaks the contract is rejected with every problem at once: the rule, and the exact path or section. The issue on the platform does not change. The item keeps the rejected text, its problems and the base commit it was checked against, also after a restart or an edit of the roadmap, until the refinement succeeds or you start the item as it is.

The engine then asks for one correction by itself. That turn gets only the rejected text and its problems, not the issue, the dependencies or the skills of a full refinement. A second rejection stops and waits for you:

- **Retry refinement** asks for one more correction of the latest proposal. If the issue or the base changed, the proposal is not reused and a full refinement runs.
- **Start as is** starts the item with the current issue.

Each turn is recorded with its usage and respects the budget. If the issue or the base changes before the correction, or the budget is reached, the correction does not run and the item says why.

#### One text everywhere

After a refresh, a correction, a retry or Start as is, the issue on GitHub or GitLab, the synced backlog, the item's copy and the run's task hold the same text. The engine reads the issue again after writing it and updates the backlog and the copy from that read, so saving the roadmap before the next sync does not bring the old text back. Local issues follow the same rule. An item that already has a run keeps the text its run used.

The technical section starts at its heading. New issues use `Technical part`, or `Parte técnica` in Portuguese. The refresh also recognises `Technical details`, `Technical notes`, `Implementação técnica` and `Notas técnicas` in existing issues (#940), and starts at `Expected files` or `Arquivos esperados` when there is none of them. Text under any other heading above that point stays as product text.

When the Product Owner asks a question, read the recommendation and submit an answer on the item. If refinement fails for another reason, the item shows its message: retry it or explicitly allow the current issue to start as written. Changing the issue or base invalidates that permission. Running items keep their original text. Simulation does not contact a platform or a model for this check.

To compare outcomes, record each issue's base and dependencies, revision, number of review and CI returns, decisions during the run and missing complexity labels. Count both PO usage and execution usage. Compare like-sized runs and report the sample size. A simulated refresh alone cannot establish savings.
