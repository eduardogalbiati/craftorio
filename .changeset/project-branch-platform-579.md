---
"@craftorio/engine": patch
---

A project's runs, Start Test, releases, resumes and CI reading use the branch it works on (its Base branch, else the repository's default branch, `master`, `develop` or `trunk` alike) instead of `main`, and say so when neither is known; a project with no linked repository takes its platform from its `origin` (a GitLab `origin` is no longer GitHub) (#579).
