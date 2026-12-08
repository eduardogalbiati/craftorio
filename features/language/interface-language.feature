@screen-language
Feature: Every screen in the interface language
  Settings › General › Language › Interface (#329) chooses the language of the app's screens. With
  #330 every screen and shared piece (Backlog, Runs and its run list, status badges, …) follows it,
  not only the sidebar and Settings, and a change re-renders what is open, without a restart.
  Journeys (#220): each tour opens the app once, chooses Português (Brasil) once and visits the screens
  of one front, making the checks of the scenarios it merged in turn. The Portuguese-text checks that need
  no walk moved to apps/desktop/test/i18n-ptbr-220.test.js.

  # The steps name a label by its English text and read its expected text in the chosen language
  # from the app's catalogs (packages/shared/i18n/en.json and pt-BR.json), so they do not depend on the
  # Portuguese wording. Portuguese sidebar entries already in the catalog: Settings → "Configurações",
  # Runs → "Execuções"; Backlog stays "Backlog". Assumes the demo workspace's failed run "-old00233"
  # (fronts/build/features/workflow-runs.feature).

  # Shell tour. #444: the suite pins the app it starts to English (features/support/app.js), whatever the
  # computer's language; "the page is shown in" reads the html lang attribute the renderer sets
  # (packages/ui-kit/interface-language.js), "the browser's language" is navigator.language. #24: the
  # header's usage counter names the product, Craftorio, in both languages (its tooltip, "<name> usage in
  # <month>: …"). #23 / #69: Settings › Execution › Concurrent runs' line sized from this machine's threads
  # and memory ("This machine: 20 threads, 32 GB → up to 5 runs at once, …") reads in Portuguese.
  @issue-444 @issue-24 @issue-23 @issue-69
  Scenario: The app opens in English, then in Português (Brasil) the header and Settings › Execution read in Portuguese
    Given the app is open
    Then the browser's language is "en-US"
    And the page is shown in "English"
    And the sidebar offers "Settings"
    When I hover over the usage counter in the header
    Then the usage counter's tooltip says "Craftorio usage"
    And the usage counter's tooltip does not say "Orchestrator"
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    Then the "Interface" language is "English"
    When I choose "Português (Brasil)" as the "Interface" language
    And I hover over the usage counter in the header
    Then the usage counter's tooltip says "Uso Craftorio"
    And the usage counter's tooltip does not say "Orquestrador"
    And the usage counter's tooltip does not say "orquestrador"
    When I open the "Execução" settings tab
    Then the line about this machine reads in "Português (Brasil)"

  # Backlog and Runs tour (#330), then back to English without a restart. #110: while no Issues language
  # was chosen (the demo workspace saves none), the Issues select shows the interface's language and
  # follows a change of it (a default, not a value written when the interface changed). Back in English,
  # readable step names (#245, #362): the demo run "-run00016" is in code review, its run list strip names
  # the step by its display name, the id only in the tooltip; moved on to "acceptance_tests" (a step in
  # none of its workflow's groups), its roadmap card names the step by the readable fallback (the page reloads
  # so the renderer reads the run's events again; the step is shown in the item's open row, 2026-11-27,
  # the id in the tooltip of its Progress meter, #236).
  # #404: the Backlog's tabs read "Issues · N" and "Epics · N", written alike in both catalogs (the step checks the
  # catalogs' text with its count; the buttons before it prove the Backlog shows no English label).
  @issue-330 @issue-110 @issue-245 @issue-362
  Scenario: In Português (Brasil) the Backlog and the run list show no English label, and switching back to English restores them
    Given the app is open
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    Then the "Issues" language resolves to "Português (Brasil)"
    When I open "Backlog" in the sidebar
    Then the Backlog screen is shown
    And the screen's "Sync, New issue…, List, Kanban, Labels" buttons read in "Português (Brasil)"
    And the screen's "Issues, Epics" tabs read in "Português (Brasil)"
    When I open "Execuções" in the sidebar
    Then the screen's "Definitions, Runs, Pipelines" tabs read in "Português (Brasil)"
    And the screen's "All, Running, Success, Failed" buttons read in "Português (Brasil)"
    And the run list row of "old00233" shows the status "Failed" in "Português (Brasil)"
    When I open "Configurações" in the sidebar
    And I choose "English" as the "Interface" language
    Then the "Issues" language resolves to "English"
    When I open "Backlog" in the sidebar
    Then the screen's "Sync, New issue…" buttons read in "English"
    And the screen's "Issues, Epics" tabs read in "English"
    When I open "Runs" in the sidebar
    And I search the runs for "run00016"
    Then the "run list progress" shows the step "Code review"
    And no visible text in the "run list progress" shows a snake_case step id
    And the "run list progress" tooltip contains "code_review"
    When the running demo run "run00016" has moved on to the step "acceptance_tests"
    And I reload the app
    And I open "Backlog" in the sidebar
    And I open the Roadmap
    And I open the roadmap row of "Keyboard focus is lost after closing a dialog"
    Then the "roadmap progress" shows the step "Acceptance tests"
    And no visible text in the "roadmap progress" shows a snake_case step id
    And the "roadmap progress" tooltip contains "acceptance_tests"

  # Product Owner tour. #423: the agent chats' live turn (packages/ui-kit/live-turn.js) follows the
  # interface language. Slow simulated turns (#368) keep the simulated Product Owner's turn live (thinking,
  # then three steps of about 2.5 s) while its activity line, step count and Stop button are read; the
  # expected texts are the catalogs' live_turn.* entries (features/steps/interface-language.steps.js). The
  # Product Owner's button and drawer keep the name "Product Owner" in Portuguese. #70: the demo roadmap is
  # paused; Resume with Simulated off asks first (the app under test refuses real runs, and the scenario
  # cancels the question).
  @issue-423 @issue-70
  Scenario: The Product Owner's live turn reads in English, then in Português (Brasil), and resuming the roadmap warns in Portuguese
    Given the app is open with slow simulated turns
    When I open "Backlog" in the sidebar
    And I open the Product Owner
    And I ask the Product Owner "Which issues should go first?"
    Then the Product Owner's live turn shows its activity line in "English"
    And the Product Owner's live turn shows its step count in "English"
    And the Product Owner's live turn offers its Stop button in "English"
    When I close the Product Owner
    And I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    And I open "Backlog" in the sidebar
    And I open the Product Owner
    And I ask the Product Owner "Quais issues devem ir primeiro?"
    Then the Product Owner's live turn shows its activity line in "Português (Brasil)"
    And the Product Owner's live turn shows its step count in "Português (Brasil)"
    And the Product Owner's live turn offers its Stop button in "Português (Brasil)"
    When I close the Product Owner
    And I open the Roadmap
    And I press Resume on the roadmap with Simulated off, in the interface language
    Then the confirm dialog warns that real runs spend money, in Portuguese
    And the confirm dialog offers "Retomar" and "Cancelar"
    And the confirm dialog shows none of these English texts:
      | Resume the roadmap               |
      | Runs in progress keep going      |
      | the next planned items           |
      | they use your CLI subscriptions  |
      | cost money                       |
      | Human gates still wait for you   |
      | Resume                           |

  # Run tour. The run is simulated and started in English (the Start panel's steps read English labels);
  # "Validated" stops it at a gate, so it is still in progress when the language is switched. #83: the
  # sidebar's runs in progress list a run waiting at a gate as "Waiting for you · <step>" (packages/ui-kit/
  # app.js renderNavRuns). #121: changing the workspace while a run is in progress is refused before the
  # folder picker opens; the message is Settings › General's data-testid="workspace-folder-error"
  # (role="alert"). #41: the Run screen names its steps ("Red check (TDD)"), its status ("Active"), its
  # agents ("Test writer") and its input chips ("Mode: Local", "Validation: …").
  # Journey (#220): the window is at its minimum size from the start, so the gate card is checked there in
  # English first (#443, was "A gate card keeps its text and buttons inside it at the minimum window size",
  # @quarantine), then the run's chat names its steps readably with the step ids in their tooltips (#245, was
  # "The run chat's step tags name the steps readably, the step ids in their tooltips", @quarantine). The run
  # goes back to its Details tab before Settings: the tab is remembered (craftorio.runView), and #41's check
  # reads the Details screen it was written for.
  @issue-83 @issue-121 @issue-41 @issue-443 @issue-245
  Scenario: In Português (Brasil) a run waiting at a gate reads in Portuguese in the sidebar, in Settings' refusal and on its Run screen
    Given the app is open in "English" at its minimum window size
    And an empty folder
    When I open the Start panel
    And I pick "Validated" for "Validation"
    And I start a simulated run with the task "Add a /health endpoint that reports the database, the queue, the cache and the mail relay, each with its latency and last error"
    Then a gate card waits for my approval
    And no text in the gate card passes its edge
    When I switch the run to its chat
    Then the "run chat steps" shows the step "Develop"
    And no visible text in the "run chat steps" shows a snake_case step id
    And the "run chat steps" tooltip contains "develop"
    When I switch the run to its details
    And I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    Then the run waiting at a gate in the sidebar reads "Aguardando você" and the step it waits at
    And the run waiting at a gate in the sidebar shows none of these English texts:
      | Waiting for you |
    When I change the workspace folder to the empty folder
    Then Settings shows a workspace folder message with none of these English texts:
      | Cannot change the workspace |
      | workflows are running       |
    And the workspace folder shown is still the demo workspace
    When I go back to the run waiting at a gate from the sidebar
    Then the open screen shows none of these English texts:
      | Red check (TDD)        |
      | Active                 |
      | Test writer            |
      | Mode: Local            |
      | Validation: Automatic  |
      | Validation: Validated  |

  # Start panel tour: the Issue workflow (#28: its description, its stations Analyze › Write › Review ›
  # File, its inputs' help, its Mode pills and the chain picker's "Quando terminar" options), the Refactor
  # workflow (#83: its description and its stations; "Refactor" itself may keep its name in the Workflow
  # select) and the Security workflow (#165: its inputs, their descriptions and its stations; inputs the
  # panel folds or hides count only when shown).
  @issue-28 @issue-83 @issue-165
  Scenario: In Português (Brasil) the Start panel on the Issue, Refactor and Security workflows shows no English
    Given the app is open
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    And I open "Projetos" in the sidebar
    And I click "Iniciar workflow" on the demo project's page
    And I choose the workflow "issue" in the Start panel
    Then the Start panel shows the "Quando terminar" list
    And the Start panel shows none of these English texts:
      | Turns a request in a few words into a triaged |
      | Analyze                                       |
      | Write                                         |
      | Review                                        |
      | File                                          |
      | The problem or the idea, in a few words       |
      | Automatic                                     |
      | Validated                                     |
      | Nothing                                       |
      | Start a workflow with it                      |
      | Ask the Product Owner to place it in the roadmap |
      | Plan the issues (Roadmap)                     |
    When I choose the workflow "refactor" in the Start panel
    Then the Start panel shows the "Quando terminar" list
    And the Start panel shows none of these English texts:
      | One refactor, done safely, in any language                 |
      | the test writer pins the target's current behaviour first  |
      | the developer changes structure only                       |
      | No push, no PR                                             |
      | Pin the behaviour                                          |
      | Green check (pinned)                                       |
      | Rule checks                                                |
      | Run suite                                                  |
      | Review (same behaviour, simpler?)                          |
      | Merge blocked                                              |
    When I choose the workflow "security" in the Start panel
    Then the Start panel opens on the workflow "security"
    And the Start panel shows none of these English texts:
      | Fixed version                                       |
      | Major upgrade                                       |
      | Advisory ids                                        |
      | Dependency model                                    |
      | The first version that fixes it                     |
      | The vulnerable or malicious package                 |
      | Only a major upgrade fixes it                       |
      | What the finding is: each kind takes its own branch |
      | Confirm the finding                                 |
      | Upgrade the dependency                              |
      | Try the major upgrade                               |
      | Final check                                         |

  # Analyser tour. #165: a Security run waiting at its major upgrade gate (a dependency finding of next
  # that only the major 15.5.28 fixes, its major tests recorded failing), started once the interface is in
  # Portuguese: the gate's message, choices and help, then the run's steps ("Show all steps" shows the ones
  # that did not run). The Portuguese wording is the developer's: the checks are that the English is gone
  # and the values stay. #121: the window is made to have no WebGL whatever the machine (no @webgl), so the
  # project City shows its warning (data-testid="project-city-message") instead of the drawn city.
  @issue-165 @issue-121
  Scenario: In Português (Brasil) a Security run's gate and steps, then the project City without WebGL, read in Portuguese
    Given the app is open
    And the workspace has a git project "billing-service" with a JavaScript and a Python file and a city plan
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    And a simulated Security run of the package "next" that only a major upgrade to "15.5.28" fixes is open
    Then the Security run waits at its major upgrade gate
    And the major upgrade gate names the package "next" and the version "15.5.28"
    And the major upgrade gate offers its two choices with their help, not in English
    And the major upgrade gate shows none of these English texts:
      | Only a major upgrade of                                        |
      | fixes the finding                                              |
      | The run tried it on branch                                     |
      | Changelog (breaking changes)                                   |
      | Tests on that branch                                           |
      | Take the major upgrade                                         |
      | Accept the risk                                                |
      | The upgrade becomes the fix                                    |
      | Nothing lands; the finding is marked accepted with your reason |
    When I show all the run's steps
    Then the run's steps show none of these English texts:
      | Confirm the finding           |
      | Upgrade the dependency        |
      | Try the major upgrade         |
      | Major upgrade tests           |
      | Fix the code finding          |
      | Remove the secret             |
      | Remove the malicious package  |
      | Final check                   |
      | Still reported                |
      | Not provable here             |
    When this window cannot use WebGL
    And I open "Projetos" in the sidebar
    And I open the project "billing-service" from the Projects screen
    And I open the "Cidade" project tab
    Then the City tab says the city cannot be drawn in this window
    And the open screen shows none of these English texts:
      | is not available in this window |
      | the city cannot be drawn        |

  # Plan tour. #28: an idea captured in the Caixa de entrada is a card of kind "idea" aged "now"; accepted,
  # it goes to the Descoberta board's first column (columns "Triage", "Shape", "Define", "Ready", filters
  # "All tags" / "All authors", the Shape column's "Automação: Ask me"). #36: the board's description names
  # the columns' path. #70: a card's clarity rubric, its gaps, Grill me's questions and its history ("Moved
  # to Modelagem"); that card is created once the interface is in Portuguese (its gaps are written by the app).
  @issue-28 @issue-36 @issue-70
  Scenario: In Português (Brasil) the Caixa de entrada, the Descoberta board and a card's interview show no English
    Given the app is open
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    And I open "Caixa de entrada" in the sidebar
    And I capture the idea "Exportar pedidos em CSV" with the text "Os clientes querem baixar os pedidos"
    Then the open screen's title is "Caixa de entrada"
    And the open screen shows none of these English texts:
      | Inbox    |
      | idea     |
      | now      |
      | just now |
    When I open the Inbox card "Exportar pedidos em CSV"
    And I accept the opened card
    And the idea "Exportar clientes em CSV" was captured on the Discovery board and moved to "Shape"
    And I open "Descoberta" in the sidebar
    Then the open screen's title is "Descoberta"
    And the open screen shows none of these English texts:
      | Discovery                       |
      | All tags                        |
      | All authors                     |
      | Triage                          |
      | Shape                           |
      | Define                          |
      | Ready                           |
      | Automação: Ask me               |
      | now                             |
      | idea                            |
      | Triage → Shape → Define → Ready |
    When I open the Discovery card "Exportar clientes em CSV"
    And I start the interview from the card's panel
    Then the card's panel lists missing points, asks a question and shows a version of its history
    And the card's panel shows none of these English texts:
      | Clarity rubric                                   |
      | Problem: what is wrong or missing today          |
      | what is wrong or missing today, and for whom     |
      | Problem: What is wrong or missing today          |
      | What is wrong or missing today, and who feels it |
      | what is true when this is done                   |
      | nothing verifiable says when it is done          |
      | Moved to Modelagem                               |
      | Moved to Shape                                   |

  # Build tour. #41: a Roadmap card waiting at the pull request's review gate shows "Waiting for you", and
  # a stacked stage's item its "Parent branch" (roadmap-stack-on-waiting-stage-807's seed: a real run on
  # disk, owned by another app, nothing starts). #36 / #41: the Assign dialog opens on the project's default
  # workflow (Feature); its inputs' labels and options come from workflows/feature.yaml. The Roadmap comes
  # first: the Assign dialog stays open at the end.
  @issue-41 @issue-36
  Scenario: In Português (Brasil) a waiting Roadmap card and the Assign dialog's settings show no English
    Given the app is open
    And the backlog has the open issues "Exportar pedidos em CSV" and "Tema escuro"
    And the roadmap's stage "Atrás de um PR" waits for the merge of the pull request #341 of "Item atrás de um PR", made in "Remote" mode on the branch "feat/3970-atras-de-um-pr", before the stage of "Item do próximo estágio"
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Interface" language
    And I open "Backlog" in the sidebar
    And I open the Roadmap
    Then the roadmap card "Item atrás de um PR" shows none of these English texts:
      | Waiting for you |
      | Parent branch   |
    And the roadmap card "Item do próximo estágio" shows none of these English texts:
      | Waiting for you |
      | Parent branch   |
    When I open the Assign dialog for the backlog issue "Exportar pedidos em CSV"
    Then the Assign dialog has the "Feature" workflow chosen
    And the Assign dialog shows these texts:
      | Branch base      |
      | Modo             |
      | Testes unitários |
      | Testes E2E       |
      | Escrever e rodar |
    And the Assign dialog shows none of these English texts:
      | Language                           |
      | Base branch                        |
      | Mode                               |
      | Validation                         |
      | Unit tests                         |
      | E2E tests                          |
      | Write and run                      |
      | Off                                |
      | Automatic                          |
      | Validated                          |
      | Test order                         |
      | Review                             |
      | Retrospective after                |
      | Folder of a frozen mockup version  |
      | Parent branch                      |
      | Developer effort                   |
      | Default                            |
      | Low                                |
      | Medium                             |
      | High                               |
      | Extra high                         |

  # #444 on a served UI: the suite pins the browser windows to English (features/support/browser-main.js),
  # whatever the computer's language. "The page is shown in" reads the page's html lang attribute
  # (apps/desktop/renderer/connection/connection.js); "the browser's language" is navigator.language.
  @issue-444
  Scenario: The browser on a served UI opens in English whatever the computer's language
    Given the engine is served on this machine
    When I open the served UI in the browser
    Then the browser's language is "en-US"
    And the page is shown in "English"
