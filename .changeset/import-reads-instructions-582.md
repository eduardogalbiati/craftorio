---
"@craftorio/engine": minor
"@craftorio/front-build": minor
"@craftorio/shared": patch
---

The import reads the README, CONTRIBUTING, the AI instructions and the useful Markdown files (read only, within a size limit), checks what they say against the files (confirmed, a suggestion, or a contradiction where the files win), feeds the test command and what not to touch to its questions, shows a rule against the person's choice, and points at text that tries to give orders without ever obeying it (#582). With an AI connected and once the analysis is asked for (nothing is paid before, #74), one short read-only turn says what the project is for, with its README line, and its cost is shown on the reading.
