Feature: New project import › "All right?": everything else filled in, what an answer changed, and the project active
  The last screen shows every choice in one line: what the person answered and what the import filled in, each with
  its reason, and what the paid analyses may cost. A line opens the same cards to be changed; what the change of an
  answer changed elsewhere is said. Only "Activate" makes the project active, with the settings the answers gave.
  A project of today stays active and may go through the questions once, filled in with what it has.
  The repositories are real local ones, read by code; no model is called.

  @screen-project-wizard-import @issue-719
  Scenario: A missing Go toolchain keeps the imported project from activating
    Given the app is open with "go" missing from the import machine
    And a local git repository of "a Go project with tests" is ready to import
    When I open the new project import
    And I import the local repository by its address
    And I go on to what the import understood
    And I confirm what the import understood
    And I go on with every answer already marked in the import
    Then the new project import is open on its "summary" screen
    And the import says how to install the missing tool "go" from "go.dev/dl/"
    When I try to activate the project in the import
    Then the import keeps "go-app" inactive because "go" is missing

  # One click on each question when the person agrees; left half way, the project is not active and goes on from there
  @screen-project-wizard-import @issue-607 @smoke
  Scenario: Agreeing with one click on each question leads to "All right?", and only activating makes the project active
    Given the app is open
    And a local git repository is ready to import
    When I open the new project import
    And I import the local repository by its address
    And I go on to what the import understood
    And I confirm what the import understood
    Then the new project import is open on its "changes" screen
    And the import recommends "Alone", already marked, and says why
    When I go on with the answer already marked in the import
    Then the new project import is open on its "test_environment" screen
    When I continue later in the import
    And I open "Projects" in the sidebar
    Then the project "sample-repo" on the Projects screen says its onboarding is not finished and offers Continue
    When I continue the onboarding of the project "sample-repo" from the Projects screen
    Then the new project import is open on its "test_environment" screen
    And the import recommends "No", already marked, and says why
    When I go on with the answer already marked in the import
    And I go on with the answer already marked in the import
    Then the new project import is open on its "ai_merge" screen
    When I go on with the answer already marked in the import
    Then the new project import is open on its "summary" screen
    And every line of the import's "All right?" is filled in, with a reason for what I did not answer and what the analyses may cost
    And the import's line for "the test command" reads "npm test"
    When I activate the project in the import
    Then the new project import is not shown
    And the project page shows the Next steps card
    When I open "Projects" in the sidebar
    Then the project "sample-repo" on the Projects screen does not say its onboarding is not finished

  # The manifest (.craftorio/project.yaml) declares its way of working: it wins over what the history shows
  @screen-project-wizard-import @issue-607
  Scenario Outline: Agreeing with everything on <repository> ends in the settings that fit it
    Given the app is open
    And <repository> is ready to import
    When I open the new project import
    And I import the local repository by its address
    And I go on to what the import understood
    And I confirm what the import understood
    And I go on with every answer already marked in the import
    Then the new project import is open on its "summary" screen
    When I activate the project in the import
    Then the project "<name>" is saved as "<way>", working on "<work>" with "main" in production, and the AI <merge>

    Examples:
      | repository                                                                   | name         | way    | work    | merge              |
      | a local git repository                                                       | sample-repo  | local  | main    | waits for my yes   |
      | a local git repository of "one person with a develop branch"                 | calendar-app | local  | develop | merges by itself   |
      | a local git repository of "a team with a develop branch"                     | web-shop     | remote | develop | waits for my yes   |
      | a local git repository whose manifest declares the "remote" mode for feature and fix | sample-repo | remote | main | waits for my yes |

  @screen-project-wizard-import @issue-607
  Scenario: Changing "alone" to "in a team" on "All right?" says what else it changed, and a project without CI on its pull requests is not asked where the tests run
    Given the app is open
    And a local git repository of "one person with a develop branch" is ready to import
    When I open the new project import
    And I import the local repository by its address
    And I go on to what the import understood
    And I confirm what the import understood
    And I go on with every answer already marked in the import
    And I change the import's line for "alone or in a team" to "In a team"
    Then the import's line for "alone or in a team" reads "In a team"
    And the import's line for "the AI's merge" reads "Changed because now you work in a team."
    And the import shows no line for "where the tests run"

  # "demo-app" is the demo workspace's own project, active since before the questions existed
  @screen-project-wizard-import @issue-607
  Scenario: A project of today stays active and goes through the questions once, filled in with what it has
    Given the app is open
    And the project "demo-app" works in a team on "develop", with "main" in production and the AI merging by itself
    When I open "Projects" in the sidebar
    Then the project "demo-app" on the Projects screen does not say its onboarding is not finished
    When I go through the questions of the project "demo-app" from the Projects screen
    Then the new project import is open on its "changes" screen
    And the import shows "In a team", already marked
    When I go on with every answer already marked in the import
    Then the import's line for "the test environment" reads "develop"
    When I activate the project in the import
    Then the project "demo-app" is saved as "remote", working on "develop" with "main" in production, and the AI merges by itself
    When I open "Projects" in the sidebar
    Then the project "demo-app" on the Projects screen no longer offers the questions
