Feature: New project import › what I understood: every line can be corrected, and the screens go on without AI
  When everything needed is read, "What I understood" lists what the import learned, each line with "Correct".
  A correction stays when the person leaves the import and comes back. A repository with its own workflows offers
  to accept them right there. Without an AI on the machine, or when the AI's analysis fails, the screens go on with
  what code read and say so plainly: no line waits for the AI.

  @screen-project-wizard-import @issue-606
  Scenario: A corrected line keeps the correction after leaving the import and coming back
    Given the app is open
    And a local git repository is ready to import
    When I open the new project import
    And I import the local repository by its address
    And I go on to what the import understood
    And I correct the understood line "baseBranch" to "develop"
    Then the understood line "baseBranch" reads "develop", marked as corrected
    When I continue later in the import
    And I open "Projects" in the sidebar
    And I continue the onboarding of the project "sample-repo" from the Projects screen
    Then the new project import is open on its "understood" screen
    And the understood line "baseBranch" reads "develop", marked as corrected

  @screen-project-wizard-import @issue-606
  Scenario: A repository with its own workflows offers to accept them in what the import understood
    Given the app is open
    And a local git repository whose manifest declares its own workflows "shop-feature" and "shop-fix" is ready to import
    When I open the new project import
    And I import the local repository by its address
    And I go on to what the import understood
    Then the import's understood workflows line offers to accept the repository's workflows "shop-feature" and "shop-fix"

  @screen-project-wizard-import @issue-606 @issue-607
  Scenario Outline: With <no AI>, the import goes on with what code read, says so plainly, and still recommends and answers
    Given <the app>
    And a local git repository is ready to import
    When I open the new project import
    And I import the local repository by its address
    Then the import shows the fact "people" seen in "git log"
    When I go on to what the import understood
    Then the import says plainly that the AI did not help, and no line waits for it
    When I confirm what the import understood
    Then the new project import is open on its "changes" screen
    And the import recommends "Alone", already marked, and says why
    And the import's Oracle answers the ready question "What is a pull request?" with "a request to merge"

    Examples:
      | no AI                     | the app                                                     |
      | no AI CLI on the machine  | the app is open on a machine with no AI CLI                 |
      | the AI's analysis failing | the app is open where the "ways of working" analysis fails |
