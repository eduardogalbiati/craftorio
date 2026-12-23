---
"@craftorio/engine": patch
---

A password in quotes, or with an apostrophe, a quote or a backslash, is now hidden whole in run recordings, findings, release notes, PR evidence, the project file view and the onboarding log: after `password:`, in a variable (`DB_PASSWORD="two words"`), in a `Bearer` token and in a link (`https://user:ab\c@host`). Before, part or all of it stayed readable. When a text can be read two ways, the longer value is hidden.
