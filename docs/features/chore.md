---
order: 170.1
---

<!-- section:workflows -->
## Chore (`workflows/chore.yaml`)

Code & Build (#282). Small maintenance with few steps and a cheap model (every agent runs Sonnet, no
verifier): develop → rule checks → secret scan and dependency check → suite → merge. No acceptance
tests, no screenshots, no visual baselines. The code review runs only when the developer says the
change touches production code (`touches_production` in its output); a change to config, tooling or
docs goes straight to the suite. `mode` works as in Fix: `local` merges into the local base and pushes
it, `remote` and `fork` open a PR/MR and wait for its CI.
