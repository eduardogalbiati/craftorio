---
name: change-impact
description: "Trace a changed contract to its callers and affected layers."
---

# change-impact

Follow the user action or event to its observable outcome. For a changed contract, inspect a real producer and its consumers, including background work and persisted values where relevant. Check whether existing helpers already implement the rule. Use a current map if available. If it is missing, follow targeted searches and imports.

Look for a boundary where the old behavior could survive despite passing unit tests. For example, a setting saved by the screen may be dropped by the API or ignored by a worker. Surface a deployment dependency if old and new versions must coexist. No separate map or inventory is required.

Use the house map as leads, then confirm the real call sites. For a shared step check fragment users and the final transition under absent input, mock defaults, explicit evidence and stale prior output. Exercise both providers when a CI wait changes. Verify the route before and after, including the no-start path. Keep the regression even if the direct unit tests pass.

For product decisions follow the Before editing checklist. Read the standing rule before changing it. Keep technical choices in the handoff.
