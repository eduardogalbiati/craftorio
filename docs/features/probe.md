---
order: 173.05
---

<!-- section:workflows -->
## Probe (`workflows/probe.yaml`)

Code & Build (#598). Goes the whole way on a throwaway copy, merges nothing and reports what it learned.

- **copy** (`throwaway_copy`): a clone under the workspace's `probe-copies/`, its origin your remote's URL.
  Your folder, branches and remote stay as they were; the copy goes at the report, at the run's end or at the
  next cleanup. It says the last probe's time and cost before it starts.
- **guard**: asks you, only when the tests point to a database or service that does not look like a test one.
- **install** and **build**: the project's commands, 30 minutes each.
- **checks**: the project's own lint, types and formatting.
- **suite**: its tests as they are; what fails here is "broken before".
- **break** (`break_on_purpose`): one operator changed in a source with logic.
- **suite_after_break**: the tests again; a new failure means the break was noticed.
- **deliver**: a harmless change on a `probe/<run>` branch made from your remote's default branch.
- **pull_request**: only when `open_pr` is on: opened, its checks read, closed, its branch removed.
- **pr_cleanup**: closes the pull request and removes the branch when the step before did not.
- **retry_command**: a stuck command gets a short turn that proposes another one, at most three tries per step.
- **report** (`probe_report`): each step (worked, time, what to do), what was broken before, what nobody
  noticed, the commands that work, the comparison with the last probe. It is the run's `report` output, kept
  in `<workspace>/probe/<project>/`.

A mistake is a discovery: every step goes on. The three step types are ordinary machine steps any workflow may
use. A project trigger `{ on: config_changed, workflow: probe }` starts it again when its settings or CI files change.
