---
name: e2e-test-writer-php
description: Writes end-to-end BDD scenarios (Given/When/Then) for PHP projects with the framework the project already uses (Behat, Codeception, Laravel Dusk); a project with no E2E suite gets none (nothing installed). Development runs write them and check that they parse (pending, run at release); the E2E release workflow runs the whole suite and reports each result.
uses: [e2e-scenarios, long-commands]
summary: "E2E/BDD framework detection, feature folder, the parse check of a development run and the release run's commands"
used_by: "test writer, E2E runner"
---

# E2E scenarios: PHP (#577)

**Test workers (#367)**: a run gets `CRAFTORIO_E2E_WORKERS` in its environment. Read it from the
variables line of the command guide and pass it to the runner when it takes a worker count. Unset:
leave the runner's default.

## Framework and commands (never switch frameworks)

| Signal in the repository | Framework | Feature folder | Release run (by tag) |
|---|---|---|---|
| `behat/behat` in `composer.json`, `behat.yml` | Behat | `features/` | `php vendor/bin/behat --tags=@issue-<n>` |
| `codeception/codeception`, `codeception.yml` | Codeception (Gherkin) | `tests/Acceptance/` | `php vendor/bin/codecept run Acceptance --group issue-<n>` |
| `laravel/dusk` | Laravel Dusk | `tests/Browser/` | `php artisan dusk --group=issue-<n>` |

- **Development run**: write the scenarios and check that they parse, never run them (no app, no
  browser): Behat `php vendor/bin/behat --dry-run --tags=@issue-<n>` · Codeception `php vendor/bin/codecept dry-run Acceptance`.
  Each is reported `pending`; the E2E release workflow runs the suite.
- **No E2E suite in the project** (none of the frameworks above): add no package and
  write no scenarios. Say so in `e2e_note` ("no E2E suite: none written"); each criterion is `skipped` with
  that reason. Adding a framework is the owner's choice (an issue of its own), never a side effect
  of a test.
- `composer install` when `vendor/` is missing; always headless and non-interactive.

## Idioms

- Tag each scenario with its issue (`@issue-<n>`); extend the scenario that already walks the path
  before writing a new one, never a file per issue.
- Behat contexts: reuse the existing step definitions; new ones with readable patterns.
