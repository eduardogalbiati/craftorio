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
  The language is read from the files. Sensitive paths appear in `ask_first` and in the summary (#723).
  The project record keeps the marked paths in `sensitivePaths`. A run asks the owner before starting
  any work when this list is set. Leaving the paths unmarked clears the list.
- Activate saves the settings (`updateProject`), then `finishOnboarding` makes the project active (#599) and its page
  opens with the Next steps card (#629). A failure stays on "All right?" with its reason and Activate again. Once active,
  `analyzeOnboarding` starts what `import-summary-cost` priced (the project map, the Oracle's turn on the ways of working)
  in the background, the progress tray following it; a refusal there is a toast, the project stays active. #600 adds the
  rest of the deep analysis (security, quality) and its notice. A new project has nothing to read: no analysis, no cost.
- The import marks valid manifest declarations for `auto_merge.enabled` and the `kinds.feature` or `kinds.fix`
  inputs `mode` and `test_order` with the manifest as the reason. Errors in other fields leave these answers usable.
  An `upstream` remote or the hosting platform's repository metadata identifies an existing fork and its original.
  Fork + PR targets the original and leaves the merge to its maintainers. To use a hosted fork as the push origin,
  the account must have push permission on it. The import can offer to create or reuse the account's own fork of the
  original. Otherwise, a human merge rule in `AGENTS.md`, `CLAUDE.md` or `CONTRIBUTING.md`, or repeated merges by one
  person in a team's first-parent history, recommends waiting for a person. The reading shows and quotes instructions
  aimed at the AI and treats the excerpts as information only. The merge policy excerpt and deployment evidence are
  kept when an import is resumed.
- Publishing evidence combines enabled CI jobs, stable and candidate tags, `release/` branches, and the repository's
  GitHub or GitLab deployments. CI can show publication from a branch or tag, or that a job cuts versions on a
  schedule. Stable tags include short forms such as `v1`; candidates count when repeated and followed by a stable
  tag. A `release/` branch is evidence of a test version. The reading counts successful deployments from the
  production branch and uses successful preview and review deployments as evidence of a test environment per pull
  request. Platform deployments supply a per-change cadence when each of the three most recent commits on the
  production branch was deployed successfully and there is no local version cadence. The deployment lookup has an
  eight-second budget and checks the status of at most 100 GitHub records. A partial count is labeled as a sample.
  A separate, five-second fallback uses successful Vercel or Netlify checks for production and PR checks or
  preview comments for previews. Each fallback runs when its environment lacks confirmed deployment evidence.
  The absence of versions and a production deployment alone leaves the publishing question open.

## What left with the old dialog (#607)

The old dialog's unit tests (`fronts/build/test/project-wizard/project-wizard-*.test.js`) and its E2E scenarios
(`fronts/build/features/project-wizard/{analysis,new-project,review,sources,workflows}`) drove `#project-wizard`, which
no longer exists. What they guarded and stays is covered by the import's own tests (`project-import-606`,
`-resume-606`, `-questions-607`, `-doors-607`) and the `@issue-606` / `@issue-607` scenarios. Brought over to the
import: the progress tray and the Projects list (#724, #725, #732: `project-import-tray-724`), the Next steps card after
Activate (#642), no Start drawer nor second paid analysis (#846), the unknown cost (#74), the documents and the default a
manifest declares (#475, #790: `project-import-activated-607`). The scenarios that never opened the dialog (#22, #30, #50,
#75, #79, #197) moved to `project-wizard/next-steps`. Left on purpose:

- the "Analyze with AI / Define manually / later" choice, its step 3, back arrow and "skipped" review cards (#20, #21,
  #100, #101, #102, #127, #725): the import always reads the project; the paid analyses start on Activate;
- the review step (#122, #642, #781, #845, #846, #850, #851, #852) and its city, findings and Create issue (#105, #730,
  #731): replaced by "All right?"; the city and the findings stay on the project's page;
- the start step's cards and creating a new remote repository with questions (#632, #644, #669): the choose screen
  and `import-new-empty` take their place;
- the import steps whose behaviour moved to the reading and the choose screens (#25, #57, #74, #75, #76, #84, #98, #99,
  #103, #107, #108, #126, #140, #142, #198, #291, #304, #315, #316, #475, #630, #633, #641, #643, #724, #726, #738, #739,
  #743, #744, #848): covered by the `@issue-606` / `@issue-607` scenarios and page tests under their new test ids.

Scenarios of other screens that stay, a person still meets their behaviour. Their first steps are now the import's
own: open it, import or create, confirm, every answer already marked, Activate (`all-right.feature` is the model).

- `features/exploratory/paths.feature`, P1 to P8: the exploratory paths start from an imported project.
- `after-onboarding.feature`, F1 and F13: what a project shows right after its import.
- `27-project-start-default-workflow.feature`: the Start panel opens on the project's default workflow.
- `784-backlog-refresh-baseline.feature`, "Right after the onboarding, the Backlog shows no refresh banner".
- `35-local-backlog.feature`, the first issue of a project with no repository: drafted by the Product Owner.
- `35-local-backlog.feature`, New issue as the primary button and no Sync for a project with no repository.
- `38-local-backlog-simulation.feature`: a simulated issue on a roadmap stage, run as a simulation.
- `790-791-project-workflow-kinds.feature`, "imported from a repository with a default": the Product Owner's select.
- `40-repository-default-awaiting-acceptance.feature`, "Until the default is accepted, the project page asks for it".
- `city.feature`, "A project just imported is analysed from its City" (#732): Activate draws the map in the import's
  background job, so the City opens analysed and its "Analyze again" is the first run.
- `ways-of-working.feature`, "A project analysed during the import opens on its profile" (#733).

Left on purpose (owner, 2026-12-11), each suite's budget lowered by these only:

- `fronts/build/features/backlog/board/37-review-backlog-open-issues.feature`, both scenarios: they checked the review
  step's Backlog card, which left with the review ("All right?" shows no backlog).
- `fronts/build/features/projects/projects.feature`, the two "resumes on its third step" scenarios: the third step
  is gone; resuming is `project-import-doors-607` and the `@issue-607` resume scenario of `all-right.feature`.
- `features/settings/agents/740-settings-clis.feature`, "The wizard's CLI warning opens Agents & CLIs": the import
  has no CLI warning; the reading screen says when no AI is ready (`import-no-ai`).
- `40-repository-default-awaiting-acceptance.feature`, "The wizard's analysis and review steps say the repository's
  default must be reviewed": those steps are gone; "What I understood" offers to accept the repository's workflows
  (`what-i-understood.feature`).
- `ways-of-working.feature`, the three #844 readings (no tests, pushes to main next to outside pull requests, pull
  requests with tests): what the history says is the engine's, covered by
  `packages/engine/test/service-projects/workflow-interview-truth-844.test.js` and its siblings.

The Setup's "First project" step (`features/setup-and-clis/setup.feature`, `features/exploratory/setup.feature`) now
waits for the import and leaves it with its back arrow ("Continue later" shows from the reading on).

## Checking it

`fronts/build/test/project-wizard/project-import-*.test.js` (page tests), the engine's
`packages/engine/test/service-projects/project-onboarding-questions-607.test.js` and
`packages/engine/test/project/import-branches-online-607.test.js`, and the scenarios in
`fronts/build/features/project-wizard/import/`. One screen with simulated data:
`npm run screenshot -- --view onboarding --mode <choose | reading | understood | a question's id | summary | …>`
(`scripts/screenshot/views/onboarding.js`; its end, after Activate: `--view onboarding-finish`).
