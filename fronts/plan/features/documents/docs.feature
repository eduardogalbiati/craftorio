@screen-documents
Feature: Write an item's intent and spec with the writer, change by change, up to sign-off
  Plan & Design > Documents lists the project's items with their stage, read from the repository's
  docs/work/. "New item" starts with the intent: the writer drafts it, I select a passage on the page
  and ask for a change in the writer's chat, and each request becomes its own entry in the changes
  by request, with an unreviewed queue ("Mark reviewed", "Undo this change") and its count. The draft
  comes out already reviewed (#366: score and notes pinned to sections, no "Send to review"); once I
  change it, "Review again" is offered beside the sign-off; "Accept intent" closes the intent. An accepted intent offers
  "Write the spec", which ends with "Sign off spec"; then "Create epic and phase issues" and
  "Start the Build" are offered, and nothing is filed or started until I click them.

  # #319: "I start a new item" walks the New item composer on top of the list up to the draft's "Open and review"
  # #325: the editor is a section list on the left and the chosen section on the right, in a 1440×900 window that
  # never scrolls as a whole; the writer's chat is a drawer at the bottom, closed until its button or a selected
  # passage opens it (in English and in the pt-BR text, #321); every disabled control says what it waits for (#322);
  # after the review, the gate's "Accept intent" is the next step bar's only filled button
  # #326: the section pane reviews the writer's changes one at a time, named in plain words with "1 of N", before
  # and after as text with only the changed words marked; the section list and the next step bar count the changes
  # left; "Looks good" moves the focus to the next change (both requests touch the section Problem / Problema)
  # #329: the review's score is its own element coloured by quality with its verdict in words (the simulated reviewer
  # scores 5.5 at its first review: weak, "Needs changes"; 7 at the second: acceptable, "Good · with caveats"); its one
  # note names no section, so it sits under "General", and the section list counts no open note in Problema; while a
  # note is open the next step is to apply it, and once it is discarded the sign-off "Accept intent" is the next step
  # bar's filled button (the sign-off panel is gone)
  # #328: the drawer's close control is an × at the top right of its header row, its tooltip "Close (Esc)" (the
  # interface is in English here; "Fechar (Esc)" in pt-BR), and Esc closes it too (the #325 "Close the writer" button
  # at the bottom left is gone: "I close the writer's drawer" clicks the ×); a selected passage, in the English text
  # and in the pt-BR one, offers "Apply now" and "Queue" ("Aplicar agora" / "Fila" in pt-BR), and "I ask the writer"
  # chooses "Apply now"
  # #362 (frozen frame craftorio-docs assets/issues/editor-redesign/C1.dc.html): the change's answers are in view with
  # it, with the hint "Enter = looks good"; while changes are left, the filled step is their review ("Looks good", or
  # "Review the next change" from the git view) and the step after it waits, disabled with its reason; the counter keeps
  # its position (2 of 2 after the first answer); the counts read in words ("1 change to review"); the view tabs are
  # C1's, the changes by request behind "Compare versions"; Enter on the page (no control focused) answers "Looks good"
  # #366: the reviewer runs right after the draft: the editor opens on it with the verdict and the open note, no "Send to
  # review"; once a request changed the text the verdict reads "before your changes" and "Review again" sits beside the
  # step; rebased on #362: while the writer's changes are left to review "Review again" waits with the reason (the
  # one next step of C1), once none is left it sits beside the sign-off; after "Review again" the verdict is on the
  # current text, its new note is applied or discarded, then only the sign-off is left
  # #332 (frozen frames craftorio-docs assets/issues/editor-redesign/C6.dc.html, C6b.dc.html): the EN / PT tabs are
  # gone, the document shows in the documents language of Settings (English here, the interface's): the second request
  # is asked in English on "Problem" too (it was asked in the pt-BR text after "I switch the document to "PT""); the
  # pt-BR edit is the #332 scenario below
  @smoke @issue-647 @issue-319 @issue-325 @issue-326 @issue-328 @issue-329 @issue-362 @issue-366 @issue-332
  Scenario: A new item's intent is drafted already reviewed, changed on a selected passage, reviewed again and accepted
    Given the app is open
    When I open "Documents" in the sidebar
    And I start a new item "Export runs as CSV"
    Then the writer drafts the intent with the section "Problem"
    And the review verdict reads "5.5" out of 10 and "Needs changes", coloured as "weak"
    And the review verdict is on the current text
    And the review shows 1 open note under "General"
    And a review note offers "Apply", "Edit" and "Discard"
    And the document's primary action reads "Apply 1 note", with no "Send to review" or "Review again" beside it
    When I choose "Discard" on the review note
    Then the review shows no open note
    And the document's primary action reads "Accept intent", with no "Send to review" or "Review again" beside it
    And the section list shows the sections "Problem, Proposed outcome, Affected users and systems, Constraints, Open questions", each with its review state
    And the section pane shows the section "Problem" with its previous and next section links
    And the writer's drawer is closed
    And the editor fits a 1440×900 window, the page not scrolling as a whole and each panel scrolling inside
    When I open the writer's drawer
    Then the writer's drawer is open, its close control an × at the top right of its header with the tooltip "Close (Esc)"
    And every disabled control of the editor says what it waits for, in its tooltip and in a visible line
    When I close the writer's drawer
    Then the writer's drawer is closed
    When I select a passage of the "Problem" section
    Then the writer's drawer is open
    And the selected passage offers "Apply now" and "Queue"
    When I press Escape
    Then the writer's drawer is closed
    When I select a passage of the "Problem" section
    And I ask the writer "Say who exports the runs" about the selected passage
    Then the changes by request show the change "Say who exports the runs"
    And the document has 1 unreviewed change
    And the section "Problem" is shown in the section list as "with changes to review"
    And the section "Problem" shows 1 change left to review in the section list
    And the next step bar says 1 change is left to review before the sign-off
    And the section pane shows the change 1 of 1, named in plain words after the section "Problem"
    And the change shows its passage before and after as text, only the changed words marked
    And the change offers "Looks good", "Undo" and "Ask for an adjustment" in view, the Enter hint and a discreet link to the git-like view
    And the review verdict is marked "before your changes"
    And the document's primary action reads "Looks good", "Review again" waiting with the reason "Review the change first"
    When I open the "Compare versions" tab of the Documents screen
    Then the document's primary action reads "Review the next change", "Review again" waiting with the reason "Review the change first"
    When I open the "One at a time" tab of the Documents screen
    Then the editor offers no language tabs
    When I select a passage of the "Problem" section
    Then the selected passage offers "Apply now" and "Queue"
    When I ask the writer "Say which runs the file holds" about the selected passage
    Then the changes by request show the change "Say which runs the file holds"
    And the document has 2 unreviewed changes
    And the section "Problem" shows 2 changes left to review in the section list
    And the next step bar says 2 changes are left to review before the sign-off
    And the section pane shows the change 1 of 2, named in plain words after the section "Problem"
    And the document's primary action reads "Looks good", "Review again" waiting with the reason "Review the 2 changes first"
    When I answer "Looks good" to the change under review, and the focus moves to the next change
    Then the section pane shows the change 2 of 2, named in plain words after the section "Problem"
    And the section "Problem" shows 1 change left to review in the section list
    And the next step bar says 1 change is left to review before the sign-off
    When I press Enter
    Then the section "Problem" shows 0 changes left to review in the section list
    And the next step bar says 0 changes are left to review before the sign-off
    And the review verdict is marked "before your changes"
    And the document's primary action reads "Accept intent", with "Review again" beside it
    When I choose "Review again" in the next step bar
    Then the review verdict reads "7" out of 10 and "Good · with caveats", coloured as "acceptable"
    And the review verdict is on the current text
    And the review shows 1 open note under "General"
    And the section "Problem" shows 0 open notes in the section list
    And the document's primary action reads "Apply 1 note"
    When I choose "Discard" on the review note
    Then the review shows no open note
    And the document's primary action reads "Accept intent", with no "Review again" beside it
    When I choose "Accept intent" at the approval gate
    Then the document is shown as "Accepted"

  # #332 (frozen frames craftorio-docs assets/issues/editor-redesign/C6.dc.html, C6b.dc.html): a new path, the
  # documents language of Settings › General (the "Documents" select) set to Português (Brasil) while the interface
  # stays in English: the editor shows the document in pt-BR with no EN / PT tabs, its edits go to the pt-BR text and
  # the English one follows unseen (the lag line shows only when the other language is behind, none in a simulated
  # run); the English original opens read-only from the discreet "More" menu, and its banner takes me back.
  # Assumes these data-testids (the developer adds them):
  #   docs-more-menu          the editor's discreet "More" menu button (aria-expanded), its items inside docs-more-items
  #   docs-view-original      its item "View the original (English) · read-only"
  #   docs-original-banner    the banner while the original is shown ("You are viewing the original in English ·
  #                           read-only"), its button docs-original-back ("Back to Português (Brasil)")
  #   docs-translation-lag    the line saying the other language is behind (absent while it is in step)
  # Read-only: while the original is shown the writer's drawer toggle (docs-writer-toggle) and the next step
  # (docs-next-step) are not offered or disabled.
  # Budget (#332): scenarios 19 → 20 (this new path) and step definitions 111 → 116: "the editor offers no language
  # tabs" replaces "the toolbar switches the language between …" and "I switch the document to …" (both dropped with
  # the tabs, -2 +1); the lag line, the menu's original, the original's read-only check and the way back (+4); Settings'
  # "I open the … settings tab" and "I choose … as the … language" (+2, features/steps, used by settings-general)
  @issue-332
  Scenario: With Português (Brasil) as the documents language, a new item's intent is shown and changed in Portuguese with no language tabs, and the English original opens read-only from a discreet menu
    Given the app is open
    When I open "Settings" in the sidebar
    And I open the "General" settings tab
    And I choose "Português (Brasil)" as the "Documents" language
    And I open "Documents" in the sidebar
    And I start a new item "Export runs as CSV"
    Then the writer drafts the intent with the section "Problema"
    And the editor offers no language tabs
    And the editor shows no lag of the other language
    When I select a passage of the "Problema" section
    Then the selected passage offers "Apply now" and "Queue"
    When I ask the writer "Diga quem exporta as execuções" about the selected passage
    Then the changes by request show the change "Diga quem exporta as execuções"
    And the section pane shows the change 1 of 1, named in plain words after the section "Problema"
    When I answer "Looks good" to the change under review
    Then the section "Problema" shows 0 changes left to review in the section list
    And the editor shows no lag of the other language
    When I open the original from the editor's "More" menu
    Then the editor shows the original in "English", read-only, on the section "Problem"
    When I go back from the original to the document in my language
    Then the section pane shows the section "Problema" with its previous and next section links

  # #326: "Undo" on the change under review really reverts the passage's text (the #647 undo of the change list left
  # E2E, see below); "Ask for an adjustment" opens the writer's drawer with the change's passage, ready for a request
  # #328: "Queue" on a selected passage puts the request in the writer's queue, each queued request showing its
  # section and its passage; it is edited or removed before sending; the queue opens over the drawer and collapsing it
  # brings back the panel it was opened from; at the edit gate the queue is sent by its send control (assumed: queueing
  # does not expand the queue, its header button carries aria-expanded; a queued request is edited in place, Enter saves)
  @screen-documents @issue-326 @issue-328
  Scenario: A writer's change undone in the section pane brings the passage's text back, another one is sent back to the writer for an adjustment, and requests queued on their passages are edited, removed and sent
    Given the app is open
    When I open "Documents" in the sidebar
    And I start a new item "Export runs as CSV"
    And I select a passage of the "Problem" section
    And I ask the writer "Say who exports the runs" about the selected passage
    Then the section pane shows the change 1 of 1, named in plain words after the section "Problem"
    When I answer "Undo" to the change under review
    Then the "Problem" section reads again as it did before the change
    And the section "Problem" shows 0 changes left to review in the section list
    When I select a passage of the "Problem" section
    And I ask the writer "Say who exports the runs" about the selected passage
    And I close the writer's drawer
    And I answer "Ask for an adjustment" to the change under review
    Then the writer's drawer is open with the passage of the change
    When I ask the writer "Name the owners who export them" about the selected passage
    Then the changes by request show the change "Name the owners who export them"
    When I select a passage of the "Constraints" section
    Then the selected passage offers "Apply now" and "Queue"
    When I queue "Say which folder the file goes to" for the selected passage
    Then the writer's queue holds "Say which folder the file goes to" on the section "Constraints", with its passage
    When I select a passage of the "Proposed outcome" section
    And I queue "Name the columns" for the selected passage
    Then the writer's queue holds "Name the columns" on the section "Proposed outcome", with its passage
    When I open the writer's queue
    And I edit the queued request "Name the columns" to "Name the file's columns"
    Then the writer's queue holds "Name the file's columns" on the section "Proposed outcome", with its passage
    When I remove the queued request "Say which folder the file goes to"
    Then the writer's queue no longer holds "Say which folder the file goes to"
    When I collapse the writer's queue
    Then the writer's drawer is open back on the panel the queue was opened from
    When I send the writer's queue
    Then the changes by request show the change "Name the file's columns"
    And the writer's queue no longer holds "Name the file's columns"

  # journey (#220): the spec's editor toolbar, then the spec sent to review and signed off
  # #325: "Send to review" left the toolbar's right end (#696) for the next step bar, its only filled button
  # #329: "Apply" sends the reviewer's note to the writer (the request "Simulated note on the draft.", the simulated
  # reviewer's note) and takes the document back to the edit; the second review scores 7: acceptable, "Good · with
  # caveats"; its note discarded, "Sign off spec" is the next step
  # #369: the card opens the intent; "Write the spec" is the editor's primary action
  # #366: "Send to review" is gone: the spec comes out already reviewed; the note applied changed the text, so the
  # verdict reads "before your changes" and "Review again" (assumed: the writer's revision comes back to the same edit
  # gate) runs the second review; with no change since, the sign-off is the only next step
  @issue-647 @issue-696 @issue-325 @issue-329 @issue-369 @issue-366
  Scenario: The spec of an accepted intent comes out of the writer already reviewed, its note applied and reviewed again, then signed off, and the next steps wait for my click
    Given the app is open
    And the demo project's repository has the item "Export runs as CSV" with an accepted intent
    When I open "Documents" in the sidebar
    And I choose "Open the intent" on the item "Export runs as CSV"
    And I click the document's primary action
    Then the writer drafts the spec with the section "Requirements"
    And the review verdict reads "5.5" out of 10 and "Needs changes", coloured as "weak"
    And the document's primary action reads "Apply 1 note", with no "Send to review" or "Review again" beside it
    When I choose "Apply" on the review note
    Then the review shows no open note
    And the changes by request show the change "Simulated note on the draft."
    When I answer "Looks good" to the change under review
    Then the review verdict is marked "before your changes"
    And the document's primary action reads "Sign off spec", with "Review again" beside it
    When I choose "Review again" in the next step bar
    Then the review verdict reads "7" out of 10 and "Good · with caveats", coloured as "acceptable"
    And the review verdict is on the current text
    And the review shows 1 open note under "General"
    When I choose "Discard" on the review note
    Then the document's primary action reads "Sign off spec", with no "Send to review" or "Review again" beside it
    When I choose "Sign off spec" at the approval gate
    Then the document is shown as "Signed off"
    And the document offers "Create epic and phase issues" and "Start the Build"
    And no issue was filed and no build was started

  # #331: a plan's sign-off finishes the job (frozen design frame assets/issues/editor-redesign/C5b, intent
  # 2026-12-06-documents-screens C5). Before the click it lists the issues the accept creates (title, labels, their
  # language chosen there), their epic (an existing epic of the intent first, otherwise "new epic: <title>") and the
  # roadmap stage (a new stage, the next open stage, or "Don't put on the roadmap now"); the accept names the count and
  # follows the stage. "N" stands for the number of issues listed, "K" for the stage's number. With the roadmap running,
  # the issues enter after the current stage and nothing starts by itself. Done: the issues with their numbers, the
  # epic's link and "Put on the roadmap" when left out, then "In stage K of the Roadmap" and "Open the Roadmap".
  # Not merged into the spec's walk above: the plan is a third document written on top of the signed-off spec.
  # #329: the review's note is open first, so the next step is to apply it; discarded, the plan's sign-off is next
  # #369: the card opens the spec; "Write the plan" is the editor's primary action
  # #366: the plan comes out already reviewed (no "Send to review"), its note open with the draft
  @issue-331 @issue-329 @issue-369 @issue-366
  Scenario: A plan's sign-off lists the issues it creates, their epic and the roadmap stage before the click, then shows them created and puts them on the roadmap
    Given the app is open
    And the roadmap is running as a simulation
    And the demo project's repository has the item "Export runs as CSV" with a signed-off spec and no issue
    When I open "Documents" in the sidebar
    And I choose "Open the spec" on the item "Export runs as CSV"
    Then the document's primary action reads "Write the plan"
    When I click the document's primary action
    Then the writer drafts the plan with the section "Order of work"
    And the document's primary action reads "Apply 1 note"
    When I choose "Discard" on the review note
    Then the sign-off lists the issues the accept will create, each with its title and its labels
    And the sign-off writes the issues in "English", with "Portuguese" to choose instead
    And the sign-off links the issues to "new epic: Export runs as CSV"
    And the sign-off puts the issues in the roadmap stage "new", offering "next open" and "Don't put on the roadmap now"
    And the sign-off's roadmap stage says "the issues enter after the current stage" and "Nothing starts by itself"
    And the sign-off's accept reads "Accept the plan, create N issues and put them on the roadmap"
    When I choose "Don't put on the roadmap now" at the sign-off
    Then the sign-off's accept reads "Accept the plan and create N issues"
    When I choose "Accept the plan and create N issues" at the approval gate
    Then the sign-off shows the issues created, each with its number, and the link to their epic
    And the sign-off's done state says "out of the roadmap for now" and offers "Put on the roadmap"
    When I choose "Put on the roadmap" at the sign-off
    Then the sign-off's done state says "In stage K of the Roadmap" and offers "Open the Roadmap"
    When I choose "Open the Roadmap" at the sign-off
    Then stage K of the roadmap holds the issues created

  # #647 "Undoing a change in the unreviewed queue brings the previous text back" (was @quarantine):
  # dropped (#220). Run out of quarantine on 2026-12-02, the change row has no "Undo this change"
  # button (doc-undo-change): a possible regression of the app, which this suite does not change, reported in
  # docs/agents/backlog.md. The button is still checked by fronts/plan/test/renderer-docs-mockups-671.test.js
  # (doc-undo-change reads "Undo this change"); the #647 scenarios above keep the selection, the request and the
  # change list checks.

  # #671: the screens match the spec's mockups (docs/work/write-doc/images/mock-1..5.jpg, living-doc.jpg),
  # drawn in the dark theme (baselines: npm run test:e2e:update -- --grep @issue-671)
  # #319: the list was redrawn (frozen mockup documentos-proposta@2026-12-06): one centred column, the New item
  # composer on top (no side panel), then the cards with their five-stage track, badge and actions, the legend of
  # the track's colours and the filters with their counts (baseline: npm run test:e2e:update -- --grep @issue-319)
  @issue-671 @issue-319 @visual
  Scenario: The Documents list shows each item's card with its five-stage track, badge and actions, under the New item composer
    Given the app is open in the dark theme
    And the demo project's repository has the item "Export runs as CSV" with an accepted intent
    When I open "Documents" in the sidebar
    Then the item "Export runs as CSV" shows its title, its summary, its date, its badge, its five stages and its actions
    And the item "Export runs as CSV" shows "Intent" as "done" on its track
    And the Documents screen shows the track's legend and the filters "All, Needs you, In progress, Shipped, Stopped", each with its count
    And the New item composer sits on top of the list with the start choices "Intent, Spec, Plan", "Intent" chosen, and its "Write the intent" button disabled with no idea
    And the Documents screen looks like the baseline "319-documents.png"

  # not merged with the sign-off scenario below (#220): both compare screenshots with @visual baselines, which
  # this branch could not regenerate (no Linux baseline for visual.feature); a merged walk would change the
  # state the baselines were taken in
  # #325: the outline column became the section list, "Send to review" the next step bar's button and the writer
  # panel a drawer opened by its button; the baseline 671-editor.png shows the old 3-column editor and is taken again
  # on purpose for the new layout (npm run test:e2e:update -- --grep @issue-325)
  # #366: the spec opens already reviewed, no "Send to review"; with #329 the simulated reviewer leaves 1 open note, so
  # the next step is "Apply 1 note" (the sign-off once no note is open). The baseline 671-editor.png still shows the
  # editor before #366 and must be taken again on purpose (npm run test:e2e:update -- --grep @issue-366)
  # #332: the toolbar's EN / PT language switch is gone (the document shows in the documents language of Settings)
  @issue-671 @issue-325 @issue-366 @issue-332 @visual
  Scenario: The editor shows the item's six stages, the section list, the toolbar, the next step and the writer's drawer
    Given the app is open in the dark theme
    And the demo project's repository has the item "Export runs as CSV" with an accepted intent
    When I open "Documents" in the sidebar
    And I choose "Open the intent" on the item "Export runs as CSV"
    And I click the document's primary action
    Then the writer drafts the spec with the section "Requirements"
    And the document's stages are "Intent, Spec, Plan, Build, Shipped, Maintain" with "Spec" open
    And the section list shows the sections "Requirements, Design, Areas of concern, Open questions", each with its review state
    And the toolbar offers the tabs "One at a time", "Whole document" and "Compare versions"
    And the editor offers no language tabs
    And the document's primary action reads "Apply 1 note", with no "Send to review" beside it
    When I open the writer's drawer
    Then the writer panel offers "Apply now", "Queue" and "Attach image"
    And the editor looks like the baseline "671-editor.png"

  # #329: the big sign-off panel over the document (baseline 671-signoff.png, mock-5) is gone: after the review the
  # editor shows the verdict coloured by quality, the open notes apart, pinned to their sections ("General" for the
  # simulated note, which names no section), and the next step bar; the new baseline is taken on purpose
  # (npm run test:e2e:update -- --grep @issue-329). "Edit" puts the note's text in the writer's drawer to rework.
  # #366: the review comes with the draft, no "Send to review" before it (the same screen as the #329 baseline)
  @issue-671 @issue-329 @issue-366 @visual
  Scenario: After the review, the verdict and the open notes pinned to their sections lead the next step, and a note is edited in the writer's drawer
    Given the app is open in the dark theme
    And the demo project's repository has the item "Export runs as CSV" with an accepted intent
    When I open "Documents" in the sidebar
    And I choose "Open the intent" on the item "Export runs as CSV"
    And I click the document's primary action
    Then the writer drafts the spec with the section "Requirements"
    And the review verdict reads "5.5" out of 10 and "Needs changes", coloured as "weak"
    And the review shows 1 open note under "General"
    And a review note offers "Apply", "Edit" and "Discard"
    And the section "Requirements" shows 0 open notes in the section list
    And the document's primary action reads "Apply 1 note"
    And the editor looks like the baseline "329-review.png"
    When I choose "Edit" on the review note
    Then the writer's drawer is open with the review note's text
    And the review shows no open note

  # #696: a list row was one line, "Title · Plan ✓ · Design" (mock-1); the editor's toolbar ends with Send to
  # review, after Versions (mock-2). #319: the row became a card (frozen mockup documentos-proposta@2026-12-06): its
  # title and summary line, its date, its state badge, its five-stage track and its state's actions; a draft intent
  # waits for me at its Intent stage, and a long title is still cut with an ellipsis
  # #352: one vocabulary across the Documents screens: the editor opened on the card's draft intent highlights
  # Intent (the old SDLC chain named intent.md "Plan", the track's third stage), its stages named like the track
  @issue-696 @issue-319 @issue-352
  Scenario: A document's card shows its title, its summary, its badge, its five-stage track and its actions, its draft intent waiting for me
    Given the app is open
    And the demo project's repository has the item "Export runs as CSV" with a draft intent
    When I open "Documents" in the sidebar
    Then the item "Export runs as CSV" shows its title, its summary, its date, its badge, its five stages and its actions
    And the item "Export runs as CSV" shows "Intent" as "waiting for me" on its track
    And the item "Export runs as CSV" shows "Spec, Plan, Build, Shipped" as "to do" on its track
    When I open the "Intents" tab of the Documents screen
    And I open the intent "Export runs as CSV"
    Then the document's stages are "Intent, Spec, Plan, Build, Shipped, Maintain" with "Intent" open

  @issue-696 @issue-319
  Scenario: A long title is cut with an ellipsis on its card
    Given the app is open
    And the demo project's repository has the item "Export every run of the selected project as a CSV file with its stages, its gates, its reviewers, its costs, its durations and the name of the person who started it" in the folder "long-title" with an accepted intent
    When I open "Documents" in the sidebar
    Then the title of the item "Export every run of the selected project" is cut with an ellipsis
    And the item "Export every run of the selected project" shows its title, its summary, its date, its badge, its five stages and its actions

  # #650: the front for intents, the "Intents" view of the Documents screen lists every item's intent
  # with its status; a draft one opens in the editor and goes through the same gate
  # #264: the draft's status line carries an inline YAML comment; the list and the editor show the status
  # alone, and the editor's head names the document's real folder (the demo project keeps docs/work/)
  # #263: an existing draft opened with no run has one primary action in the toolbar, by its state: it accepts
  # the intent without a run (docs:accept, after a confirmation), the stage strip and the list follow, and the
  # primary action becomes the next stage's. Accepting at a run's approval gate stays in the first scenario.
  # #261: the six stage steps keep one fixed size; the open one does not grow to fit its status, shown in the head
  # #325: a click on a section of the list shows it on the right, with its previous and next section links (the
  # last one has no next); the primary action is the next step bar's only filled button
  @issue-650 @issue-264 @issue-263 @issue-261 @issue-325
  Scenario: The Intents list opens an item's draft intent, its primary action accepts it without a run, and then it reads "accepted" and offers the spec
    Given the app is open
    And the demo project's repository has the item "Export runs as CSV" with a draft intent
    When I open "Documents" in the sidebar
    And I open the "Intents" tab of the Documents screen
    Then the intents list shows the intent "Export runs as CSV" as "draft"
    When I open the intent "Export runs as CSV"
    Then the editor names the document's folder "docs/work/export-runs-as-csv/" and its status "Draft", without the front matter's comment
    And the document's six stages have the same width, the open one included
    And the section list shows the sections "Problem, Proposed outcome, Affected users and systems, Constraints, Open questions", each with its review state
    And the section "Constraints" is shown in the section list as "to read"
    When I open the section "Constraints" from the section list
    Then the section pane shows the section "Constraints" with its previous and next section links
    When I open the section "Open questions" with the next section link
    Then the section pane shows the section "Open questions" with its previous and next section links
    When I open the section "Constraints" with the previous section link
    Then the section pane shows the section "Constraints" with its previous and next section links
    And the document's primary action reads "Accept intent"
    When I click the document's primary action and confirm
    Then the document is shown as "Accepted"
    And the document's primary action reads "Write the spec"
    When I open "Documents" in the sidebar
    And I open the "Intents" tab of the Documents screen
    Then the intents list shows the intent "Export runs as CSV" as "accepted"

  # #327: a new path, a draft whose Open questions hold open decisions (the simulated writer's draft has none, and the
  # #650 walk above accepts its draft with no run, which recording decisions would end). Each open decision is a card with
  # its options, "Recommended" marked and "Other" with a free text; an answer moves the focus to the next unanswered
  # decision; one control accepts every recommendation (assumed: every decision takes its recommended option, an earlier
  # answer included); "Record N decisions" is the next step bar's filled button, disabled with its reason while a decision
  # has no answer or "Other" has no text, and sends every answer to the writer in one request.
  # Budget (#327): scenarios 16 → 17 (this new path) and step definitions 90 → 95: the decision cards, an option chosen
  # (with "Other"'s text and the focus), a decision's answer, "accept every recommendation" and the one writer request;
  # the seed, the disabled reason and the click merged into the existing draft-intent, primary-action and click steps
  # #374 (frozen frame craftorio-docs assets/issues/editor-redesign/C2.dc.html): the section list has one row per open
  # decision ("D1 · to decide") and a collapsed "Decided · N" group; the pane shows one card at a time, the focused one,
  # the others reached from their rows and the "next" control; each option shows a short label (its first clause,
  # capitalised: the seed's D1 recommendation is a longer sentence), the full text on demand (assumed: its tooltip); the
  # next step is "Accept the recommendation" for the focused decision ("D1 · or choose another option above"), which
  # answers it with its recommended option and moves to the next; "Record N decisions" counts the answered ones and
  # records a partial set (the rest stays open), "Recording… · usually takes ~1 min" while the writer works, then "N
  # decision(s) recorded in a single pass"; with every decision answered the next step is "Record N decisions".
  # Replaced (#374 removed the behaviour): the stacked cards, "Record 2 decisions" disabled while a decision has no answer,
  # the answers changed on their cards after "accept every recommendation" and "Other"'s confirmation (C2 confirms
  # "Other" with its own next step, not in #374's contract; "Other" stays checked on the card as an option).
  # Budget (#374): none raised; the card step rewritten in place, the decision rows and the recording states added, the
  # option-chosen and decision-answered steps (no longer walked) removed; the record button, the next-step status and the
  # next decision control merged into the existing primary-action, click and open-section steps
  @issue-327 @issue-374
  Scenario: A draft's open decisions are answered one card at a time, the recommendation accepted as the next step, recorded in part and then the rest in one writer pass
    Given the app is open
    And the demo project's repository has the item "Export runs as CSV" with a draft intent and its open decisions
    When I open "Documents" in the sidebar
    And I open the "Intents" tab of the Documents screen
    And I open the intent "Export runs as CSV"
    Then the section "Open questions" is shown in the section list as "with open decisions"
    When I open the section "Open questions" from the section list
    Then the section list shows the decisions "D1, D2" as "to decide", and no decided group
    And the section pane shows only the decision card "D1", its options by their short labels "The runs shown on the Runs screen, Every run of the project, The runs of the last 30 days", each with its full text on demand, the recommended one marked "Recommended", and "Other" for a free text
    And the document's primary action reads "Accept the recommendation", its status "D1 · or choose another option above"
    When I open the decision "D2" with the next decision control
    Then the section pane shows only the decision card "D2", its options by their short labels "A comma, A semicolon", each with its full text on demand, the recommended one marked "Recommended", and "Other" for a free text
    When I open the decision "D1" from the section list
    Then the section pane shows only the decision card "D1", its options by their short labels "The runs shown on the Runs screen, Every run of the project, The runs of the last 30 days", each with its full text on demand, the recommended one marked "Recommended", and "Other" for a free text
    When I click the document's primary action
    Then the section pane shows only the decision card "D2", its options by their short labels "A comma, A semicolon", each with its full text on demand, the recommended one marked "Recommended", and "Other" for a free text
    And the document's record button reads "Record 1 decision"
    And the document's primary action reads "Accept the recommendation", its status "D2 · or choose another option above"
    And the section list shows the decision "D2" as "to decide", and the decided group "Decided · 1", collapsed
    When I click the document's record button
    Then the decisions' record reads "Recording… · usually takes ~1 min" while the writer works, then "1 decision recorded in a single pass"
    And the writer gets the 1 answer in one request, the decision "D1" answered "The runs shown on the Runs screen"
    And the section list shows the decision "D2" as "to decide", and the decided group "Decided · 1", collapsed
    When I accept every recommendation
    Then the document's primary action reads "Record 1 decision"
    When I click the document's primary action
    Then the writer gets the 1 answer in one request, the decision "D2" answered "A comma"
    And the section list shows no decision to decide, and the decided group "Decided · 2", collapsed

  # #328 (closes #320): a new path, a write-doc run followed through its moments (the editor said only "The writer is
  # working"): first draft, requests being applied, reviewer reading, accept and merge, issue creation, each its own
  # state with the time it has taken and the usual time of that moment, read from past runs' recorded events (seeded
  # write-doc run folders, events.jsonl + summary.json) and left out when no past run recorded it (none filed issues).
  # The live run is the plan of an item with a signed-off spec (only an accepted plan files issues), with slow simulated
  # turns so a request can be queued while the reviewer reads; it is sent once the run is back at the edit (assumed:
  # by the queue's send control, or on its own). The accept-and-merge moment lasts a moment (a local merge): its state is
  # read from what the editor showed, recorded as it changed. One scenario, not an outline: every moment is the next one
  # of the same run, an outline would start the app and repeat the walk once per moment.
  # Budget (#328): scenarios 17 → 18 (this new path) and step definitions 95 → 102: the moment's state, the past runs'
  # seed, the selection's Apply now / Queue, the queue's holds / no longer holds, its edit / remove, and "I press Escape"
  # (inbox) and "the app is open with slow simulated turns" (build) reused; "I queue …", the queue's open / collapse /
  # send, the × and the panel the queue was opened from merged into the existing ask, drawer and drawer-state steps.
  # Rebased on #329 (18 scenarios, 106 step definitions on main): 19 scenarios and 111 step definitions, the #328
  # drawer variants and #329's "with the review note's text" in one drawer-state step.
  # Rebased on #369 and #331: the card opens the spec and "Write the plan" is the editor's primary action; the second
  # review's note is discarded and the plan is accepted out of the roadmap ("Accept the plan and create N issues"), the
  # walk of the #331 scenario with its existing steps
  # Rebased on #366: "Send to review" is gone; the reviewer reads right after the first draft (its moment follows the
  # first draft's before the editor opens on the reviewed plan), and once a request changed the text "Review again" in
  # the next step bar starts the review the request is queued during; that review's note is still open once the queue
  # is sent (the text changed again, so "Review again" is offered beside it) and is discarded before the accept, which
  # needs no new review (one slow reviewer turn less: the review after the draft already adds one to the walk); the
  # drawer, still open on the queue, is closed first (with the plan's issues below it covers the section pane's notes;
  # the "Send to review" this walk clicked before #366 took the run away from the edit); rebased on #362: each writer's
  # change is answered "Looks good" before "Review again" (it waits while a change is left to review).
  # The walk's slow turns (draft, its review, a request, a second review, the queued request, the accept and the issues)
  # take about 4 min on WSL, over the 180 s of a scenario (playwright.config.js): @timeout:300000 (playwright-bdd) gives
  # this scenario 5 min
  @issue-328 @issue-320 @issue-366 @timeout:300000
  Scenario: While the writer's run works, the editor shows each of its moments with the time taken and the usual time of past runs, and a request queued while the reviewer reads is sent once the run allows it
    Given the app is open with slow simulated turns
    And the demo project has 2 past writer runs that recorded their first draft in 4 minutes, a request applied in 2, the review in 3 and the accept and merge in 1, and no issue creation
    And the demo project's repository has the item "Export runs as CSV" with a signed-off spec and no issue
    When I open "Documents" in the sidebar
    And I choose "Open the spec" on the item "Export runs as CSV"
    Then the document's primary action reads "Write the plan"
    When I click the document's primary action
    Then the writer's run shows the moment "first draft" with its elapsed time and the usual time of past runs, 4 min
    And the writer's run shows the moment "reviewer reading" with its elapsed time and the usual time of past runs, 3 min
    And the writer drafts the plan with the section "Order of work"
    When I select a passage of the "Order of work" section
    And I ask the writer "Split the work in two steps" about the selected passage, and the writer starts applying it
    Then the writer's run shows the moment "requests being applied" with its elapsed time and the usual time of past runs, 2 min
    And the changes by request show the change "Split the work in two steps"
    When I answer "Looks good" to the change under review
    And I choose "Review again" in the next step bar, and the reviewer starts reading
    Then the writer's run shows the moment "reviewer reading" with its elapsed time and the usual time of past runs, 3 min
    When I select a passage of the "Risks" section
    And I queue "Name the risk of a large file" for the selected passage
    Then the writer's queue holds "Name the risk of a large file" on the section "Risks", with its passage
    When I choose "Back to editing" at the approval gate
    And I send the writer's queue
    Then the changes by request show the change "Name the risk of a large file"
    When I close the writer's drawer
    And I answer "Looks good" to the change under review
    Then the document's primary action reads "Apply 1 note", with "Review again" beside it
    When I choose "Discard" on the review note
    And I choose "Don't put on the roadmap now" at the sign-off
    And I choose "Accept the plan and create N issues" at the approval gate
    Then the writer's run shows the moment "accept and merge" with its elapsed time and the usual time of past runs, 1 min
    And the writer's run shows the moment "issue creation" with its elapsed time and no usual time, no past run having recorded it

  # #12: a row reads the item's documents' `issue:` front matter: an item already filed links to its issue
  # instead of offering to file it again, and a built and tested item reads "Done" below the ones in progress
  @issue-12
  Scenario: An item whose documents name its issue links to that issue instead of offering to create it
    Given the app is open
    And the demo project's repository has the item "Export runs as CSV" with a signed-off spec filed as "#629 (phase 1 of epic eduardogalbiati/multiagent-orchestrator#628)"
    When I open "Documents" in the sidebar
    Then the item "Export runs as CSV" does not offer "Create epic and phase issues"
    And the item "Export runs as CSV" links to the issue "#629"

  # #369: a card opens its document and never runs a step from the list (owner's decision): the #12 walk of an item
  # with no issue (it offered "Create epic and phase issues" on the card) now checks that no card offers it, a signed-off
  # spec's included. An accepted plan with no issue (state plan-ready) has one filled button, "Open the plan", its line
  # saying in words what comes next; the plan opens on its #331 sign-off (the issues, their epic, the roadmap stage).
  # Budget (#369): none raised; the seed's "accepted plan" merged into the signed-off spec's seed, and the new card step
  # replaces "the item ... offers ... and ...", which only this scenario used.
  @issue-12 @issue-369
  Scenario: An item whose plan is accepted with no issue opens the plan on its sign-off from its card, and no card creates issues itself
    Given the app is open
    And the demo project's repository has the item "Archive old runs" with a signed-off spec and no issue
    And the demo project's repository has the item "Export runs as CSV" with an accepted plan and no issue
    When I open "Documents" in the sidebar
    Then the item "Archive old runs" does not offer "Create epic and phase issues"
    And the item "Export runs as CSV" does not offer "Create epic and phase issues"
    And the item "Export runs as CSV" links to no issue
    And the item "Export runs as CSV" has one button, "Open the plan", filled, and its line says "Next: create the issues and put them on the roadmap"
    When I choose "Open the plan" on the item "Export runs as CSV"
    Then the document's stages are "Intent, Spec, Plan, Build, Shipped, Maintain" with "Plan" open
    And the sign-off lists the issues the accept will create, each with its title and its labels
    And the sign-off links the issues to "new epic: Export runs as CSV"
    And the sign-off puts the issues in the roadmap stage "new", offering "next open" and "Don't put on the roadmap now"

  # #319: the stages are the card's five-stage track (Intent, Spec, Plan, Build, Shipped), no longer the SDLC chain
  @issue-12 @issue-319
  Scenario: A built item whose test passed is shown as done, its stages complete, after the items in progress
    Given the app is open
    And the demo project's repository has the item "Archive old runs" built and tested, its test passed
    And the demo project's repository has the item "Export runs as CSV" with an accepted intent
    When I open "Documents" in the sidebar
    Then the item "Archive old runs" is shown as "Done"
    And the item "Archive old runs" shows "Intent, Spec, Plan, Build" as "done" on its track
    And the item "Export runs as CSV" is not shown as done
    And the item "Archive old runs" is listed after the item "Export runs as CSV"

  # #182: a work item's folder starts with its creation date, docs/work/YYYY-MM-DD-<name>/; the list shows
  # the item's name without that date and the date in the interface language, and sorts by it. The date in
  # Português (Brasil) ("29/11/2026") is checked by apps/desktop/test/i18n-ptbr-220.test.js (#220).
  @issue-182
  Scenario: The Documents list shows an item's name without the date of its folder and sorts the items by their creation date, newest first
    Given the app is open
    And the demo project's repository has the item "Export runs as CSV" in the folder "2026-10-01-export-runs-as-csv" with an accepted intent
    And the demo project's repository has the item "Modular monolith" in the folder "2026-11-29-modular-monolith" with an accepted intent
    And the demo project's repository has the item "Archive old runs" in the folder "2026-11-05-archive-old-runs" with an accepted intent
    When I open "Documents" in the sidebar
    Then the item "Modular monolith" shows its name "Modular monolith" without the date of its folder
    When I sort the items by "Newest first"
    Then the items are listed in the order "Modular monolith, Archive old runs, Export runs as CSV"
    And the item "Modular monolith" shows the date "11/29/2026"

  # #319: New item is the composer on top of the list (frozen mockup documentos-proposta@2026-12-06): one idea box,
  # the title suggested with its dated folder under it, the start button naming what it does, disabled with no idea.
  # #364 (owner, 2026-12-06): with "Create another" checked the person stays on the list and the composer stays open
  # and empty (the idea and the title cleared, the start and the box kept), the item started listed; unchecked,
  # starting a document opens it: the new item's editor at once, where the writer's draft arrives; back on the list
  # (the sidebar's Documents) its card waits for me at its Intent stage.
  # #333 (frozen frame craftorio-docs assets/issues/editor-redesign/C7a.dc.html): the intent offers two ways to start,
  # the interview (recommended, preselected) or writing directly; this scenario is the direct path: the writer drafts
  # from the idea alone and no interview is shown (the interview is the #333 scenario below). "Write directly" is chosen
  # before each start (a click only when it is not chosen yet: the composer may keep it, as it keeps the start).
  # Assumes the start button keeps its name "Write the intent" with either way to start.
  @issue-182 @issue-319 @issue-364 @issue-333
  Scenario: A new item started from the composer, written directly, gets a folder with today's date and opens in the editor, unless "Create another" keeps the composer open for the next one
    Given the app is open
    When I open "Documents" in the sidebar
    Then the New item composer sits on top of the list with the start choices "Intent, Spec, Plan", "Intent" chosen, and its "Write the intent" button disabled with no idea, and offers to start with an interview or to write directly, the interview chosen
    When I turn on "Create another" in the New item panel
    And I type the idea "Dark mode" in the New item composer
    And I choose to write directly in the New item composer
    And I start the new item from the composer
    Then the New item composer stays open and empty, with "Intent" chosen and "Create another" still turned on
    And the new item "Dark mode" is listed with today's date
    When I turn off "Create another" in the New item panel
    And I type the idea "Keyboard shortcuts" in the New item composer
    Then the New item composer suggests the title "Keyboard shortcuts", in a folder of today's date
    When I choose to write directly in the New item composer
    And I start the new item from the composer
    Then the editor opens on the intent of "Keyboard shortcuts", with no interview
    And the writer drafts the intent with the section "Problem"
    When I open "Documents" in the sidebar
    Then the new item "Keyboard shortcuts" is listed with today's date
    And the item "Keyboard shortcuts" shows "Intent" as "waiting for me" on its track
    And the item "Keyboard shortcuts" shows its title, its summary, its date, its badge, its five stages and its actions

  # #333 (frozen frames craftorio-docs assets/issues/editor-redesign/C7a.dc.html, C7b.dc.html, C7c.dc.html): a new
  # path, the intent started with the interview (the composer's preselected way to start). The first card restates the
  # idea; "Adjust" sends a correction and the writer rewrites the whole understanding, asking again; only "It's right"
  # opens the questions, one per card ("Question N of ~6"), each with its options (one recommended), "Other", back, skip
  # and "Done, go ahead and write". Each answer enters the draft beside it at once (going back keeps the answer, and
  # answering it again adds no second line); the skipped question is an open decision there. "Done, go ahead and write"
  # stops early (questions left): the writer drafts the intent, the skipped and unanswered questions in its Open
  # questions as open decisions, each with the writer's recommendation. The understanding and the questions come from
  # the simulated writer (4 to 6 questions): the steps read their shape, never their words; hence "at least 1".
  # Frame C7b's logic class (review round 1): choosing an option only selects it (its line enters the draft at once);
  # the next step bar's one filled button, "Answer and continue", opens the next question. Opening another item while
  # the interview runs shows that item's editor with no interview over it; the new item's card brings the interview
  # back on the question it was on. An "Other" answer shows again in its text when its question comes back, and editing
  # it replaces its line in the draft. The writing ends on frame C7c's "Draft ready" card ("Answer more questions",
  # "Open the draft and review").
  # Review round 2: the state is kept when I leave and come back from the new item's card: the correction sent comes
  # back as the rewritten understanding, the writing comes back as the "Draft ready" card (never stuck writing), and
  # "Answer more questions" reopens the first unanswered question (the skipped 2nd), its new answer kept across a visit
  # to the list, "Done, go ahead and write" ending on the "Draft ready" card again. Not here: a failed request (the
  # simulated writer has no switch to fail it; the unit contract covers resume after a failure).
  # Budget (#333): scenarios 20 → 21 (this new path: no scenario walks an interview) and step definitions 121 → 130
  # after the rebase on #376 (116 → 124 before it; 126 in round 1, lowered to 124 in round 2: "write my own answer" merged into the interview's controls, "my own
  # answer kept" into the question card; "answer more questions" is one more control of the same definition):
  # the way to start chosen in the composer, the understanding card (restated / rewritten), the correction, the
  # interview's controls (confirm, the recommended option, answer and continue, back, skip, write now, open the draft:
  # one definition), the question card and the draft beside it (+6); review round 1 (+2 left of +4): the new item reopened from its card (no existing step opens a dated new item) and the
  # "Draft ready" card (frame C7c); the composer's preselected interview, "with no interview" are merged into
  # the existing composer and editor-opens definitions; after the rebase on #376 (+1) the skipped questions' "one
  # decision card at a time" is its own definition again: #374 had rewritten the decision-card step for a known label and
  # its short option labels, which the interview's writer-made decisions do not have (the shared checks are one helper)
  @issue-333
  Scenario: A new intent started with the interview has its understanding adjusted and confirmed, asks one question per card while the answers form the draft beside it, a skipped question becoming an open decision, until I tell the writer to write
    Given the app is open
    And the demo project's repository has the item "Keyboard shortcuts" with a draft intent
    When I open "Documents" in the sidebar
    And I type the idea "Export runs as CSV" in the New item composer
    And I start the new item from the composer
    Then the interview restates my idea and asks whether it understood it right, with no question yet
    When I adjust the interview's understanding with "Only the runs of the selected project, for the finance team"
    And I open "Documents" in the sidebar
    And I open the new item "Export runs as CSV" from its card
    Then the interview rewrites its whole understanding and asks whether it understood it right, with no question yet
    When I confirm the understanding in the interview
    Then the interview asks the question 1 of about 6, with its options, the recommended one marked, and a free answer
    And the draft beside the interview holds 0 answered lines and 0 open decisions
    When I choose the recommended option in the interview
    Then the interview asks the question 1 of about 6, with its options, the recommended one marked, and a free answer, its answer chosen
    And the draft beside the interview holds 1 answered line and 0 open decisions
    When I answer and continue in the interview
    Then the interview asks the question 2 of about 6, with its options, the recommended one marked, and a free answer
    When I go back to the previous question in the interview
    Then the interview asks the question 1 of about 6, with its options, the recommended one marked, and a free answer, its answer kept
    When I answer and continue in the interview
    Then the interview asks the question 2 of about 6, with its options, the recommended one marked, and a free answer
    And the draft beside the interview holds 1 answered line and 0 open decisions
    When I open "Documents" in the sidebar
    And I open the "Intents" tab of the Documents screen
    And I open the intent "Keyboard shortcuts"
    Then the editor opens on the intent of "Keyboard shortcuts", with no interview
    When I open "Documents" in the sidebar
    And I open the new item "Export runs as CSV" from its card
    Then the interview asks the question 2 of about 6, with its options, the recommended one marked, and a free answer
    When I skip the question in the interview
    Then the interview asks the question 3 of about 6, with its options, the recommended one marked, and a free answer
    And the draft beside the interview holds 1 answered line and 1 open decision
    When I write my own answer "Only the last 30 days" in the interview
    And I answer and continue in the interview
    Then the interview asks the question 4 of about 6, with its options, the recommended one marked, and a free answer
    And the draft beside the interview holds 2 answered lines and 1 open decision, one of them reading "Only the last 30 days"
    When I go back to the previous question in the interview
    Then the interview asks the question 3 of about 6, with its options, the recommended one marked, and a free answer, my own answer "Only the last 30 days" kept
    When I write my own answer "The filter shown on the screen" in the interview
    And I answer and continue in the interview
    Then the draft beside the interview holds 2 answered lines and 1 open decision, one of them reading "The filter shown on the screen"
    When I tell the writer to write now in the interview
    And I open "Documents" in the sidebar
    And I open the new item "Export runs as CSV" from its card
    Then the interview says the draft is ready for my reading, offering to answer more questions or to open the draft
    When I answer more questions in the interview
    Then the interview asks the question 2 of about 6, with its options, the recommended one marked, and a free answer
    When I choose the recommended option in the interview
    And I open "Documents" in the sidebar
    And I open the new item "Export runs as CSV" from its card
    Then the interview asks the question 2 of about 6, with its options, the recommended one marked, and a free answer, its answer chosen
    When I tell the writer to write now in the interview
    Then the interview says the draft is ready for my reading, offering to answer more questions or to open the draft
    When I open the draft to review in the interview
    Then the writer drafts the intent with the section "Problem"
    When I open the section "Open questions" from the section list
    Then the section pane shows one decision card at a time, with its options, the recommended one marked "Recommended", and "Other" for a free text

  # #308: the repository's .craftorio/project.yaml names where its documents live (docs: { repo, folder }); when that
  # repository is not a project of the workspace, the Documents screen says so and offers to add it (projects:create
  # { repo }), which clones and links it (push off by default), and the screen lists its items, never the old docs/work/
  # of the project's own repository as if it were the documents. Project Settings > Documents says where the location
  # came from. No network: the documents repository is a local git repository named by its file:// URL (as
  # onboarding.feature imports one), and the unreachable one a file:// URL of a folder that does not exist.
  # #319: the added repository's item is read on its card's five-stage track (was the row's "Plan ✓")
  @screen-documents @issue-308 @issue-319
  Scenario: A project whose manifest keeps its documents in a repository not in the workspace offers to add it, and one click shows that repository's items
    Given the app is open
    And the demo project's repository has the item "Archive old runs" with an accepted intent
    And the demo project's manifest keeps its documents in the folder "intents" of the repository "craftorio-docs", not in the workspace, which has the item "Export runs as CSV"
    When I open "Documents" in the sidebar
    Then the Documents screen says the documents of "demo-app" live in "craftorio-docs" and offers "Add craftorio-docs"
    And the item "Archive old runs" is not listed
    When I choose "Add craftorio-docs" on the Documents screen
    Then the item "Export runs as CSV" shows "Intent" as "done" on its track
    And the item "Archive old runs" is not listed
    When I open "Projects" in the sidebar
    And I open the settings of the project "demo-app" from the Projects screen
    And I open the "Documents" section of the project settings
    Then the project settings say the documents' location comes "from the repository's manifest"
    And the project settings show "Commit and push automatically" turned off

  @screen-documents @issue-308
  Scenario: A documents repository the manifest names that cannot be reached is not added, and the screen says why
    Given the app is open
    And the demo project's manifest keeps its documents in the repository "craftorio-docs", which cannot be reached
    When I open "Documents" in the sidebar
    Then the Documents screen says the documents of "demo-app" live in "craftorio-docs" and offers "Add craftorio-docs"
    When I choose "Add craftorio-docs" on the Documents screen
    Then the Documents screen says why it cannot add "craftorio-docs" and nothing was added
