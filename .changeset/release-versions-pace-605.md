---
"@craftorio/engine": patch
---

The release analysis tells a deploy of the main branch apart from how versions are cut (#605): a project that deploys `main` and tags versions at a milestone, on a schedule or by hand keeps that release flow instead of "one version per change", a `develop` that goes up to `main` is no longer read as per-merge, and the new `pieces.versions` says how versions are cut.
