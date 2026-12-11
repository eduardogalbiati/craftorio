# The secret scan step (#49)

How a run looks for secrets in its own commits, and why a scan that did not happen is never taken for one that passed.

- A **secret scan step** (`type: secret_scan`, no agent, no model call, #49; `runSecretScanStep` in `run/secret-scan-step.js` →
  `packages/engine/engine/secret-scan.js`): gitleaks on the run's own commits, real in a mock run too. The
  range: from the run's base (`baseRefs`, every ref that exists; Remote: not the local one, and a stacked
  run's parent with them) to HEAD; `since` (a template, release) scans from
  that tag instead, the whole history when it is empty. `enabled` (a template): `off` skips it. Output
  `{ kind: 'secret_scan', status: pass | fail | skipped | error, findings: [{ rule, file, line, commit }],
  ignored, config, message, round }`: `ignored` are the `.gitleaksignore` entries the run adds (with their
  reason), `config` says it changed `.gitleaks.toml`, both for the review's prompt. `fail` also when one
  of those files is changed and not committed. `skipped` (off, not installed, no checkout, a simulation
  without the base, a range with no commit of the run's own: never a pass, #116) and `error` (gitleaks failed, the range cannot be read) say "Secrets not scanned";
  only a whole scan with an empty report passes. feature, fix and the AI Development heroes run it as
  the last agent-less step before the owner's gate or the review, release before the review of the Ship
  gate (`fragments/secret-scan-pipeline.yaml`): a finding goes back to the developer at most twice
  (`vars.secret_returns`), then to `secret_found`; an error goes to `secret_scan_error`. What is
  committed after it (the test step, the healer, a conflict resolution) is not scanned again.
  - **Which of the three** (`result`): `clean` (a whole scan with an empty report), `found` (something to fix), or
    `not_checked` with why (`not_checked`: `off`, `not_installed`, `no_checkout`, `no_commits`, `unreadable`, `failed`,
    `timed_out`; `secretScan.resultOf`). The `status` field is as before, so the workflows' routes do not change.
  - **`sends`** (a template, `fragments/secret-scan-pipeline.yaml`): whether the run sends the change outside the
    computer. `no` for a Local run with `push_after_merge` off (#573, the default), `yes` otherwise (Remote, Fork + PR,
    Local with the push on, ci, release); a step without it sends.
  - **Not installed, and the run sends**: before anything leaves, the step asks at an engine gate
    (`<step>:not_checked`, `askUncheckedSecrets`): what was not checked, how to install gitleaks, and three answers.
    *Check again* looks for gitleaks and scans (asked again while it is still missing); *Send anyway* goes on
    (`decision: send`, a warn line); *Keep it on my computer* (`decision: keep_local`, also any answer that is not a
    choice: a timeout, an auto-approve): a Local run merges and push_main does not push (`secretScanKeepsLocal`, the
    output's `secrets_not_checked`), any other run ends there as cancelled (`ends_run`, `WorkflowRun.endFromStep`),
    its branch keeping the work. The answer stands for the scan's later rounds in the same run. A question, not a
    lock: the supervisor never answers it, and a simulated run never asks.
  - **Not installed, and the change stays local**: no question; the end of the run says that secrets were not
    checked (a warn line with `message_key` `engine.secret_scan_unchecked_end`, `sayUncheckedSecrets`) and so does
    its notification (`notify.secrets_not_checked`). Nothing is said again for a scan turned off or with nothing to scan.
  - **gitleaks failed or timed out**: `status: error`, `secret_scan_error` asks as before, whatever `sends` says.
