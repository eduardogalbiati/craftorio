# The full-screen project import

The new import of a project (#606, part 1: choosing the project, the reading and what was understood), behind a switch.

## Where it lives

- **Files**: `fronts/build/views/projects/project-import.js` (`window.ProjectImport = { enabled, open({ projectId? }),
  close, isOpen }`), its markup in `project-import-screens.js`, its layout in `project-import.css` (measures from
  craftorio-docs `assets/issues/project-import/layout.md`). Shared rules (steps, jobs, fork, job failure) live in
  `packages/shared/onboarding-model.js`.
- **Switch**: reached only with Developer mode on and Settings › Advanced › New project import (`newProjectImport`, off
  by default; the row shows in Developer mode only). Then `ProjectWizard.open()` hands every New project entry to it.
- **Hand-off**: `ProjectWizard.open({ classic: true })` always opens today's wizard; the import uses it after "what I
  understood" until the questions (part 2) exist.

## The screens

- The root `#project-import` (`data-testid="project-import"`) takes the whole window: not a dialog, `data-screen` =
  `choose | folder | reading | understood`, one `h1`, Escape does not close it; `import-back` goes one screen back,
  `import-later` (from the reading on) closes it while the import goes on in the progress tray.
- choose: provider pills (`import-provider-github` first), `#import-repo-filter` (a pasted address keeps that repository,
  `ProjectWizardRepos.filterQuery`), `import-repo` (`data-taken="true"` when already in Craftorio), `#import-url` +
  `import-url-continue`, `import-use-folder`, `import-new-empty` (`#import-name`, `import-continue`); refusals in
  `import-error` (`project_import.error_*`), `import-name-taken` (also for a name a project already has: the import does
  not number the folder as today's wizard does).
- folder: `#import-folder-path`, `import-folder-state` `data-state` git | no-git | missing (missing cannot continue).
- reading: `import-oracle`, one `import-fact` per fact of a #599 reading `done` (with `import-fact-where`),
  `import-reading-progress`, `import-clone-progress` with `import-terminal`, `import-fork`, `import-push-warning` +
  `import-switch-ssh`, `import-no-ai` when the AI jobs failed or no AI CLI is ready (the lines then come from what code read).
- understood: `import-understood-line` with `import-correct` → `import-correct-input`, Done / Cancel; corrections saved as
  `saveOnboardingWizard({ step, picks: { corrections } })` and restored by `open({ projectId })`;
  `import-accept-repo-workflows` for a repository's own workflows; `import-confirm` saves the step `analysis` and hands
  the project to today's wizard (`classic: true`) until the questions (part 2) exist.

- The name shown (the header, the titles, the progress tray) is the repository's own (`loja-web`, as the design has it)
  while the project keeps the name read from its address (`Loja Web`, its record's, #739); a typed name shows as typed.

## Checking it

`fronts/build/test/project-wizard/project-import-606.test.js` (page tests) and the `@issue-606` scenarios in
`fronts/build/features/project-wizard/import/`.
