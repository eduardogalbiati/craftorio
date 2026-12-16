---
order: 152
---

<!-- section:engine -->
### Refreshing an issue before a run

When the Product Owner drafts an issue, it reads the code and records the checked revision and the day, in the time zone of Settings › General (#891). A plan may mark a later issue with `refine-on-pull` when earlier work will create files it needs.

Before starting a real roadmap item, the engine rereads its issues. It checks the label, the recorded base, merged dependencies and the presence of expected files. Files marked `(new)` may be absent. Older issues without a revision keep their previous behaviour unless explicitly labelled. A fresh issue uses no model call.

During refinement the item waits while other projects can continue. The Product Owner reads the dependency evidence and proposes replacement technical instructions and tests. The product description, owner choices, assumptions and dependency links stay in the issue. The engine keeps the previous text under the workspace backlog in `issue-refresh/<project>`. A successful refresh replaces the technical section, updates the revision and removes the provisional label. A new dispatch rereads the result before building the task.

The technical section starts at its heading. New issues use `Technical part`, or `Parte técnica` in Portuguese. The refresh also recognises `Technical details`, `Technical notes`, `Implementação técnica` and `Notas técnicas` in existing issues (#940), and starts at `Expected files` or `Arquivos esperados` when there is none of them. Text under any other heading above that point stays as product text.

When the Product Owner asks a question, read the recommendation and submit an answer on the item. If refinement fails, retry it or explicitly allow the current issue to start as written. Changing the issue or base invalidates that permission. Running items keep their original text. Simulation does not contact a platform or a model for this check.

To compare outcomes, record each issue's base and dependencies, revision, number of review and CI returns, decisions during the run and missing complexity labels. Count both PO usage and execution usage. Compare like-sized runs and report the sample size. A simulated refresh alone cannot establish savings.
