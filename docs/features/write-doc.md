---
order: 300
---

<!-- section:workflows -->
## Write doc (`workflows/write-doc.yaml`)

Plan & Design. One run per stage document of a work item (`docs/work/<item>/intent.md`, `spec.md`
or `plan.md`, with its pt-BR translation next to it), started from the **New item** composer at
the top of the **Documents** screen (#319): the idea, a suggested title with its dated folder, where
to start (Intent, Spec or Plan), a reference screen and several writers (AI Arena), with the time and
cost estimate. While the writer works the composer shows the run's four steps and Stop; when the document is ready, you can read it, select a passage to ask for a change, answer outstanding product questions and sign off.

Where the documents live (#259): by default in the project's own repository, `docs/work/`. A project's
Settings › **Documents live in** can name another project instead, a documents repository such as
Craftorio's `craftorio-docs`, with its folder (`intents`). The Documents screen then lists, edits and
accepts there. A write-doc run takes its worktree and its `write-doc/<item>-<doc>-<run>` branch from that
repository and merges into its default branch at the accept. The writer and the reviewer still read the
project, and the accepted plan's issues are still filed in the project's repository. The run gets
`docs_repo`, `docs_folder` and `docs_branch` from the project when it starts; without the setting they
are empty and `docs/work`, as before.
The document is written in the language the project declares (`.craftorio/project.yaml` `language:`), and every prompt of the run (the writer's, the reviewer's, the `[Language]` line and the JSON instruction) says that same language (#795), even when the documents live in another repository.

Publishing (#652, #290): with **Commit and push automatically** on (Project Settings › Documents), every
act of the Documents screen is one commit pushed at once, and a run's record pushes the documents
repository (`push_docs`); never a force push. It is **on by default** for documents in a separate
repository that has an `origin` remote (#799); off by default in the product's own repository (unless the
manifest's `docs.push: true` turns it on for the team), and never for local-only documents. Your own
choice in Project Settings wins: turned off, the acts are committed on this computer only, and the
Documents screen says how many changes are not pushed ("N changes saved on this computer only"), with a
link to Project Settings › Documents, until you turn it on or push the documents repository yourself.
Before anything is pushed, a content check refuses a personal path (`/home/<user>/`, `C:\Users\<user>\`) or a token-shaped string, in the files as they will
be published **and in every commit sent** (#796): a line one act added and a later act removed would
still be in the remote's history. The act then stays **Not published** with the file, the line and the
commit that added it. Once the line is gone from the document, the next publish or sync sends the
waiting acts as **one commit** (`docs: N changes (squashed)`) built from the document as it is now; the
original commits stay on this computer under `refs/craftorio/docs-backup/<time>`, never pushed. A run's
`push_docs` never rewrites the base: it stays blocked and says to remove the line in a new commit and
squash the commits that held it before pushing by hand.

**Local only** (#304) keeps the documents in a git folder of the workspace that is never pushed nor part
of any repository; the Documents screen and the runs work the same. The project wizard asks where the
documents live when a project is created or imported (#475: local only by default on an import, so
Craftorio never commits into a repository unasked, and this repository by default for a project it
creates; or another repository; an import whose `.craftorio/project.yaml` declares `docs` follows it
unless answered); a new documents repository is not created by Craftorio yet, so that choice is refused with
what to do (create it on the platform, add it to the workspace, pick it in Settings).

| Stage | Who | What it does |
|---|---|---|
| scope | writer | Reads the item and lists the screens of the app worth showing |
| evidence | the screenshot command | Captures those screens (never blocks) |
| compete | up to 5 writers **in parallel** (`writers` 2-5 only) | **Arena mode** ("Several writers", #648): each writer drafts the document on its own; at least one must answer |
| draft | writer | Writes the first draft and its translation (`document.md` in the run folder); in Arena mode it merges the best of the drafts into one |
| automatic_review | reviewer | Checks the draft for corrections supported by the available evidence. Uncertain suggestions are omitted. |
| automatic_apply | writer | Applies verified changes before the document opens, preserving decisions and their answers. This step is skipped when there are no suggestions. |
| edit | you + the writer | Ask for changes to a selection or section without restarting review. Answer required questions, then sign off. **I don't know** is a valid answer. |

From the Plan to the Roadmap (#746): signing the Plan only saves it. The run merges and records the
plan and ends; it never creates issues, also when it is resumed. The steps after it are the Documents
screen's, with no AI turn:
1. **Approve the plan**: the run merges the plan; its sign-off choices are kept (`docs:signoff-choose`).
2. The approved plan shows a preview under "These issues will be created": the epic and one issue
   per step of the plan, each with "What the issue says" (the body it is filed with; its
   `## Depends on` comes once the earlier issues have numbers).
3. **Create issues** calls `backlog:create-issue` once per issue: the epic first (the `epic` label, no
   `parent`), then each step with the epic's number as `parent` and a stable `key`
   (`<item>/<step>`), so a second try returns the issues already created instead of duplicating them.
   With the local backlog they are L-n issues; with a remote they are platform issues, each a
   sub-issue of the epic (GitHub) or with the epic's `epic::<slug>` label and a "Part of #n" line
   (GitLab); a link that fails is made again on the next try. Each body carries, in the language
   chosen in the preview (#797):
   - the step's text and "Step n of the plan `<plan file>`";
   - `## Expected files`: the paths of the plan's "Files that change" the step names (all of them
     when it names none), one per line in backticks; the heading stays English in every language
     because the Roadmap's shared-files guard and the impact preview read it; no section without
     that list in the plan;
   - `## Tasks` (`## Tarefas`): the step as a checkable item and, last, "Proof: …" ("Prova: …"),
     the parts of the plan's Proof that name the step's files or requirements, else all of it;
   - `## Depends on`: the issues of the earlier steps it comes after ("after step 1", "after steps
     1 and 2", "depends on step 1", or in a Portuguese plan "depois do passo 1", "depois dos passos
     1 e 2", "depende do passo 1"; "in parallel with" / "em paralelo com" links nothing).

   Each step's issue is sized (#833): besides `enhancement` it gets `complexity:n` and `impact:n`
   (1–5) and the project's `area:*` labels whose name is a folder of the step's files. The size
   reads the step's files (a new one, from the plan's **New** files, counts twice), its
   requirements, its tasks and what it builds (a client, a server, a test suite, a module…); a step
   that creates a file or builds one of those is never low. Impact follows its requirements (none 2,
   one 3, two or more 4). The preview shows each row's size as it is filed ("High estimated
   complexity · complexity 4 · impact 3"; low is 1–2, medium 3, high 4–5) and its − / + buttons
   change the complexity before **Create issues**. A label the repository lacks is created first
   with its color (the Product Owner's complexity labels use the same ones); the run's context
   allowance, the light path and the Roadmap's estimates then read each issue's own complexity.
   The second try's issues, found by their `key`, keep their labels.

   The done state
   names each one ("N issues created") and is kept (`docs:signoff-created`), with or without a run.
4. **Put in stage N of the Roadmap** places them (`docs:place-issues`), or **Leave it for later**.
   When the plan asks for one run per issue, its small issues next to each other (complexity 1–2)
   share one run while their complexity stays within the Product Owner's largest group (its
   Speed ↔ Quality and Cost settings: 4 at Generous, 6 by default), its own bundling rule.
   A plan approved without a run (or accepted in the repository) works the same way.

Outputs (pipelines, chains): `document` (the draft's text) and `issue` (the issue the run was
started from, when there is one). #648: the former Writer & Reviewer (`writer-reviewer.yaml`) and
AI Arena (`ai-arena.yaml`) workflows are aliases of this one: a saved pipeline, a repository
manifest or a roadmap stage that names them runs `write-doc.yaml`. Their screens left the menu;
past runs still open from Workflows › Runs › **Open run**.
