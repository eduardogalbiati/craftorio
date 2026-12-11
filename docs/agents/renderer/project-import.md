# The full-screen project import

The one way a project enters Craftorio (#606, #607): choosing it, the reading, what was understood, the four questions,
"All right?" and Activate. It took the place of the old New project dialog (`project-wizard*.js`, #629) for everybody,
from every door; there is no switch any more.

## Where it lives

- **Files** (`fronts/build/views/projects/`): `project-import.js` (`window.ProjectImport = { open({ projectId?,
  questions? }), close, isOpen, projectId }`, the `openProjectWizard` action), its markup in `project-import-screens.js`,
  the questions in `project-import-questions.js` (the kit's `Question` component, `packages/ui-kit/question.js`, #591),
  the answers and what they recommend in `project-import-answers.js` (`packages/shared/import-rules.js`, #595), "All
  right?" in `project-import-summary.js`, with `project-import-docs.js`, `-workflows.js`, `-costs.js` and the drawings of
  "How it works" in `project-import-diagrams.js`; the parts kept from the old dialog: `-repos.js`, `-folder.js`,
  `-new-folder.js`, `-terminal.js` and the progress tray `-tray.js`. Layout: `project-import.css` (measures from
  craftorio-docs `assets/issues/project-import/layout.md`). Shared rules (steps, jobs, fork, job failure) live in
  `packages/shared/onboarding-model.js`.
- **Doors**: Home, Projects (New project, a card's Continue, a project of today's `project-questions`), the Start
  drawer's +, the header's project menu and the Setup's last step all open it. An import left half done in the old
  dialog (its saved step `repository`, `analysis` or `review`) goes on here, its project kept.

## The screens

- The root `#project-import` (`data-testid="project-import"`) takes the whole window: not a dialog, `data-screen` =
  `choose | folder | reading | understood | <question> | summary`, one `h1` that takes the focus, Escape does not close
  it; `import-back` goes one screen back (from a question reached by Change, back to "All right?"), `import-later`
  (from the reading on) closes it while the import goes on in the progress tray.
- choose: provider pills (`import-provider-github` first), `#import-repo-filter` (a pasted address keeps that repository),
  `import-repo` (`data-taken="true"` when already in Craftorio), `#import-url` + `import-url-continue`, `import-use-folder`,
  `import-new-empty` (`#import-name`, `import-continue`); refusals in `import-error`, `import-name-taken`.
- folder: `#import-folder-path`, `import-folder-state` `data-state` git | no-git | missing (missing cannot continue).
- reading: `import-oracle`, one `import-fact` per fact of a #599 reading `done`, `import-reading-progress`,
  `import-clone-progress` with `import-terminal`, `import-fork`, `import-push-warning` + `import-switch-ssh`, `import-no-ai`.
- understood: `import-understood-line` with `import-correct` → `import-correct-input`; corrections saved as
  `saveOnboardingWizard({ step, picks: { corrections } })`; `import-confirm` opens the first question.
- the questions (`changes`, `test_environment` or, for a project that is not online, `delivery`, `when_release`,
  `ai_merge`, as `ImportRules.recommend` asks them): the recommended option marked with its reason, the Oracle's ready
  answers and the typed question (`askOracleQuestion`, #602); one click goes on when the person agrees. The test branch
  is picked in its card from the project's `branchList` (engine `projectInputHints`), an idle branch or production's
  warned about and allowed. Only what differs from the recommendation is kept (`picks.answers`).
- summary ("All right?"): `import-summary-line[data-key]` for every other choice, each with `import-summary-value`,
  `-reason` and `-change` (the same cards; `data-changed` and its note when an answer changed it), the line
  `tests_where` (this computer, or the pull request when the project works with pull requests and its CI runs on
  them, #614), the kind, the language, the commands, the documents, the workflow of each kind of issue
  (`import-workflow[data-type]`), what the paid analyses may cost (`import-summary-cost`), then `import-activate`.
- Activate saves the settings (`updateProject`), then `finishOnboarding` makes the project active (#599) and its page
  opens with the Next steps card (#629). A failure stays on "All right?" with its reason and Activate again.
- A manifest (`.craftorio/project.yaml`) that declares the way of working wins over what the history says.

## What left with the old dialog (#607)

The old dialog's unit tests (`fronts/build/test/project-wizard/project-wizard-*.test.js`) and its E2E scenarios
(`fronts/build/features/project-wizard/{analysis,new-project,review,sources,workflows}`) drove `#project-wizard`, which
no longer exists. What they guarded and stays is covered by the import's own tests (`project-import-606`,
`-resume-606`, `-questions-607`, `-doors-607`) and the `@issue-606` / `@issue-607` scenarios. The scenarios that never
opened the dialog (#22, #30, #50, #75, #79, #197) moved to `project-wizard/next-steps`. Left on purpose:

- the "Analyze with AI / Define manually / later" choice, its step 3, back arrow and "skipped" review cards (#20, #21,
  #100, #101, #102, #127, #725): the import always reads the project; the deep analysis starts after Activate (#600);
- the review step (#122, #642, #781, #845, #846, #850, #851, #852) and its city, findings and Create issue (#105, #730,
  #731): replaced by "All right?"; the city and the findings stay on the project's page;
- the start step's cards and creating a new remote repository with questions (#632, #644, #669): the choose screen
  and `import-new-empty` take their place;
- the import steps whose behaviour moved to the reading and the choose screens (#25, #57, #74, #75, #76, #84, #98, #99,
  #103, #107, #108, #126, #140, #142, #198, #291, #304, #315, #316, #475, #630, #633, #641, #643, #724, #726, #738, #739,
  #743, #744, #848): covered by the `@issue-606` / `@issue-607` scenarios and page tests under their new test ids.

Scenarios of other screens that went through the old dialog to get a project, removed with their now unused step
definitions (they drove `wizard-*` ids, which `apps/desktop/test/testid-check-588.test.js` requires to exist). The
behaviour under test after the import stays covered by unit tests; bring a scenario back on the import's own steps
(`all-right.feature` is the model) when its screen changes:

- `features/exploratory/paths.feature` (P1-P8): whole tour of the old dialog's paths; the import's paths are
  `fronts/build/features/project-wizard/import/*.feature`.
- `features/exploratory/after-onboarding.feature` F1 and F13: a run on a project the old dialog created.
- `features/settings/agents/740-settings-clis.feature`, "The wizard's CLI warning opens Agents & CLIs": the import
  has no CLI warning; the reading screen says when no AI is ready (`import-no-ai`).
- `fronts/analyser/.../city/city.feature`, "A project the wizard just imported is analysed from its City" (#732).
- `fronts/analyser/.../ways-of-working/ways-of-working.feature`, four scenarios (#733, #844): the interview's reading
  stays covered by `packages/engine/test/service-projects/workflow-interview-*.test.js`.
- `fronts/build/features/backlog/board/37-review-backlog-open-issues.feature`: the review's Backlog card left with it.
- `fronts/build/features/backlog/board/784-backlog-refresh-baseline.feature`, "Right after the onboarding".
- `fronts/build/features/backlog/local/35-local-backlog.feature` and `38-local-backlog-simulation.feature` (new
  project with no repository): the import creates it through `import-new-empty`.
- `fronts/build/features/projects/projects.feature`, the two "resumes on its third step" scenarios: resuming is
  `project-import-doors-607` and the `@issue-607` scenario of `all-right.feature`.
- `fronts/build/features/workflows/project/27-project-start-default-workflow.feature`,
  `790-791-project-workflow-kinds.feature` (imported with a default) and
  `fronts/build/features/workflows/repository/40-repository-default-awaiting-acceptance.feature` (the wizard's
  notice): the default and its acceptance stay covered by `project-default-workflow-790` and
  `project-wizard-default-kinds-790-791`.

The Setup's "First project" step (`features/setup-and-clis/setup.feature`, `features/exploratory/setup.feature`) now
waits for the import and leaves it with "Continue later".

## Checking it

`fronts/build/test/project-wizard/project-import-*.test.js` (page tests), the engine's
`packages/engine/test/service-projects/project-onboarding-questions-607.test.js` and
`packages/engine/test/project/import-branches-online-607.test.js`, and the scenarios in
`fronts/build/features/project-wizard/import/`.
