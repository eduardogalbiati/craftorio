@screen-workflows-repository
Feature: A repository's own default workflow says it awaits the owner's acceptance
  A repository whose .craftorio/ manifest makes its own copy of a workflow the project's default (as this repository
  does with ai-development-remote-hero) cannot run it until the owner accepts it on the Definitions page. The
  wizard's step 3 ("Análise e workflows") shows it not accepted yet with "Review and accept" ("Revisar e aceitar")
  leading to Definitions, and step 4 ("Revisão") says it still needs review (#142); the project page's Next steps show
  "Accept the repository's workflows" ("Aceitar os workflows do repositório") until it is accepted; Start workflow
  ("Iniciar workflow") says the default awaits acceptance, links to Definitions and opens on the project's bundled
  Feature workflow, never on the last workflow another project used; the Backlog's Assign dialog marks the workflow
  awaiting acceptance and does not open on it (#40). The interface is in English here; Portuguese in brackets.

  @issue-40
  Scenario: The Backlog's Assign dialog marks the workflow awaiting acceptance and does not open on it
    Given the app is open
    And the workspace has a project "hero-shop" whose repository declares its own workflow "ai-development-remote-hero" as its default, not accepted yet
    And the backlog of "hero-shop" has the open issue "Export orders as CSV"
    When I open "Backlog" in the sidebar
    And I choose the project "hero-shop" in the header
    And I open the Assign dialog for the backlog issue "Export orders as CSV"
    Then the Assign dialog marks the workflow "ai-development-remote-hero" as awaiting acceptance
    And the Assign dialog does not have the workflow "ai-development-remote-hero" chosen
