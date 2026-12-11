@screen-projects
Feature: Projects, a screen of the menu with a page per project
  Projects is an area of the bar (#622), its first screen "All projects", and is no longer a page of Settings.
  The Projects screen lists the project cards; a card opens the project's page, whose tabs are, since the
  project screen's tabs (the owner's redesign of 2026-11-28), Summary (a card per tab, the folder, repository
  and unpushed commits among them), Runs, Code (the City and the Conflict map, the files most runs edit, one
  at a time), Quality, Security (#154), Reports and Settings. The Roadmap and Analytics › Performance no longer draw a conflict
  map of their own: a one-line link leads to the project's Conflict map.
  The demo project "demo-app" (features/support/app.js) points to github.com/example/demo-app, has 2
  commits not pushed on its local main, and its folder is a plain folder, not a git repository.

  # journey (#220): #354's tabs, then #730's tab order (no Refactor and no Architecture tab, the City is the Code
  # tab's first view); #730's Portuguese tab names are checked by apps/desktop/test/i18n-ptbr-220.test.js
  # #420: a repository's .craftorio/project.yaml may fix the language of its content (`language: en`): the project
  # page then says "Repository content: English" and why (the repository's project file sets it). The demo project
  # has no such file at first, so the line is not shown (the assumption: no `language`, no line); once the file sets
  # `en` and the app reloads, the reopened page shows it. The check is in English (the demo workspace's interface
  # language); the pt-BR copy "Conteúdo do repositório: English" is the renderer's i18n. Budget (build/projects):
  # stepDefinitions raised 81 -> 84 for #420: +3 phrases no existing one says (the repository sets its content
  # language, the page says it with the reason, the page does not say it); the reload and the Projects steps reuse
  # the suite's definitions. Scenarios stay 8: this scenario was extended, none added.
  @issue-354 @issue-730 @issue-420
  Scenario: Projects opens from the menu, and a project's page has the Summary, Runs, Code, Quality, Security, Reports and Settings tabs in this order
    Given the app is open
    When I open "Settings" in the sidebar
    Then Settings has no "Projects" tab
    When I open "Projects" in the sidebar
    Then "How it works" comes right after "All projects" in the sidebar
    And the Projects screen offers "Open folder" and "New project"
    And the Projects screen lists the project "demo-app"
    When I open the project "demo-app" from the Projects screen
    Then the project page of "demo-app" has the tabs "Summary", "Runs", "Code", "Quality", "Security", "Reports" and "Settings"
    And the project page's tabs are "project-tab-summary", "project-tab-runs", "project-tab-code", "project-tab-quality", "project-tab-security", "project-tab-reports" and "project-tab-settings", in this order
    And the project page has no "Refactor" tab and no "Architecture" tab
    And the project tab "Summary" is selected
    And the Overview shows the repository "https://github.com/example/demo-app" and 2 commits not pushed
    And the project page does not say which language its repository's content is written in
    When I open the "City" project tab
    Then the project tab "Code" is selected
    And the Code tab shows its "City"
    And the City tab has no Facts and City switch
    When I open the "Conflict map" project tab
    Then the project tab "Code" is selected
    And the Code tab shows its "Conflict map"
    And the Conflict map tab says the project folder is not a git repository
    When the repository of the project "demo-app" sets its content language to "en"
    And I reload the app
    And I open "Projects" in the sidebar
    And I open the project "demo-app" from the Projects screen
    Then the project page says its repository's content is written in "English", set by the repository's project file

  @issue-354
  Scenario: The Roadmap and Analytics › Performance link to the project's Conflict map instead of drawing one
    Given the app is open
    When I open the "Analytics" tab of Home
    And I open the "Performance" Analytics tab
    Then the screen shows the link "Conflict map: in Projects › demo-app"
    And the screen does not show "Files most runs edit"
    When I open the Roadmap
    Then the screen shows the link "Conflict map: in Projects › demo-app"
    And the Roadmap draws no Conflict map panel
    When I follow the link "Conflict map: in Projects › demo-app"
    Then the project page of "demo-app" is open
    And the project tab "Code" is selected
    And the Code tab shows its "Conflict map"

  # #486's scenarios of the project dialog's Create mode (its Workflows block) are gone with that dialog (#741):
  # creating a project is the new-project wizard only, whose workflows step onboarding.feature covers; the
  # project's Overview cards are project-workflows-729.feature's.

  # #741: an onboarding closed before Finish is not lost. The project's card says "Onboarding not finished"
  # and its Continue (or New project with the same repository) reopens the wizard on the step it was left on
  # (here step 3, Analysis & workflows) with the picks made there; Finish marks it finished. The reachable
  # repository is a local git repository in the scenario's scratch folder (as in features/onboarding.feature).
  # not merged with the next scenario (#220): both import the one ready repository, and the second
  # import resumes the first one's onboarding.
  @issue-741
  Scenario: An onboarding closed on its third step resumes there with its picks from the card's Continue, and Finish marks it finished
    Given the app is open
    And a local git repository with some code is ready to import
    When I open "Projects" in the sidebar
    And I choose New project in the Projects screen's header
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "resume-741"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Define manually" in the wizard's suggested workflows
    And I pick "Local merge · tests first" for the suggested "feature" workflow
    And I close the project wizard
    Then the project wizard is not shown
    And the project "resume-741" on the Projects screen says its onboarding is not finished and offers Continue
    When I continue the onboarding of the project "resume-741" from the Projects screen
    Then the wizard is on its "analysis" step
    And the suggested "feature" workflow still has "Local merge · tests first" picked
    When I go to the next step of the wizard
    Then the wizard is on its "review" step
    When I finish the wizard
    Then the project page of "resume-741" is open
    When I open "Projects" in the sidebar
    Then the project "resume-741" on the Projects screen does not say its onboarding is not finished

  @issue-741
  Scenario: New project with the repository of an unfinished onboarding resumes it on its third step with its picks
    Given the app is open
    And a local git repository with some code is ready to import
    When I open "Projects" in the sidebar
    And I choose New project in the Projects screen's header
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "again-741"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I choose "Define manually" in the wizard's suggested workflows
    And I pick "Local merge · tests first" for the suggested "feature" workflow
    And I close the project wizard
    And I choose New project in the Projects screen's header
    And I choose to import a repository in the wizard
    And I enter the local repository and the project name "again-741"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    And the suggested "feature" workflow still has "Local merge · tests first" picked

  # #741: a card's Edit opens the project's settings, no longer the old New / Edit project dialog.
  # #267: the settings are no longer one long collapsible form but five sections listed on the left, each with a
  # summary of what it has chosen. The Workflows section has a row per kind with the new-project wizard's tiles;
  # a pick fills the workflow parameters shown under the row and is only an unsaved change (the save bar lists
  # it) until Save: Discard puts the earlier pick back. The other settings keep working in their sections
  # (features/setup-and-clis/472-install-scripts.feature, project-wizard/review/50-project-checks.feature,
  # workflows/repository/workflows-repository.feature).
  # #290: the Documents section offers "Commit and push automatically" (off by default) only while the documents
  # live in another project's repository, with a one-line warning when that repository is public (the second
  # project's visibility is seeded as read from its platform); saved, it is still on after a reload. Pushing the
  # documents themselves is engine work, covered by unit tests.
  # Budget (e2e-suites.json, build/projects): stepDefinitions raised 68 -> 75 for #290, the suite was at its limit.
  # +4 new phrases (a second project with a public repository, keep the documents in another project's repository,
  # a switch not offered, the public-repository warning: no existing phrase says them) and +3 existing definitions
  # this suite did not use yet (from: a switch shown turned on/off, turn on a switch, save the settings, reload
  # the app; the reload is what proves the switch was saved). Scenarios stay 8: this scenario was extended, none added.
  # #278: the Workflows section lists the 11 issue types, each with the workflow it runs (the demo project sets none
  # and its repository has no manifest, so the bundled defaults): feat → feature, fix → fix, refactor → refactor,
  # docs → write-doc; perf's bundled perf workflow is not installed, so it runs its fallback feature. A type's
  # workflow is editable there, an unsaved change until Save, which Discard puts back. #291 (below) replaced #278's
  # list rows with the per-type table: its checks now go through the table's steps, and #278's two phrases (the
  # types' list as a table, choosing a type's workflow) are gone (budget 77 on main -> 78 with #291's phrases).
  # #291 (spec R14): the Workflows section's Feature and Fix rows gave way to "Workflow per issue type", a row per
  # issue type (feat … revert) with its workflow, a badge (default, adjusted, from the repository, or coming soon
  # · uses feature when the default workflow is not installed yet: style, test, deps, ci, chore and revert; perf ships since #281),
  # its mode and what it proves; filters All / Adjusted / Not installed yet and Restore defaults. The Release and CI
  # rows stay below. The Feature tiles (Remote PR · tests first, its Mode) live in the feat row's mode cell and keep
  # working (nothing lost). A type's pick is an unsaved change until Save (Discard puts it back), kept after a reload;
  # Restore defaults and Save bring the defaults back. The pick reuses "I pick … for the … workflow" (a type with
  # no tiles row of its own picks its row's workflow), which the Feature tiles pick used.
  # Budget (build/projects): stepDefinitions raised 75 -> 78 for #291, the suite was at its limit: +3 phrases no
  # existing one says (the issue types listed, a type's workflow and badge, the buttons above the table: a filter
  # or Restore defaults, merged into one definition); the 4-row phrase became a 2-row one (net 0); the Feature
  # row's "shows … for Mode" is kept. Scenarios stay 8: this scenario was extended, none added.
  # #422: "Auto-merge" (off by default) lets Craftorio merge a run's pull request itself once every required check
  # passes; turned on, it shows the merge method (Squash, Merge, Rebase; Squash by default, an assumption: the issue
  # names no default, squash comes first in its list) and an optional minimum review score (empty by default). Saved,
  # all three are still there after the reload. The step looking for an absent setting ("do not offer") also finds a
  # control labelled so, not only a switch. Merging itself is engine work, covered by unit tests.
  # Budget (build/projects): stepDefinitions raised 78 -> 80 for #422, the suite was at its limit: +2 phrases no
  # existing one says (the methods offered with the one picked and the score, picking a method and a score); the
  # switch, Save, the reload and the "not offered" checks reuse the suite's definitions. Scenarios stay 8.
  # #433: the Mode column's tiles (feat's four, fix's, perf's and refactor's two) fit the table at the default
  # 1400 wide window with the sidebar open: no tile over another, no word out of its tile or over "What proves it".
  # The narrow window (1100) is checked in the next scenario. Budget (build/projects): stepDefinitions raised
  # 80 -> 81 for #433: +1 phrase no existing one says (the tiles laid out: a geometry check), scenarios stay 8.
  @issue-741 @issue-267 @issue-290 @issue-278 @issue-291 @issue-422 @issue-433
  Scenario: Edit on a project card opens the project's settings in sections, a workflow per issue type picked there stays unsaved until Discard puts it back and is kept once saved until the defaults are restored, documents kept in another project's repository can be pushed automatically, and auto-merge, off by default, shows its merge method and minimum review score once on and keeps them saved
    Given the app is open
    And the workspace has a second project "team-docs" whose repository is public
    When I open "Projects" in the sidebar
    And I open the settings of the project "demo-app" from the Projects screen
    Then the settings of the project "demo-app" are open
    And the project dialog is not shown
    And the project settings list the sections "Workflows", "Workflow parameters", "Documents", "General" and "Advanced" on the left, each with a summary
    And the project settings have no unsaved changes
    When I open the "Workflows" section of the project settings
    Then the project settings list a workflow for the issue types "feat, fix, perf, refactor, style, test, docs, build, ci, chore, revert"
    And the issue type "feat" shows the workflow "feature" badged "default", with its mode and what it proves
    And the issue type "fix" shows the workflow "fix" badged "default", with its mode and what it proves
    And the issue type "refactor" shows the workflow "refactor" badged "default", with its mode and what it proves
    And the issue type "docs" shows the workflow "write-doc" badged "default", with its mode and what it proves
    And the issue type "perf" shows the workflow "perf" badged "default", with its mode and what it proves
    And the mode tiles of the issue types neither overlap nor spill out of their cells
    And the project settings' Workflows section has a row for "Release" and "CI"
    And I pick "Remote PR · tests first" for the "Feature" workflow in the project settings
    Then the "Feature" workflow row of the project settings shows "Remote (pull request)" for "Mode"
    And the project settings' save bar lists the unsaved change "Feature"
    When I pick "fix" for the "revert" workflow in the project settings
    Then the project settings' save bar lists the unsaved change "revert"
    When I discard the project settings' changes
    Then the project settings have no unsaved changes
    When I pick "fix" for the "revert" workflow in the project settings
    And I open the "Documents" section of the project settings
    Then the project settings do not offer "Commit and push automatically"
    When I keep the project's documents in the repository of "team-docs"
    Then the project settings show "Commit and push automatically" turned off
    And the project settings warn that the documents' repository is public
    When I turn on "Commit and push automatically" in the project settings
    Then the project settings show "Auto-merge" turned off
    And the project settings do not offer "Merge method"
    And the project settings do not offer "Minimum review score"
    When I turn on "Auto-merge" in the project settings
    Then the project settings offer the auto-merge methods "Squash", "Merge" and "Rebase", with "Squash" picked, and the minimum review score "none"
    When I pick the auto-merge method "Rebase" and the minimum review score 8 in the project settings
    And I save the project settings
    And I reload the app
    And I open "Projects" in the sidebar
    And I open the settings of the project "demo-app" from the Projects screen
    And I open the "Documents" section of the project settings
    Then the project settings show "Commit and push automatically" turned on
    And the project settings show "Auto-merge" turned on
    And the project settings offer the auto-merge methods "Squash", "Merge" and "Rebase", with "Rebase" picked, and the minimum review score "8"
    When I open the "Workflows" section of the project settings
    Then the issue type "revert" shows the workflow "fix" badged "adjusted", with its mode and what it proves
    When I choose "Adjusted" above the issue types in the project settings
    Then the project settings list a workflow for the issue types "revert"
    When I choose "All" above the issue types in the project settings
    And I choose "Restore defaults" above the issue types in the project settings
    And I save the project settings
    Then the issue type "revert" shows the workflow "revert" badged "default", with its mode and what it proves
    And the issue type "feat" shows the workflow "feature" badged "default", with its mode and what it proves

  # #267: the Workflow parameters section, one tab per kind, lists the kind's workflow inputs marked `project: true`
  # in the YAML (enums as tiles), each saying where its value comes from (the workflow's default here: the demo
  # project sets none) with "Reset to default" on a value the project changed. `show_if` holds: "Push after the
  # merge" shows only in the Local mode. Saved from the one save bar, the value is what the Start panel opens with
  # for that kind (still changeable per run). The window is the app's minimum (1100 wide), where the sections'
  # list becomes pills on top. Not merged with the scenario above: it needs that narrow window from the start.
  # #433: at that narrow window the Mode column's tiles still neither overlap nor spill out of their cells (they
  # wrap instead of shrinking).
  # #573: a Local run keeps the merged base local unless the project turns the push on: "Push after the merge"
  # defaults to "Keep it local" (no); the project picks "Push the local base" and the Start panel opens with yes.
  # #588: a project has a WORK branch (the runs' base, any name: hml here) and a PRODUCTION branch (where a release
  # ships, any name: prod here); setting them is an unsaved change the save bar names ("Production branch") until
  # Save, saved with the workflow parameter in the same Save. Budget (build/projects): stepDefinitions raised
  # 84 -> 85 for #588: +1 phrase no existing one says (setting the two branch fields); the save bar, Save and the
  # section steps reuse the suite's definitions. Scenarios stay 8: this scenario was extended, none added.
  # #611: on that two-branch project, an urgent fix (Fix, "Hotfix" on) in Remote mode says in the Start panel, before
  # anything opens, that it starts from the production branch (prod) with its pull request there, and that a second
  # pull request brings it to the work branch (hml). Budget (build/projects): stepDefinitions raised 85 -> 88 for #611:
  # +1 reused, new to the suite ("I pick {string} for {string}", the Start panel's Mode), +2 phrases no existing one
  # says (turning a yes/no input on in the Start panel; what the Start panel says of the urgent fix's two branches).
  # Scenarios stay 8: this scenario was extended, none added.
  @issue-267 @issue-433 @issue-573 @issue-588 @issue-611
  Scenario: A project's workflow parameter shows where its value comes from and only when it applies, and once saved is what the Start panel opens with
    Given the app is open in a 1100x800 window
    When I open "Projects" in the sidebar
    And I open the settings of the project "demo-app" from the Projects screen
    Then the project settings' sections are pills above the open section
    When I open the "Workflows" section of the project settings
    Then the mode tiles of the issue types neither overlap nor spill out of their cells
    When I open the "Workflow parameters" section of the project settings
    And I open the "Feature" tab of the project's workflow parameters
    Then the project's workflow parameter "mode" is "Local", from "workflow"
    And the project's workflow parameter "push_after_merge" is "Keep it local", from "workflow"
    When I pick "Remote (pull request)" for the project's workflow parameter "mode"
    Then the project's workflow parameter "mode" is "Remote (pull request)", from "this project"
    And the project's workflow parameter "push_after_merge" is not shown
    When I reset the project's workflow parameter "mode" to its default
    Then the project's workflow parameter "mode" is "Local", from "workflow"
    When I pick "Push the local base" for the project's workflow parameter "push_after_merge"
    Then the project settings' save bar lists the unsaved change "Push after the merge"
    When I set the work branch to "hml" and the production branch to "prod" in the project settings
    Then the project settings' save bar lists the unsaved change "Production branch"
    When I save the project settings
    Then the project settings have no unsaved changes
    When I open the "Workflow parameters" section of the project settings
    And I open the "Feature" tab of the project's workflow parameters
    Then the project's workflow parameter "push_after_merge" is "Push the local base", from "this project"
    When I choose Start workflow on the project page
    And I choose the workflow "Feature" in the Start panel
    Then the Start panel's input "push_after_merge" defaults to "yes"
    When I choose the workflow "Fix" in the Start panel
    And I pick "Remote (pull request)" for "Mode"
    And I turn on "Hotfix" in the Start panel
    Then the Start panel says the urgent fix starts from "prod" with a pull request there, and a second pull request brings it to "hml"

  # #742: the Remove project dialog offers "Also delete the folder <path>", unticked. Unticked, Remove only takes
  # the project off the list (the folder stays, as before); ticked, it deletes the folder too. The demo project's
  # folder is in the scenario's scratch workspace, checked on the disk.
  @issue-742
  Scenario: Removing a project without the folder option keeps its folder on the disk
    Given the app is open
    When I open "Projects" in the sidebar
    And I choose Remove project in the settings of the project "demo-app"
    Then the Remove project dialog offers to also delete the folder of "demo-app", unticked
    When I confirm the Remove project dialog
    Then the Projects screen no longer lists the project "demo-app"
    And the folder of the project "demo-app" is still on the disk

  @issue-742
  Scenario: Removing a project with "Also delete the folder" ticked deletes its folder
    Given the app is open
    When I open "Projects" in the sidebar
    And I choose Remove project in the settings of the project "demo-app"
    And I tick "Also delete the folder" in the Remove project dialog
    And I confirm the Remove project dialog
    Then the Projects screen no longer lists the project "demo-app"
    And the folder of the project "demo-app" is gone from the disk
