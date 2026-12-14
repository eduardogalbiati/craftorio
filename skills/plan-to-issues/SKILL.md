---
name: plan-to-issues
description: Turns a signed intent, spec and plan into the issues the factory will run - one issue per piece that ships on its own, each with a product part taken from the spec's requirements and a technical part refined against the code, sized and labelled, linked by dependencies, and grouped into stages that build the base first. Use after the Plan is signed (Documents › Create issues), before anything is filed.
summary: "Cuts a signed plan into refined, sized issues grouped in stages (base first, then behaviour, surfaces, integration), with dependency links and the questions only the owner answers"
used_by: "Documents (after the Plan is signed, before Create issues); the Product Owner (planning a signed plan onto the Roadmap)"
uses: [issue-writing, issue-triage, human-writing]
---

# Plan to issues

The plan says **what** changes and in which order; this skill decides **how the work is cut**
so that every issue reaches the developer ready: nothing to guess, nothing to look for, nothing
that waits on an issue that runs later. Spend the tokens here: an issue fixed now costs one
reading; an issue fixed in a run costs a review round, a CI round or a gate.

## Read the evidence first

- **The three documents**: the intent (the problem and who has it), the spec (the numbered
  requirements `R1…`, the design, the areas of concern, the decisions and their answers) and the
  plan (the files that change, the order of work, the risks, the proof).
- **The code on the current base**, for every file the plan names and every file its steps
  imply (the `issue-writing` skill, "Refine against the code"): the plan was written before the
  code was read this closely, and the base may have moved since it was signed.
- **The open issues and the runs in flight** that touch the same files (the `issue-triage`
  skill, sections 5 and 6), so the new issues do not collide with work already going.
- **The project's settings**: how many runs may go in parallel, whether the owner wants the
  stages sequential (one issue per stage), the languages the product ships.

## Cut the work

1. **List the units of change.** Start from the plan's steps, but cut by what ships and can be
   verified on its own, not by the plan's numbering: a step that touches the data model and a
   screen is two units; two steps that edit the same three lines are one.
2. **Size each unit** with the `issue-triage` rubric, after reading its files. Target
   **complexity ≤ 3** per issue: split a unit above it at a seam that leaves both halves
   verifiable (the contract first, then its users). Bundle two units only when both are ≤ 2, share
   files and subject, and the sum stays ≤ 3.
3. **Map every requirement.** Each `R<n>` of the spec lands in at least one issue (quote it in the
   product part); an issue that serves no requirement is a refactor or a follow-up and says so. A
   requirement no issue covers is a gap: report it, never drop it.
4. **Find the dependencies** per unit: it needs a type, table, channel, setting or component
   another unit creates; it edits the same lines; the plan says "after step n" (in any language:
   "depois do passo n", "after step n"). Those become `## Depends on` / `## Blocks`.

## Build the base first: the stages

Group the units into stages that run in order. Inside a stage, issues are independent (no shared
files, no dependency on each other) and may run in parallel when the project allows it; when the
owner wants sequential development, each issue is its own stage, in this same order.

| Stage | What goes in it | Why first |
|---|---|---|
| 1. **Base** | data model and file formats, contracts (channels, APIs, schemas), shared modules and settings with their defaults, migrations | everything else reads them; changing them later reopens every issue above |
| 2. **Behaviour** | the domain logic and the engine steps that use the base: rules, validations, the workflow changes | testable without a screen, and the screens need them |
| 3. **Surfaces** | screens, dialogs, notifications, texts in every shipped language | built on a behaviour that already works and is tested |
| 4. **Integration** | end-to-end scenarios across the pieces, the docs, the decisions log, measurements | proves the whole and records it |
| 5. **Cleanup** | removing what the change made obsolete (old paths, dormant code, flags) | only after the new path is proven |

- A unit goes in the **earliest stage whose dependencies are all in earlier stages**.
- **Conflicts beat parallelism**: two units on the same files never share a stage; the second
  waits.
