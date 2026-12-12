@screen-run-gates
Feature: Runs and gates
  A simulated run of the demo project, started from the Start panel, stops at its human gates.

  # #759: since #630 the default workflow (feature.yaml) validates automatically ("Validation" is
  # Automatic by default), so a run stops at a gate only when "Validated" is chosen
  # #423: a run waiting at a human gate holds no run slot: the Run screen says it waits, out of the
  # queue, and Runs shows the slots in use against the runs waiting. A simulated run never holds a
  # slot (countSimulations is off by default), so 0 working holds; the run at its gate is the 1 waiting.
  # #424: Runs lists that run under "Waiting" (for a person's answer) with a link to its gate, and the
  # sidebar's queue indicator next to the Run item counts it ("1 waiting"; nothing is queued).
  # #503: the Run screen draws its icons with the UI kit's icon set
  @issue-222 @issue-759 @smoke @issue-423 @issue-424 @issue-503
  Scenario: A simulated run starts and reaches a gate
    Given the app is open
    When I open the Start panel
    And I pick "Validated" for "Validation"
    And I start a simulated run with the task "Add a /health endpoint"
    Then the run is running
    And a gate card waits for my approval
    And the run says it is waiting, out of the run queue
    And every icon on the screen comes from the kit
    When I open "Runs" in the sidebar
    Then the run slots show 0 working and 1 waiting
    And the Waiting list of the runs shows "Add a /health endpoint" waiting for a person's answer, with a link to its gate
    And the sidebar's queue indicator reads "1 waiting"
    When I open the gate of "Add a /health endpoint" from the Waiting list
    Then a gate card waits for my approval

  # #438: the Run screen's details show the gate as a full-width band in a fixed shape: what happened as
  # its title, the options in a fixed order (move forward first, the corrective one in the middle, "Stop
  # the run" last), each with its one-line consequence, one Confirm button, Details collapsed, no ✖ / ✔.
  # The "Developer check" gate of a simulated feature run; its recommendation, when it has one, is checked
  # on the seeded test gate of supervisor-gates-124.feature (deterministic). The baseline is created by
  # the developer (npm run test:e2e:update).
  @issue-222 @issue-759 @smoke @issue-438
  Scenario: The gate card shows its summary and its buttons
    Given the app is open
    When I choose the workflow "feature" in the Start panel
    And I pick "Validated" for "Validation"
    And I start a simulated run with the task "Add a /health endpoint"
    Then a gate card waits for my approval
    And the gate card shows its summary and its buttons
    When I switch the run to its details
    Then the gate card says "The developer finished" as its title, then offers these options in this order:
      | Approve         |
      | Ask for changes |
      | Stop the run    |
    And the gate card has one "Confirm" button, its Details collapsed and no ✖ or ✔ in its text
    And the gate card looks like the baseline "gate-card-run-screen.png"

  # #221: one journey for #183 (the Oracle opened from a gate, its chip, its answer that never answers
  # the gate) and #320 (the gate card's Continue line, right after the turns). The simulated Oracle
  # answers with a fixed text and never proposes "Ask for changes" text, so the "Use this text" card
  # has no deterministic E2E path: the journey checks the gate stays pending.
  @issue-183 @issue-320 @issue-714
  Scenario: A human gate's card says what Continue re-reads, opens the Oracle with the gate as context, and asking it never answers the gate
    Given the app is open
    When I open the Start panel
    And I pick "Validated" for "Validation"
    And I start a simulated run with the task "Add a /health endpoint"
    Then a gate card waits for my approval
    And the gate card's Continue line says "Continue"
    And the gate card's Continue line does not say "cold"
    When I click the gate's "Interact with Oracle" button
    Then the Oracle drawer opens
    And the Oracle's automatic analysis appears on the gate card and in the Oracle feed
    And the gate card is still in view with its choices enabled
    And the Oracle's question box shows a context chip naming the gate's run and step
    And the Oracle suggests "What was implemented, in plain words?", "Does it cover every task of the issue?", "What could break?" and "Should I approve or ask for changes?"
    When I ask the Oracle the suggested question "What could break?"
    Then the Oracle shows a simulated answer
    And a gate card waits for my approval
    And the gate card is still in view with its choices enabled
    When I remove the Oracle's context chip
    Then the Oracle's question box has no context chip

  # ---- #288: the chat of a run interrupted at a gate ------------------------------------------------
  # The run "-int00288" is seeded as the app closed it: develop done, then the "Developer check" gate
  # asked for an answer, no summary and no live owner (the app reads it as interrupted).

  # A simulated run of feature goes acceptance tests, red check, Warm Up, Develop, then, with
  # Validation "Validated", stops at its "Developer check" gate (#777)
  @issue-301
  Scenario: A simulated Feature run shows Warm Up right before Develop, run by the mapper
    Given the app is open
    When I choose the workflow "feature" in the Start panel
    And I pick "Validated" for "Validation"
    And I start a simulated run with the task "Add a /health endpoint"
    Then a gate card waits for my approval
    And the run's steps show "Warm Up" right before "Develop"
    And the run's step "Warm Up" is run by the agent "Mapper"
    When I switch the run to its chat
    Then the "run chat steps" shows the step "Warm Up"

  # The run "-wup00301" is seeded finished: its Warm Up failed (the mapper crashed), Develop ran
  # after it, and the run succeeded
  @issue-301
  Scenario: When Warm Up fails, the run goes on to Develop
    Given the app is open
    And the demo project has a finished AI Development run "wup00301" whose Warm Up failed
    When I open "Runs" in the sidebar
    And I search the runs for "wup00301"
    Then the run list row of "wup00301" shows the status "Succeeded" with the id "success"
    When I open the chat of the run "wup00301" from the list
    Then the run chat says that "Warm Up" failed
    And the run chat shows the step "Develop" after the failure of "Warm Up"

  # ---- #304: the affected suite of AI Development (local hero) --------------------------------------
  # The suite step runs with scope affected: the affected test files first, then (when they pass) the
  # whole suite once. The run "-sui00304" is seeded finished: its suite ran test/roadmap.test.js
  # ("imports packages/engine/domains/roadmap/roadmap.js", log logs/suite-1.log), then the whole suite (logs/suite-1-full.log).
  # "The run report" is read here as Analytics › Run (its Suite rounds table).

  @issue-304
  Scenario: The suite step's card shows the affected scope, why each test file ran, and the full run's log
    Given the app is open
    And the demo project has a finished AI Development run "sui00304" whose suite ran the affected tests, then the whole suite
    When I open "Runs" in the sidebar
    And I search the runs for "sui00304"
    And I view the run "sui00304" from the list
    Then the "Suite" step card shows that the affected tests ran
    And the "Suite" step card explains the selection with "imports packages/engine/domains/roadmap/roadmap.js"
    And the "Suite" step card links the log of the whole suite's run

  @issue-304
  Scenario: The run report shows the suite's scope and selection
    Given the app is open
    And the demo project has a finished AI Development run "sui00304" whose suite ran the affected tests, then the whole suite
    When I open "Runs" in the sidebar
    And I search the runs for "sui00304"
    And I open the run "sui00304" in Analytics from the list
    Then the run report's suite round shows that the affected tests ran
    And the run report's suite round explains the selection with "imports packages/engine/domains/roadmap/roadmap.js"

  # ---- #320: how each session's next turn starts (Claude's cache lives 1 hour) ---------------------
  # The runs "-wrm00320" and "-cld00320" are seeded stopped at the "Developer check" gate, their times
  # written relative to now. A seeded run's gate is not live (the app reads it as interrupted, with no
  # gate card), so its agents table is checked in Workflows › Runs; the gate card's Continue line is
  # checked on a live simulated run, whose turns have just ended (no session can be cold yet).

  @issue-368
  Scenario: Pausing a run after the current turn lets the agent finish, then the run stops as Paused and offers Resume
    Given the app is open with slow simulated turns
    When I start a simulated run with the task "Add a /health endpoint"
    And an agent's turn of the run is under way
    And I click "Pause after current step" on the run
    Then the run says it is pausing, waiting for the working agent to finish its turn, with a "Cancel pause" button
    And the run shows where it paused and the next agent's turn
    And the run's status is "Paused" with the id "paused"
    And the run offers Resume
    When I open "Runs" in the sidebar
    And I search the runs for this run
    Then this run's row shows the status "Paused" with the id "paused"

  @issue-368
  Scenario: Cancelling a pause keeps the run going after the current turn
    Given the app is open with slow simulated turns
    When I start a simulated run with the task "Add a /health endpoint"
    And an agent's turn of the run is under way
    And I click "Pause after current step" on the run
    Then the run says it is pausing, waiting for the working agent to finish its turn, with a "Cancel pause" button
    When I click "Cancel pause" on the run
    Then the run no longer says it is pausing
    And the run offers "Pause after current step" again
    And the run goes on past the current turn without pausing

  # ---- #396: a suite red only outside the change ----------------------------------------------------
  # A new owner policy input of Feature (once AI Development, local hero), "Suite red outside the change" (Ask |
  # Continue, default Ask): with Continue, a suite red only outside the change goes to the build without
  # the test_failed gate. A run that reached the build without a green suite records it in its summary
  # and shows a "Not tested green" pill. The run "-red00396" is seeded finished that way (the policy was
  # Continue); the run "-sui00304" (#304) is a green one.

  @issue-71
  Scenario: A run whose gate the supervisor answered says so in its chat
    Given the app is open
    And the demo project has a finished AI Development run "sup00071" whose test gate the supervisor answered with "continue"
    When I open "Runs" in the sidebar
    And I search the runs for "sup00071"
    And I view the run "sup00071" from the list
    And I switch the run to its chat
    Then the run chat says the supervisor answered the gate with "continue"
