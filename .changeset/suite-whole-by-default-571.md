---
"@craftorio/engine": minor
"@craftorio/shared": minor
---

New and imported projects run their whole test suite by default, unit and E2E: `suite_scope` defaults to `full` (Feature, Fix, Chore, Refactor) and `e2e_selection` gains `full` (the project's E2E command with no `--changed` and no `--grep`) as its default. Selecting tests (`module`, `affected`, `changed`, `smoke`) is a project setting: a map found in the repository no longer turns it on, and a saved choice is kept. A selected unit round says how many of the suite's test files it ran ("1 of the 10 test files") (#571).
