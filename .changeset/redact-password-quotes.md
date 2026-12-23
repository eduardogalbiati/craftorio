---
"@craftorio/engine": patch
---

A password with an apostrophe, a quote or a backslash (`password: can't…`, `"password":"abc\\…"`) is now hidden whole in run recordings, findings, release notes, PR evidence, the project file view and the onboarding log; before, only its beginning was. The text around it stays readable, also in JSON inside JSON.
