Feature: New project import › choosing the project: a GitHub repository, any git address, a folder, or nothing
  With "New project import" turned on in Settings (shown in Developer mode only), every entry of today's project
  wizard opens the new import instead: a screen that takes the whole window, not a dialog. Its first screen
  chooses the project: the account's GitHub repositories first (a filter, a pasted address keeps only that
  repository, one already in Craftorio shown but not chosen), the link of any git repository, a folder on this
  computer (it says whether the folder has git, has none, or does not exist), or an empty project. What goes wrong
  is said in the person's language, with a way to fix it. Everything can be done with the keyboard alone.
  GitHub's answers, the push permission and the access check come from the simulation's E2E hooks (no network).

  # Without Developer mode the switch is not offered and does nothing: today's wizard opens as before
  @screen-project-wizard-import @issue-606
  Scenario: Without Developer mode, the new project import stays off and today's wizard opens
    Given the app is open on a workspace that never turned on Simulation mode nor Developer mode
    And the new project import is turned on
    When I open the project wizard
    Then the project wizard is open on its first step
    And the new project import is not shown

  # @serial: the paste goes through the machine's clipboard, shared with every other scenario running at once.
  # The workspace's project "Notes" was imported from https://github.com/example/notes-606.
  @screen-project-wizard-import @issue-606 @serial
  Scenario: The GitHub repositories are filtered by name or by a pasted address, and one already in Craftorio is shown but cannot be chosen
    Given the app is open where my GitHub account has the repositories:
      | repository            | updated    |
      | e2e-owner/shop-api    | 2026-11-19 |
      | e2e-owner/field-notes | 2026-11-18 |
      | acme-labs/billing     | 2026-11-16 |
      | example/notes-606     | 2026-11-15 |
      | e2e-owner/legacy-shop | 2026-11-13 |
    And the workspace has a project "Notes" imported into the folder "repos/notes-606"
    And the new project import is turned on
    When I open the new project import
    And I filter my repositories by "NOTES" in the import
    Then the import's repository list shows, in order:
      | e2e-owner/field-notes |
      | example/notes-606     |
    And the import shows the repository "example/notes-606" as already in Craftorio, and it cannot be chosen
    When I paste "https://github.com/e2e-owner/legacy-shop" in the import's repository filter
    Then the import's repository list shows, in order:
      | e2e-owner/legacy-shop |
    When I paste "git@github.com:acme-labs/billing.git" in the import's repository filter
    Then the import's repository list shows, in order:
      | acme-labs/billing |

  @screen-project-wizard-import @issue-606
  Scenario Outline: A folder on this computer says what it holds before going on: <what>
    Given the app is open
    And the new project import is turned on
    And <folder> is ready to import
    When I open the new project import
    And I choose to use a folder on this computer in the import
    And I type the local folder's path in the import
    Then the import's folder state is "<state>", said in a sentence
    And the import <may> me go on from the folder
    When I go back in the import
    Then the new project import is open on its "choose" screen

    Examples:
      | what                         | folder                                       | state   | may          |
      | a git repository             | a local git repository                       | git     | lets         |
      | a folder without git         | a local folder that is not a git repository  | no-git  | lets         |
      | a folder that does not exist | a local folder that does not exist           | missing | does not let |

  # "demo-app" is the demo workspace's own project
  @screen-project-wizard-import @issue-606
  Scenario: A new project from nothing says next to the name when the name is taken, and a free name creates it
    Given the app is open
    And the new project import is turned on
    When I open the new project import
    And I choose to start an empty project in the import
    And I name the project "demo-app" in the import
    Then the import says next to the name that it is already taken
    When I name the project "notes-606" in the import
    Then the import no longer says next to the name that it is already taken
    When I create the empty project in the import
    Then the import's title shows the project "notes-606"

  @screen-project-wizard-import @issue-606
  Scenario Outline: A repository that <answer> is said in the person's language, and the address can be edited
    Given the app is open where GitHub says the repository I import <answer>
    And the new project import is turned on, in "Português (Brasil)"
    When I open the new project import
    And I import the repository "https://github.com/e2e-owner/missing-606" by its address
    Then the import says in "Português (Brasil)" why the repository could not be read, and lets me edit the address
    And the new project import is open on its "choose" screen

    Examples:
      | answer                                    |
      | does not exist                            |
      | is private and I have no access to it     |

  @screen-project-wizard-import @issue-606
  Scenario: A repository I cannot push to offers a fork or working locally, and working locally goes on to the reading
    Given the app is open where I can't push to the repositories I import
    And a local git repository is ready to import
    And the new project import is turned on
    When I open the new project import
    And I import the local repository by its address
    Then the import offers to create a fork or to work locally
    When I choose "Work locally" in the import's fork offer
    Then the new project import is open on its "reading" screen

  # Keyboard only: Tab to the filter, the name typed, on to the repository and Enter; Escape does not discard it
  @screen-project-wizard-import @issue-606
  Scenario: A repository is chosen with the keyboard alone, and Escape does not discard the import
    Given the app is open where my GitHub account has the repositories:
      | repository            | updated    |
      | e2e-owner/shop-api    | 2026-11-19 |
      | e2e-owner/legacy-shop | 2026-11-13 |
    And the new project import is turned on
    When I open the new project import
    And I choose the repository "e2e-owner/legacy-shop" with the keyboard only in the import
    Then the new project import is open on its "reading" screen
    And the import's title shows the project "legacy-shop"
    When I press Escape in the import
    Then the new project import is open on its "reading" screen
