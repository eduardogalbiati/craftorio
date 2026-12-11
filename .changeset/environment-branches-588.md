---
"@craftorio/engine": minor
"@craftorio/shared": minor
"@craftorio/ui-kit": minor
"@craftorio/contract": patch
---

A project can keep two fixed branches: the one where the work lands (`develop`, `staging`, `hml`…) and the production one (`main`, `prod`…), set in Project settings with their real names. Runs, the roadmap and pull requests start from and go to the work branch; with only one branch everything works as before.

A release tests the work branch as it is, writes the version and the notes there, and on Ship takes exactly that commit up to the production branch, by a merge or by a pull request (when the team works by pull request or production refuses the push), then tags it there (a pull request merged with a squash counts as landed). The Ship gate lists what goes up and to which branch. When production was changed by hand, the release says so before the suites, lists those commits and offers to bring them; nothing is ever forced.

A hotfix starts from the production branch, lands on it and is brought back to the work branch.
