Feature: New project import › the reading: the Oracle introduces itself while the project is cloned and read
  Once the project is chosen, the import clones it and reads it with code alone (git and the files, never a model):
  the Oracle introduces itself, and each fact appears as soon as it is read, with where it was seen. The clone's
  progress shows with its terminal. "Continue later" closes the screen while the clone and the reading go on (the
  progress tray follows them), and the project's Continue opens the import again where it was. A clone that cannot
  push says so, offering to switch to SSH when SSH can push.

  # Opened from Projects › New project, the entry the person uses
  @screen-project-wizard-import @issue-606 @smoke
  Scenario: A repository imported by its address opens the reading in the whole window, where the Oracle introduces itself and each fact says where it was seen
    Given the app is open
    And the new project import is turned on
    And a local git repository is ready to import
    When I open "Projects" in the sidebar
    And I choose New project in the Projects screen's header
    Then the new project import is open on its "choose" screen
    And the new project import takes the whole window, not a dialog, with one heading
    When I import the local repository by its address
    Then the new project import is open on its "reading" screen
    And the new project import takes the whole window, not a dialog, with one heading
    And the import's title shows the project "sample-repo"
    And the Oracle introduces itself in the import
    And the import shows the fact "people" seen in "git log"
    And the import shows the fact "baseBranch" seen in "git branch"
    And the import shows the fact "tests" seen in "package.json"
    And the import's reading progress reads "6 of 6"

  @screen-project-wizard-import @issue-606
  Scenario: While the clone runs, the reading shows its progress and its terminal, and no fact yet
    Given the app is open where the clone of an import takes 20 seconds
    And the new project import is turned on
    And a local git repository is ready to import
    When I open the new project import
    And I import the local repository by its address
    Then the new project import is open on its "reading" screen
    And the import shows the clone of "sample-repo" in progress, and no fact yet
    When I open the clone's terminal in the import
    Then the import's clone terminal shows a "git clone" command line

  @screen-project-wizard-import @issue-606
  Scenario: Continue later leaves the clone running in the progress tray, and the project's Continue goes on from the same place
    Given the app is open where the clone of an import takes 30 seconds
    And the new project import is turned on
    And a local git repository is ready to import
    When I open the new project import
    And I import the local repository by its address
    Then the new project import is open on its "reading" screen
    When I continue later in the import
    Then the new project import is not shown
    And the progress tray shows the project "sample-repo" as cloning
    When I open "Projects" in the sidebar
    And I continue the onboarding of the project "sample-repo" from the Projects screen
    Then the new project import is open on its "reading" screen
    And the import's title shows the project "sample-repo"

  @screen-project-wizard-import @issue-606
  Scenario: A clone that cannot push over HTTPS but can over SSH is warned about, and switching to SSH clears the warning
    Given the app is open where git cannot push to the repositories I import over HTTPS but can over SSH
    And the new project import is turned on
    And a local git repository is ready to import
    When I open the new project import
    And I import the local repository by its address
    Then the new project import is open on its "reading" screen
    And the import warns that the clone cannot push and offers to switch to SSH
    When I switch to SSH from the import's push warning
    Then the import no longer warns that the clone cannot push
