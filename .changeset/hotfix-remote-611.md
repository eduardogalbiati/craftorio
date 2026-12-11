---
"@craftorio/engine": patch
"@craftorio/shared": patch
"@craftorio/ui-kit": patch
---

An urgent fix of a two-branch project starts from production in Remote and Fork modes too (#611): its pull request goes to production and, once merged, a second pull request brings it to the work branch in the same run; a conflict is said, never forced, and the run ends well only when both are merged. The Start panel and the run log say it before the first pull request opens.
