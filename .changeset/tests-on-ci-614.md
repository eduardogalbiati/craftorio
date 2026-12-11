---
"@craftorio/contract": minor
"@craftorio/engine": minor
"@craftorio/shared": minor
"@craftorio/front-build": patch
---

Where the tests run is a choice (#614): a project in Remote or Fork + PR mode whose CI runs on pull requests can set "Where the tests run" to "Leave the tests to the pull request" (`tests_where: ci`). Its runs write the tests as always but run here only the rule checks, the guards and the test files they wrote or changed; the whole suite runs on the pull request's checks, a red one goes back to the developer, a runner lost is re-run once, and the run is reported tested only once the checks are green. Waiting for the CI takes no run slot of this computer, and the Runs list and the Roadmap say how many runs are on their pull request. Local mode and a CI without pull-request checks refuse the choice with the reason.
