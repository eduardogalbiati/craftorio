---
"@craftorio/engine": minor
"@craftorio/shared": minor
---

A new bundled workflow, Probe (#598), goes the whole way on a throwaway copy of the project (install, build, checks, tests, one thing broken on purpose, a harmless change through a delivery, a pull request only when allowed), merges nothing and keeps a report per project: each step with its time and what to do, what was broken before, what nobody noticed, the commands that work and the comparison with the last probe.
