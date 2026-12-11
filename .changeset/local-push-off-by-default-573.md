---
"@craftorio/engine": minor
---

A Local run no longer pushes to the remote by default: it merges into your local base branch and stops there, and the end of the run and its notification say the change is on your computer, with the Push action to send it. To push automatically, turn it on in Project settings › Workflow parameters › Feature › Push after the merge ("Push the local base"): it is one choice for the whole project, read by every workflow that can push (Feature, Fix, Chore, Deps, Security, Style, Revert, Sync fork), and a value already saved for Feature is kept. When nothing was tested (no test files, or no known command to run them), the run now asks before merging (`no_tests` defaults to Ask).
