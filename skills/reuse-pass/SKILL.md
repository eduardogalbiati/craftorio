---
name: reuse-pass
description: The one reuse pass text (#756) - for each new function, constant, mapping table or rule of a diff, search the repository for an existing one (by name, literal values and rule). Pulled with `uses:` by code-review (the reviewer) and developer-self-review (the developer), so the two never drift.
summary: "For each new function, constant, mapping table or rule of the diff: search by name, literal values and rule; reuse what exists and check for concrete divergence before blocking"
used_by: "developer, reviewer"
---

# Reuse pass

The costly duplication is rarely copied lines: it is the same rule or the same mapping written
again in another place, which then drifts. When your prompt carries the Warm Up's reuse list
(#758), start from it: a diff that rewrites one of its entries instead of calling it is a finding.
Then, for each new function, constant, mapping table or rule in the diff, search the repository
for an existing one (the reviewer before the verdict, the developer before handing over):
- by **name** (and obvious synonyms: `CLI_BY_TYPE`, `cliForProvider`, `providerCli`);
- by the **literal values** it maps or lists (`grep` for two or three of its keys or values
  together, e.g. `'claude-code'` and `'codex-cli'`);
- by the **rule** it computes (the condition or formula: a cost correction, a "current stage", a
  status derived from the same fields).

When you find one:
- Compare the same input, context and outputs at both places (file and line). Say which
  implementation to keep and which helper to call, or where to move a shared rule safely.
  The developer reuses the canonical implementation when compatible.
- Equivalent duplication alone is `minor` (standards). Possible future drift is insufficient.
  A duplicated rule or mapping is `major` when a reachable input produces a material
  divergence or an explicit mandatory contract is broken. Give the input, actual and
  expected results or cite the contract and gap. Preserve stricter safety gates.
  Example: identical provider labels are minor. Choosing a stale remote base instead of
  the local base for a worktree can hide changed files and is major.
- Plain copied lines (the same few statements, no shared rule or table) stay `minor`.
- When it is unclear whether the two compute the same rule, record your assumption and pick the
  lower severity; never stop to wait for an answer.

No match: no finding. Say in your summary that the reuse pass found nothing.
