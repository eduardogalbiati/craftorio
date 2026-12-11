---
"@craftorio/engine": patch
"@craftorio/shared": patch
---

The probe (#610) no longer blames a project whose tests could not run. It installs and builds with the commands the project's files say when none is given. A suite that ran no test (a missing module, a build error, no tests) is reported as "could not run", with the log line that says why. "Already broken" lists only tests that ran and failed. A break on purpose counts only after tests that really ran. A tool missing on this computer is named with where to get it. Time spent waiting for the machine's test slot is reported apart from the step's own time. The checks step suggests a linter, `.vue`, `.svelte` and other sources can be broken, and the report is in the person's language.
