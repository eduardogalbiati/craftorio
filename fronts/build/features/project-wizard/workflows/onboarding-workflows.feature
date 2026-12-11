@screen-project-wizard-workflows
Feature: Project wizard › Analysis & workflows: the ways of working profile, the suggested workflows and the work model
  A new-project wizard (Start, Repository, Analysis & workflows, Review) imports a GitHub or GitLab
  repository: it checks the access before it clones, says what went wrong and what to do next when
  something fails, shows what the analysis costs before anything is spent, and lets the owner skip
  it. While the wizard is open the import's progress shows inside it and the progress tray is hidden
  (#724); once the wizard closes the tray follows the imports still running or failed.

  # #630: step 3 follows docs/work/first-project-onboarding/images/mock-4.jpg: the ways of working
  # profile read from the git history and the suggested feature, fix, release and CI workflows, each
  # with its reason and a selector to change it.
  # #291 (spec R14): step 3 also shows "Workflow per issue type", a card per issue type (feat … revert) pre-filled
  # with its default workflow, badged default, from the analysis (with the analysis's reason), coming soon · uses
  # feature (the default workflow is not installed yet: style, test, deps, ci, chore and revert; perf ships since #281) or adjusted
  # once changed by hand; "Restore defaults" brings the defaults back. The sample repository (no pull request, no
  # CI file) leaves docs on its default. The pick reuses "I pick … for the suggested … workflow" (a type with no row
  # of its own picks its card's workflow), already used by this suite.
  # Budget (build/project-wizard-workflows): stepDefinitions raised 85 -> 88 for #291, the suite was at its limit:
  # +3 phrases no existing one says (the issue types pre-filled, a type's workflow and badge, Restore defaults).
  # Scenarios stay 18: this scenario was extended, none added.
  # #316: the sample repository has unit tests and no E2E suite: the Feature cards read "tests first" / "code first"
  # (a *-e2e variant writes the acceptance tests before the code, its E2E scenarios off without a suite) and the Fix
  # row has one card per mode, so no "E2E first" nor "…, then E2E" card. No new phrase: the English-texts check reused.
  @issue-630 @issue-291 @issue-316
  Scenario: The Analysis & workflows step shows the ways of working profile, suggests feature, fix, release and CI with their reasons, and pre-fills a workflow per issue type
    Given the app is open
    And a local git repository with some code is ready to import
    When I open the project wizard
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "workflows-630"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    # #725: the rows show only after a choice in the workflows column
    When I choose "Analyze with AI" in the wizard's suggested workflows
    Then the wizard shows the ways of working profile
    And the wizard suggests the workflows "feature", "fix", "release" and "ci"
    And each suggested workflow shows why it is suggested
    And I can change the suggested "feature" workflow
    And I can change the suggested "fix" workflow
    And I can change the suggested "release" workflow
    And I can change the suggested "ci" workflow
    And the wizard's "suggested workflows" shows none of these English texts:
      | E2E first |
      | then E2E  |
    And the wizard pre-fills a workflow for the issue types "feat, fix, perf, refactor, style, test, docs, build, ci, chore, revert", those adjusted by the analysis with their reason
    And the wizard's issue type "docs" has the workflow "write-doc" badged "default"
    And the wizard's issue type "perf" has the workflow "perf" badged "default"
    When I pick "fix" for the suggested "revert" workflow
    Then the wizard's issue type "revert" has the workflow "fix" badged "adjusted"
    When I restore the default workflows of the issue types in the wizard
    Then the wizard's issue type "revert" has the workflow "revert" badged "default"

  # #726: every text of step 3's suggested workflows column follows the interface language (the reasons,
  # the selectors' options, the left column's profile line), and the "Why" of each reason is an element of
  # its own, before the reason (no longer bold in the accent colour since the layout rework of 2026-11-26). The
  # sample repository has no pull request, no CI file and unit tests
  # only, so its rows read the local merge reasons. A language switch with the wizard open (what Settings
  # saves, pushed to every window) re-renders the column and keeps the owner's picks.
  @issue-726
  Scenario: With the interface in Português (Brasil), the suggested workflows read in Portuguese with their "Por quê:" label
    Given the app is open
    And a local git repository with some code is ready to import
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    And I open the project wizard
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "idioma-726"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Analyze with AI" in the wizard's suggested workflows
    Then the wizard suggests the workflows "feature", "fix", "release" and "ci"
    And every suggested workflow shows its "Por quê:" label, set apart from the reason
    And the wizard's "suggested workflows" shows none of these English texts:
      | Why:                                         |
      | Remote PR                                    |
      | Local merge                                  |
      | Milestone · tag + notes                      |
      | On pull requests and releases                |
      | the changes are merged on your machine       |
      | starts from the last tag                      |
      | no CI file was found                         |
    And the wizard's "ways of working profile" shows none of these English texts:
      | Local: merge, pushed only when you turn it on |
      | No CI: the local suite only                   |
      | Unit tests                                    |

  @issue-726
  Scenario: Switching the interface language with the wizard open re-renders the suggested workflows and keeps the pick
    Given the app is open
    And a local git repository with some code is ready to import
    When I open the project wizard
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "switch-726"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Analyze with AI" in the wizard's suggested workflows
    Then every suggested workflow shows its "Why:" label, set apart from the reason
    When I pick "Local merge · tests first" for the suggested "feature" workflow
    And the interface language is switched to "Português (Brasil)" while the wizard stays open
    Then every suggested workflow shows its "Por quê:" label, set apart from the reason
    And the suggested "feature" workflow still has "Local merge · tests first" picked, read in "Português (Brasil)"
    And the wizard's "suggested workflows" shows none of these English texts:
      | Why:                                   |
      | Remote PR                              |
      | Local merge                            |
      | Milestone · tag + notes                |
      | On pull requests and releases          |
      | the changes are merged on your machine |

  # #633 (onboarding phase 5): step 3 follows docs/work/first-project-onboarding/images/mock-5.jpg. How work on
  # the project is documented: Light (picked by default since #851), Standard or Full, and where the files live in the
  # repository. The pick is the project's workModel (light | standard | full), saved with the wizard while it is
  # open. @visual: the section's baseline is taken in the screenshot lane.
  @issue-633 @visual
  # #851: Light is the default. Owner's decision (2026-11-26): Standard and Full are "Coming soon", shown disabled, so
  # where the files live (only for a model that writes files) is never shown. The section comes with the workflows' rows.
  Scenario: The Analysis & workflows step shows how the work is documented, Light picked, Standard and Full coming soon
    Given the app is open
    And a local git repository with some code is ready to import
    When I open the project wizard
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "Shop"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Define manually" in the wizard's suggested workflows
    Then the wizard shows how the work is documented
    And the wizard offers the work models:
      | Light    | An issue, then feature or fix. Nothing else is written. |
      | Standard | intent.md → spec.md → plan.md                          |
      | Full     | REVIEW.md                                               |
    And the wizard has the "Light" work model picked
    And the "Standard" work model cannot be picked yet, marked "Coming soon"
    And the "Full" work model cannot be picked yet, marked "Coming soon"
    And the wizard has the "Light" work model picked
    And the wizard does not show where the files live
    And the wizard's work model looks like the baseline "onboarding-work-model.png"

  # The pick is saved with the wizard while it is open: an onboarding closed on step 3 and resumed from the
  # project's card on the Projects screen (#741) shows it again.
  @issue-633
  Scenario: The work model of the wizard is kept when the onboarding is resumed from the Projects screen
    Given the app is open
    And a local git repository with some code is ready to import
    When I open "Projects" in the sidebar
    And I choose New project in the Projects screen's header
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "light-633"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Define manually" in the wizard's suggested workflows
    Then the wizard has the "Light" work model picked
    And the "Standard" work model cannot be picked yet, marked "Coming soon"
    When I close the project wizard
    Then the project "light-633" on the Projects screen says its onboarding is not finished and offers Continue
    When I continue the onboarding of the project "light-633" from the Projects screen
    Then the wizard is on its "analysis" step
    And the wizard has the "Light" work model picked
    And the "Standard" work model cannot be picked yet, marked "Coming soon"

  # #315 (owner's decision, 2026-12-06): the mode the repository declares in .craftorio/project.yaml wins over the one
  # guessed from the git history. The sample repository has straight commits on main and no merge, so its history
  # reads Local; its manifest says Remote for feature and fix, and step 3 says where the mode came from.
  # Budget (build/project-wizard-workflows): scenarios 18 -> 19 (a new path: a repository whose manifest declares its
  # way of working), stepDefinitions 88 -> 91: its repository (new) and #738's two checks of the way of working and
  # of the column's text (fork scenarios, new to this suite; no phrase of the suite reads either).
  @issue-315
  Scenario: A repository whose manifest declares the Remote mode gets Remote PR in step 3, whatever its git history says
    Given the app is open
    And a local git repository whose manifest declares the "remote" mode for feature and fix is ready to import
    When I open the project wizard
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "manifest-mode-315"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Analyze with AI" in the wizard's suggested workflows
    Then the wizard's suggested workflows use the "Remote" way of working
    And the wizard's suggested workflows say "from .craftorio/project.yaml"

  # #781's three activity lines of step 3 (git history, files, Oracle) gave way to the analysis terminal (#140):
  # features/140-project-wizard-analysis-terminal.feature follows the analysis there.
