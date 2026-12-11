---
"@craftorio/contract": minor
"@craftorio/engine": minor
"@craftorio/shared": minor
---

Runs summary (#596): a new `runs:overview` channel gives every project's runs at once (the ones waiting for you with their question, the live ones with their step and how long they have been going, the last ended ones) with one overall state (failed, waiting, normal) and each run's pull/merge request state, read from GitHub/GitLab in the background and pushed on `runs:changed` as it changes.
