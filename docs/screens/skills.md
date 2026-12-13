---
menu: Skills
order: 80
---

One folder per skill in `<workspace>/skills/<id>/SKILL.md` (Claude Code format).

**Learnings inbox**

The count shows how many retrospective proposals are waiting for review. Each card shows
the target file, the trigger, the source run and log evidence, and the proposed diff.

**Apply** writes the proposal to the workspace and records the owner and the time.
If the file no longer matches the diff, the card shows that the proposal is stale and
the file stays intact. **Dismiss** closes the card without editing the file. Proposals
that affect mandatory checks remain visible for review and require a regular workflow change.
