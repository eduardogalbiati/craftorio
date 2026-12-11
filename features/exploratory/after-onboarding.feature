@exploratory @issue-222 @screen-exploratory
Feature: Exploratory battery: after the onboarding, in simulation
  The battery's run checks that need no real model (docs/agents/testing/exploratory.md, part 3: F1, F2, F13,
  F14). Simulation only; F3 to F12, F15 and F16 (real models, projects with planted defects) stay manual.

  @F2
  Scenario: F2, a feature run in PR mode waits in the PR monitor and ends on the merge
    Given the app is open with the pull request #42 open on the platform
    And the pull request #42 on the platform is ready to merge
    When I open the Start panel
    And I choose the workflow "Feature" in the Start panel
    And I pick "Remote (pull request)" for "Mode"
    And I start a simulated run with the task "Add a /health endpoint"
    Then the run waits in the PR monitor of the pull request #42
    And the PR monitor shows "Ready to merge" for "Result"
    And the run offers no Approve
    When the pull request #42 is merged on the platform
    Then the run ends successfully

  @F14
  Scenario: F14, the Night watch retries a failed item by default and offers Skip only by hand
    Given the app is open
    When I open "Night watch" in the sidebar
    Then the permission "Retry a failed roadmap item" is ticked
    And the permission "Skip an item" is not ticked
    When I open "Backlog" in the sidebar
    And I open the Roadmap
    Then the roadmap item "Workspace safety and recovery" shows the status "Failed to start"
    And the roadmap item "Workspace safety and recovery" offers Retry and Skip, enabled
