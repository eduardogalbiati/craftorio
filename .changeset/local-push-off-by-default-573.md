---
"@craftorio/engine": minor
---

A Local run no longer pushes to the remote by default: it merges into your local base branch and stops there. The end of the run and its notification say so, with the Push action.

To push automatically: Project settings › Workflow parameters › Feature › Push after the merge. It is one choice for the whole project; a value already saved for Feature is kept. A composed workflow copy already saved in a repository keeps pushing until it is composed again.

When nothing was tested (no test files, or no known command to run them), the run now asks before merging.
