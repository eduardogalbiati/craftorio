---
"@craftorio/engine": minor
"@craftorio/shared": patch
---

The pull request's text is written for the team (#612): the agent gives its parts as data and the engine writes the body to a file, with headings, lists and line breaks as written, in the project's language (the saved setting, else the language of its README and recent commits), filling the repository's own template when it has one, closing each issue of the run ("Closes #3", or "Refs #3" when the issue stays open), with no word of Craftorio's but one quiet last line, and the cost only when the project turns it on (`pr_footer: { cost: true }`). Pull request bodies, issue bodies and issue labels are saved through the platform's REST API (`gh api`), so an older `gh` whose `gh pr edit` / `gh issue edit` fails on "Projects (classic)" works too; a link that could not be made is said at the end of the run.
