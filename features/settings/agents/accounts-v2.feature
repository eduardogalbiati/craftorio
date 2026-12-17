@screen-settings-agents
Feature: Agents and accounts, every account of every provider in one list
  With Accounts v2 on, Settings › Agents & CLIs becomes Agents and accounts. Its first tab lists the
  accounts of every provider together, each with its state in words, and says how many can work now.
  The other tabs hold the tools, the fallbacks and the model limits.

  # Simulated data only: the accounts are written into the scratch workspace in the order of the table,
  # with the opposite order as the owner's priority, so a list sorted by priority fails.
  @issue-919
  Scenario: The owner sees every account in one list, whose order a pause does not change, and keeps the chosen interval
    Given the app is open with Accounts v2 on and these accounts, the last one first in priority:
      | account      | provider | type         | situation               |
      | Work         | claude   | subscription | signed in               |
      | Codex team   | codex    | subscription | at its usage limit      |
      | Claude API   | claude   | api          | above its minimum       |
      | Grok         | grok     | subscription | signed in               |
      | Personal     | claude   | subscription | paused                  |
      | Codex home   | codex    | subscription | signed in               |
      | Codex API    | codex    | api          | below its minimum       |
      | Codex client | codex    | subscription | signed out              |
    When I open "Settings" in the sidebar
    And I open the "Agents and accounts" settings tab
    Then Agents and accounts has the tabs "Accounts, Tools, Fallbacks, Model limits", with "Accounts" open
    And the accounts list says "4 of 8 available"
    And the accounts list reads, top to bottom:
      | account      | state             |
      | Work         | Connected         |
      | Codex team   | Limit reached     |
      | Claude API   | Connected         |
      | Grok         | Connected         |
      | Personal     | Paused            |
      | Codex home   | Connected         |
      | Codex API    | Protected balance |
      | Codex client | Session expired   |
    # paused by the service, as another window would: the open page follows it
    When the service pauses the account "Codex home"
    Then the accounts list says "3 of 8 available"
    When I open "Home" in the sidebar
    And I open "Settings" in the sidebar
    And I open the "Agents and accounts" settings tab
    Then the accounts list reads, top to bottom:
      | account      | state             |
      | Work         | Connected         |
      | Codex team   | Limit reached     |
      | Claude API   | Connected         |
      | Grok         | Connected         |
      | Personal     | Paused            |
      | Codex home   | Paused            |
      | Codex API    | Protected balance |
      | Codex client | Session expired   |
    When I choose "2 hours" as the interval between attempts
    Then the workspace keeps an interval of 120 minutes between attempts
    When I open the "Fallbacks" tab of Agents and accounts
    And I save the Agents & CLIs settings
    Then Agents and accounts says "Saved: the next runs use them."
    And the workspace keeps an interval of 120 minutes between attempts

  # The terminal is simulated: no CLI starts and nobody signs in, so the new account is still signed out
  # once the terminal closes. What is typed there belongs to the provider: the app saves none of it.
  @issue-920
  Scenario: The owner adds a subscription, types a key in the sign-in terminal only, and can sign in again after closing it
    Given the app is open with Accounts v2 on and these accounts, the last one first in priority:
      | account | provider | type         | situation |
      | Work    | claude   | subscription | signed in |
    When I open "Settings" in the sidebar
    And I open the "Agents and accounts" settings tab
    And I add the "codex" subscription "Codex client" and sign in
    Then the terminal shows "codex login"
    And the sign-in notice names "Codex client" and says to close the terminal
    When I type a test key in the terminal and close it
    Then the sign-in of "Codex client" is over, and its row offers "Sign in"
    And the accounts list reads, top to bottom:
      | account      | state           |
      | Work         | Connected       |
      | Codex client | Session expired |
    And the accounts list says "1 of 2 available"
    And the workspace and its runs keep the account "Codex client" and no test key
