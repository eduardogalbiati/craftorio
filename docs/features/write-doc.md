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
project, the accepted plan's issues are still filed in the project's repository, and nothing is pushed:
you push the documents repository yourself. The run gets `docs_repo`, `docs_folder` and `docs_branch`
from the project when it starts; without the setting they are empty and `docs/work`, as before.
The document is written in the language the project declares (`.craftorio/project.yaml` `language:`), and every prompt of the run (the writer's, the reviewer's, the `[Language]` line and the JSON instruction) says that same language (#795), even when the documents live in another repository.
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

## From the Plan to the Roadmap

After sign-off, **Create issues** starts the `plan_to_issues` step. It uses the strongest model of the
configured orchestrator to read the signed intent, spec and plan, the code on the project's base,
and the current backlog. Documents shows progress while the agent cuts the work into small,
independent issues in construction order. The service files the issues under their epic and saves
the stage plan and requirement coverage for later visits. If the agent needs an owner decision,
the service uses the recommended answer and records the assumption in the affected issues and in
the expandable summary.

Each issue records the date, branch and commit used for refinement. When a later issue needs
something an earlier issue creates, the later issue has a complete product part and a provisional
technical part. Its first line names the earlier issue, the `refine-on-pull` label marks it, and
Expected files lists the paths already known. The stage plan shows which issues are provisional.

**Put on the Roadmap** adds the filed stages in order. When the project's effective limit is one
run at a time, each issue gets its own stage. Repeating Create issues or retrying an interrupted
filing reuses the epic and issue numbers that were already created. If the agent cannot produce a
valid draft, Documents offers **Create unrefined issues** with a notice. This copies the signed
plan's steps using the previous filing path.

Outputs (pipelines, chains): `document` (the draft's text) and `issue` (the issue the run was
started from, when there is one). #648: the former Writer & Reviewer (`writer-reviewer.yaml`) and
AI Arena (`ai-arena.yaml`) workflows are aliases of this one: a saved pipeline, a repository
manifest or a roadmap stage that names them runs `write-doc.yaml`. Their screens left the menu;
past runs still open from Workflows › Runs › **Open run**.
