@screen-settings-execution
Feature: Settings › Execution: memory guard, concurrent runs and the base check
  Settings save as soon as a choice is made, and the choice survives a reload.

  # Settings › Execution has a "Memory guard" group under "Concurrent runs" (#276). Since #129 the guard is
  # off by default (DEFAULT_SETTINGS.memoryGuard.enabled false), in the demo seed's settings.json and in a
  # workspace that never saved it; its limit and floor (25% and 10%) show only while it is on.
  @issue-129 @issue-276
  Scenario: The memory guard is off, its limit and floor hidden; turned on it gives its limit in GB, refuses a limit out of range and keeps a new one after a reload
    Given the app is open
    When I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then the memory guard is off
    And the memory guard's limit and floor are hidden
    When I turn the memory guard on
    Then the memory guard is on
    And the memory guard's limit is 25
    And the memory guard's floor is 10
    And the memory guard's hint gives its limit in GB for this machine
    When I set the memory guard's limit to 95
    Then the memory guard's limit field shows an error
    When I reload the app
    And I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then the memory guard's limit is 25
    When I set the memory guard's limit to 30
    And I reload the app
    And I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then the memory guard's limit is 30

  # #405: Settings › Execution's red-base choice (data-testid="base-check-on-red"), setting baseCheck.onRed;
  # #85 changed the default from "Issue + fix item" to "Off". The demo seed writes every default into
  # settings.json, so the scenario takes baseCheck and memoryGuard out first. The help
  # (data-testid="base-check-help") says it is off by default and what turning it on does.
  @issue-129 @issue-405 @issue-85
  Scenario: A workspace that never saved the base check nor the memory guard shows the base check Off with its help, and the memory guard turned on shows 25% and 10% and stays on
    Given the app is open
    And the workspace never saved its "memory guard setting"
    And the workspace never saved its "base check setting"
    When I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then the red-base choice offers "Off", "Issue only" and "Issue + fix item", with "Off" selected
    And the base check help mentions "off by default"
    And the base check help mentions "issue"
    And the base check help mentions "Fix the base"
    And the memory guard is off
    When I turn the memory guard on
    Then the memory guard's limit is 25
    And the memory guard's floor is 10
    When I reload the app
    And I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then the memory guard is on

  # Settings › Execution › Concurrent runs shows this machine's profile (#367); the CI machine varies,
  # so the scenario checks the line's shape, never its numbers. #356: a new workspace allows several
  # workflows, and in auto with them on "Use these values" has nothing left to change (hidden); it
  # shows once they are turned off, and turns them back on with the machine's maximum
  @issue-367 @issue-356
  Scenario: Concurrent runs sizes the runs and test workers from this machine, "Use these values" fills the maximum, and a manual maximum wins until I go back to auto
    Given the app is open
    When I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then Concurrent runs shows this machine's threads and memory, with the runs and test workers it allows
    And the machine profile is in auto state
    And the machine profile does not offer "back to auto"
    When I set the maximum concurrent runs to 9
    Then the machine profile is in manual state
    And the machine profile offers "back to auto"
    When I reload the app
    And I open "Settings" in the sidebar
    And I open the "Execution" settings tab
    Then the maximum concurrent runs is 9
    And the machine profile is in manual state
    When I go back to auto in the machine profile
    Then the machine profile is in auto state
    And the machine profile does not offer "back to auto"
    And the machine profile does not offer "Use these values"
    When I turn off the "Allow several workflows at the same time" switch
    Then the machine profile offers "Use these values"
    When I use the machine profile's values
    Then the "Allow several workflows at the same time" switch is turned on
    And the maximum concurrent runs is the machine profile's runs at once