- **Risky first inside its stage**: the unit with the plan's biggest risk or the most unknowns
  runs first, so a surprise shows up before the rest builds on it.
- **Large plans scale by waves**: when a stage would hold more than the project's parallel
  limit, split it into waves in the same order (base waves before behaviour waves), never by
  mixing stages.
- **Every stage leaves the product working**: a stage that would leave a half-built feature
  visible hides it behind its setting or keeps the old path until the surface stage.

## Later stages: a provisional technical part

An issue whose files or components are created by an issue of an earlier stage cannot have a
final technical part yet: the names, paths and functions it would cite do not exist. Write it
anyway, but honestly:

- **The product part is final**: it comes from the spec and does not change when the code does.
- **The technical part is provisional**: what is known now (the area, the contracts it will use,
  the risks), and a first line saying what it waits for:
  `Technical part provisional: refine when #<n> lands (it creates <what>).`
- **The label `refine-on-pull`** (created when missing), so the Backlog and the Roadmap show it.
- Its `## Expected files` lists only what exists or is certain; the rest is named in the
  provisional note, never invented.

**When the issue is pulled** (its stage is about to start), the Product Owner refreshes it before
the developer gets it: if it carries `refine-on-pull`, or if any issue it depends on merged after
its "Refined against the code" line, the PO reads what those issues really delivered (their pull
requests and the files they created), rewrites the technical part, the expected files, the tasks
and the tests, updates the "Refined against the code" line and removes the label. If nothing
changed under it, a cheap check (the expected files still exist, the base did not touch them) is
enough. A decision only the owner can take becomes a question before the run.

## Write each issue

Each unit becomes one issue in the `issue-writing` format:

- **Title**: the outcome of the unit, in the issues language, without the document's prefix
  ("Plan:", "Intent:") and without repeating the item's name twice.
- **Product part**: who is affected and what they will see, from the intent and the spec; the
  requirements it serves quoted as `R<n>`; the owner's decisions from the documents, verbatim.
- **Technical part**: the cause or the place, confirmed in the code; the design choices from the
  spec that apply; the plan's risk for this unit and what must not change.
- **`## Expected files`**: full paths, checked on the current base, `(new)` for files to create.
- **`## Tasks`**: the acceptance criteria, including the plan's proof for this unit (each proof
  item becomes a test or a check), an "Unchanged" task, named tests, docs.
- **`## Depends on` / `## Blocks`** from step 4; the **epic** of the item as the parent.
- **Labels**: the kind, `complexity:n`, `impact:n`, the areas (create a missing label first).
- Close with `Refined against the code on <date> (<base> <sha>)`: it is the issue's freshness
  stamp, compared with the base and with its dependencies' merges when the issue is pulled.

## Ask before filing

Some answers belong to the owner: a product name, a default that changes what users get, a trade
between two requirements, a unit too big to split cleanly. List them **once, before anything is
filed**, each with your recommendation and the consequence of each answer ("Recomendado: …").
Interactive: wait for the answers. Unattended: file with your recommended default recorded in the
issue as an assumption, and say so in the summary.

## Output

1. **The stage plan**, one line per issue: stage · title · complexity · impact · depends on ·
   provisional (yes/no).
2. **The coverage table**: `R<n>` → issues; gaps in bold.
3. **The questions** for the owner, if any.
4. **The issues**, each body ready to file (the caller files them: the Documents screen through
   `backlog:create-issue` with its parent and key, the Product Owner through its own path), in the
   stage order, so a dependency always points to an issue filed earlier.

Creating the issues twice must not create them twice: reuse the key the caller gives each unit.

## Done when

Every requirement is covered or reported as a gap; every issue whose technical part waits on an
earlier stage is marked provisional with `refine-on-pull`; every issue is ≤ 3 or explains why not, sits in
the earliest stage its dependencies allow, shares no files with another issue of its stage, has a
product part, a technical part refined against the code, named tests, labels and links; the
questions only the owner can answer were asked; and the stage plan reads base → behaviour →
surfaces → integration → cleanup.
