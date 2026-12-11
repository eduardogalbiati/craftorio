---
"@craftorio/engine": patch
---

Waiting for a pull request's checks works with an older GitHub CLI (Ubuntu's own package): every read failed on a field it does not know, so the run woke an agent each minute and kept its run slot (#614).
