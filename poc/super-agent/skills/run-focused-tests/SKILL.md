---
name: run-focused-tests
description: "Run only affected tests and read the compact result."
---

# run-focused-tests

Use the supplied runner with at most two unit workers. Keep E2E in CI for this pilot.
1. Before the first local commit, run --unit with explicit affected test files, including consumers at risk, and --check. Repeat affected checks after relevant edits. Do not substitute an unfiltered suite.
2. Investigate failures before committing. If a test compares the working tree with HEAD, inspect the base and actual diff. A provisional local commit is allowed to isolate that dependency. Record the failure as unresolved until you rerun that same test on the clean commit. Do not weaken assertions, discard changes or assume the failure is pre-existing.
3. After each local commit read the hook summary. Verify clean status and record git rev-parse HEAD. Before final handoff run --unit --gate without filenames (changed tests and guards). This does not replace explicit tests of risky consumers. Require --check on that same clean SHA. Reuse a confirmed successful check on that exact clean revision with identical configuration. A hook cannot prove unit results. If skipped, inconclusive or timed out, run the missing check explicitly. After a new commit revalidate.
4. Read totals and relevant failing lines. Preserve exit codes. Empty selection, stale, interrupted, unverified or failed results do not prove a pass. Report missing proof and blockers. Never push or merge. The engine still validates the final tree.
