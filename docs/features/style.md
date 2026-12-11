---
order: 170.2
---

<!-- section:workflows -->
## Style (`workflows/style.yaml`)

Code & Build (#282). Formatting only, with no agent: the project's formatter (`format_command`, e.g.
`npx prettier --write .`) → `format_check` (no agent: the diff against the base is formatting only;
JavaScript and TypeScript compare their parsed code before and after, other files their text without
whitespace and line endings) → the affected tests → merged into the local base and pushed. A proof
that passes commits the formatter's change (`style: …`); one that fails stops the run as failed and
names the files: a change of logic is a refactor (the refactor or chore workflow).
