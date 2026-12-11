@screen-project-wizard-new-project
Feature: Project wizard › Start: the first step, a first start from the empty Home and creating a new project
  A new-project wizard (Start, Repository, Analysis & workflows, Review) imports a GitHub or GitLab
  repository: it checks the access before it clones, says what went wrong and what to do next when
  something fails, shows what the analysis costs before anything is spent, and lets the owner skip
  it. While the wizard is open the import's progress shows inside it and the progress tray is hidden
  (#724); once the wizard closes the tray follows the imports still running or failed.

  # #644 (onboarding step 7): the whole journey of a first start, simulated (CRAFTORIO_SIMULATION_ONLY=1,
  # the mock provider). A new workspace has no project, so Home shows its empty state; its "Create a
  # project" opens the wizard (until #644 it opened the old New project dialog). The sample repository is
  # a local git repository with some code in the scenario's scratch folder, imported by its file:// URL.
  @issue-644 @smoke
  Scenario: From the empty Home, a sample repository becomes a project with its city, its backlog and the Next steps card
    Given the app is open on a new workspace
    And a local git repository with some code is ready to import
    When I skip the Setup and confirm
    Then Home says there is no project yet and offers to create one
    When I choose to create a project from Home
    Then the project wizard is open on its first step
    When I choose to import a repository in the wizard
    And I enter the local repository and the project name "sample-644"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    And the wizard says what the analysis may cost before anything starts
    When I start the analysis in the wizard
    Then the progress tray shows the project "sample-644" as analyzed
    When I go to the next step of the wizard
    Then the wizard is on its "review" step
    And the review shows the project's city and its backlog
    And the review lists the Oracle's findings, each with "Create issue" and "Create issue and prioritize"
    When I finish the wizard
    Then the project wizard closes right away
    And the project page of "sample-644" is open
    And the project page shows the Next steps card

  # #669: step 1 follows docs/work/first-project-onboarding/images/mock-1.jpg. Since #632 Create new
  # project can be chosen (no longer "soon"); its card shows its icon and its three points.
  @issue-669
  Scenario: The wizard's first step shows the numbered steps, the three cards with their icon and points, the other source and Cancel and Next
    Given the app is open
    When I open the project wizard
    Then the wizard's title reads "Add a project"
    And the wizard says "A project is the code the agents work on. You can change everything later."
    And the wizard's steps read "Start", "Repository", "Analysis & workflows" and "Review", numbered from 1, with "Start" current
    And the wizard's "Import a repository" card has an icon and the points "Cloned into your workspace in the background", "Its history shows how you work today" and "City and refactor backlog ready at the end"
    And the wizard's "Create new project" card has an icon and the points "A git repository in your workspace", "Optionally a private GitHub repository" and "Three questions pick its workflows"
    And the wizard's "Use a local repository" card has an icon and the points "You pick the folder when you go on", "Cloned into your workspace in the background" and "Works without GitHub or GitLab"
    And the wizard's "Create new project" card can be chosen
    And the wizard's "Use a local repository" card can be chosen
    And the wizard asks "Only have the address?" and offers the other source "Import from any git URL"
    And the wizard's footer has "Cancel" then "Next", together on the right
    When I pick the wizard's "Use a local repository" card
    Then the wizard's footer has "Cancel" then "Next", together on the right

  # Cancel returns to the screen the wizard was opened from (Projects › New project).
  @issue-669
  Scenario: Cancel closes the wizard and returns to the screen it was opened from
    Given the app is open
    When I open "Projects" in the sidebar
    And I choose New project in the Projects screen's header
    Then the project wizard is open on its first step
    When I cancel the project wizard
    Then the project wizard is not shown
    And the Projects screen lists the project "demo-app"

  # #632: Create new project follows docs/work/first-project-onboarding/images/mock-3.jpg (spec R4, D5 B):
  # a git repository in <workspace>/repos/<name> (#99) with a README, a .gitignore and a first commit on main,
  # three questions with their defaults, then the Analysis & workflows step. The simulated E2E app has no
  # GitHub / GitLab CLI signed in, so the private repository option cannot be ticked there.
  # #304: the wizard asks where the documents live, this repository by default; another repository, new and
  # private, is locked down as craftorio-docs is, and the wizard says so. The scenario goes back to the default.
  # #475: only an import defaults to "Local only"; a project Craftorio creates keeps "This repository" (owner's call).
  @issue-632 @issue-304 @issue-475
  Scenario: Creating a new project makes a git repository with a first commit on main and goes on to the workflows, after asking where the documents live
    Given the app is open
    When I open the project wizard
    And I choose to create a new project in the wizard
    Then the wizard's title reads "Create new project"
    And the new project starts with "README and .gitignore"
    And the wizard asks "How changes reach main" with "Local merge, pushed only when you turn it on" chosen
    And the wizard asks "CI (automatic builds and tests)" with "None" chosen
    And the wizard asks "How you release" with "Milestones (tags)" chosen
    And the wizard asks "What you are building" with "Full-stack" chosen
    And the wizard asks "Where the documents live" with "This repository" chosen
    When I answer "Another repository" to "Where the documents live" in the wizard
    And I answer "A new one" to "Which repository" in the wizard
    And I answer "Private" to "Visibility" in the wizard
    Then the wizard says "A new private documents repository is locked down the way craftorio-docs is."
    When I answer "This repository" to "Where the documents live" in the wizard
    Then the wizard asks "Where the documents live" with "This repository" chosen
    When I name the new project "Field Notes"
    Then the new project will be created in "repos/field-notes" of the workspace
    When I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    And the workspace's "repos/field-notes" is a git repository with "README.md" and ".gitignore" committed on main
    When I close the project wizard
    And I open "Projects" in the sidebar
    Then the Projects screen lists the project "Field Notes"

  @issue-632
  Scenario: Without a signed-in GitHub or GitLab CLI the private repository cannot be ticked and the project is created locally only
    Given the app is open
    When I open the project wizard
    And I choose to create a new project in the wizard
    Then the private repository option cannot be ticked
    When I name the new project "Local Only"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    And the workspace's "repos/local-only" is a git repository with "README.md" and ".gitignore" committed on main
    And the workspace's "repos/local-only" has no remote

  @issue-632
  Scenario: An empty project with other answers needs a name first, then is created with git init only
    Given the app is open
    When I open the project wizard
    And I choose to create a new project in the wizard
    Then the next step of the wizard is unavailable
    When I start the new project with "Empty"
    And I answer "Pull requests on the remote repository" to "How changes reach main" in the wizard
    And I answer "On pull requests and releases" to "CI (automatic builds and tests)" in the wizard
    And I answer "Every merge" to "How you release" in the wizard
    Then the wizard asks "How changes reach main" with "Pull requests on the remote repository" chosen
    And the wizard asks "CI (automatic builds and tests)" with "On pull requests and releases" chosen
    And the wizard asks "How you release" with "Every merge" chosen
    When I name the new project "Blank Slate"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    And the workspace's "repos/blank-slate" is a git repository with no commit

  @issue-75
  Scenario: A new project created as backend sees no screenshots step
    Given the app is open
    When I open the project wizard
    And I choose to create a new project in the wizard
    And I name the new project "empty-75"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I go to the next step of the wizard
    Then the wizard is on its "review" step
    When I pick "Backend (no UI)" as the review's Project type
    And I finish the wizard
    Then the project page of "empty-75" is open
    And the project page shows the Next steps card
    And the Next steps card has no screenshots step

  # #76: creating a project without a repository wrote an error in the log (the wizard asked for the workflows
  # manifest with neither a URL nor a folder). The log is recorded by features/support/electron-main.js.
  @issue-76
  Scenario: Creating a project without a repository writes no error in the app's log
    Given the app is open
    When I open the project wizard
    And I choose to create a new project in the wizard
    And I name the new project "quiet-76"
    And I go to the next step of the wizard
    Then the wizard is on its "analysis" step
    When I go to the next step of the wizard
    Then the wizard is on its "review" step
    When I finish the wizard
    Then the project page of "quiet-76" is open
    And the app's log has no error from "projects:manifest"
