---
"@craftorio/engine": patch
"@craftorio/shared": patch
---

A run treats the design its issue names as a precondition (#609): at its start it brings the clone of the project's documents repository up to date (fetch and fast-forward of its default branch, as for the project's own; a clone with local changes, on another branch or with no network is left as it is and the run says from when its files are), and a file or folder the issue names as its design or contract that is not there stops the run at a gate before any agent works, with "Try again", "Go on without it" (recorded in the run's summary and result.md) and "Stop the run". A resumed run keeps that choice instead of asking again.
