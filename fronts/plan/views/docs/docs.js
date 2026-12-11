/* global api */
// Documents screen (#647, Plan & Design › Documents, craftorio-docs intents/2026-10-31-write-doc/spec.md R1, R8-R13): the work
// items of the header's project, read from its repository's docs/work/ (the docs: channels,
// packages/engine/fronts/plan/channels/docs.js), each with its stage and its documents' status (and the
// write-doc runs in progress, reopened with their gate). New item starts the write-doc workflow
// (workflows/write-doc.yaml), whose worktree the service writes: the skeleton, the writer's draft,
// each request (the docs: channels take the runId); an accepted intent offers Write the spec. The editor draws the document
// in a sandboxed iframe without scripts (each block tagged with its source lines, data-src); a
// selection on the page becomes the chip above the writer's chat (AgentChat, agent-chat.js, pasted
// images too), and each request is a writer turn of the run's human_edit gate (run:request-edit)
// whose answer the service swaps into the source and its translation, one commit per request
// (docs:apply-request). The changes by request list those commits with their unreviewed queue (Mark
// reviewed, Undo this change); #366 the edit gate opens after the review (verdict "before your changes" once the text changed, Review again beside the sign-off), whose Accept intent / Sign off spec commits the front matter (docs:accept) before it answers the gate. #376 frame C5b: a plan's
// sign-off (DocsSignoff: preview, creating, done) takes the document's place (renderSignoff) and the next step bar
// holds its one accept; nothing is filed before that click. A Discovery card's Write a document (#649) and a Backlog issue's Enrich (#648) start their writer here too (writeDocForCard).
// #182 a new item (New item, writeDocForCard) is docs/work/<today>-<name>/ (DocModel.datedItem); docs-sort orders the list.
// #671 the screens follow the spec's mockups (craftorio-docs intents/2026-10-31-write-doc/images/): the list rows show their
// SDLC stage chain (#319: one centred column, the New item composer on top, docs-new-item.js (DocsNewItem), and the
// items as cards with their five-stage track, state badge, actions (docs-card-actions.js) and filters, DocModel.itemState); the
// editor has the item's six SDLC steps, the contents with each requirement, the toolbar (Edit / Diff /
// Preview, Versions; #332 no EN / PT switch: the document shows in Settings' documents language, the other following
// unseen, the English original read-only behind the toolbar's More menu, a lag line when the translation is behind: docs-language.js, DocsLanguage) and the writer panel (Apply now or Queue, Attach image)
// (living-doc, mock-2); each change by request is a versioned card whose detail holds Undo this change
// and Mark reviewed (mock-3); the review shows its score, its rubric checks and the anchored notes with
// Apply / Edit / Dismiss (mock-4); the approval gate is the sign-off panel (mock-5). Several writers is
// write-doc's Arena mode (#648); a reference screen (captures, phase 3) is shown disabled. The toolbar, the review and the sign-off markup live in docs-panels.js (DocsPanels); the Diff tab's page of a
// change (its touched sections, docs:read-at) in docs-diff.js (DocsDiff); the sections with their
// anchors and the reader's page in docs-page.js (DocsPage); the SDLC steps and the list's rows in
// docs-list.js (DocsList); #263 the toolbar's one primary action by the document's state in docs-primary.js (DocsPrimary); #308 a missing documents repository (docs:location) and its Add in docs-add-repo.js (DocsAddRepo).
// #650 (spec R16) the list has two tabs: Items and Intents (docs:intents, every docs/work/<item>/intent.md
// with its status and its link back to the maintain.md that opened it). The Maintain step reads the item's maintain.md (the incidents the Monitor and the Night watch
// record, the post-mortems) and never starts a writer; the document's mocks run in an opaque-origin
// iframe (DocsPage.mockFrame: sandbox allow-scripts, a CSP without network).
// #325 (model C, "review by sections") the editor fits the window: the document's `##` sections with their review
// state on the left (docs-sections.js, DocsSections; drawn with the writer's drawer by docs-section-view.js; the changes to review read from the unreviewed changes'
// touched sections), the chosen section on the right with its previous / next links, the person's one next step in
// the bottom bar (DocsPanels.nextStepBar, a status line saying why it is off) and the writer's chat in a drawer,
// closed until its button or a selected passage (the English or, #321, the pt-BR text) opens it; #322 every
// disabled control has a title saying what it waits for. #326 the writer's changes reviewed one at a time in the section pane (docs-changes.js, DocsChanges).
// #362 frame C1: the tabs One at a time / Whole document / Compare versions (the git view, with the changes by request),
// #566 (craftorio-docs assets/issues/documents-simple-flow) one flow: the steps on top (Intention, Spec, Plan, Roadmap;
// an approved one only shown), one main button per state (docs-primary.js), approving marks the writer's changes
// reviewed and writes the next document when the run ends, a failed review offers Review again / Go on without a
// review, the quiet actions in the ⋯ menu (Pause this document, Details), the writer's requests wait on their own.
// #327 the open decisions as option cards in the section pane, every answer recorded in one writer pass (docs-decisions.js, DocsDecisions); #374 frame C2: one card at a time, its rows in the section list, "Accept the recommendation" as the next step, a partial set recorded.
// #331 a plan's sign-off previews its issues, epic and roadmap stage, then shows them created (docs-signoff.js, DocsSignoff). #369 a card only opens its document (docs-card-actions.js); the next step is in front here.
// #364 an item started from the composer opens in the editor at once (unless its "Create another" is checked); the list
// shown, its items' runs redraw their cards (onRunEvent).
// #329 the review's score as a verdict coloured by quality above the document, its open notes listed apart and pinned to
// their sections (counted in the section list, "General" for an old review's), Apply / Edit / Discard each and "Apply N
// notes" as the bar's next step while any is open (docs-review.js, DocsReview); an intent's or a spec's approval gate
// has no sign-off panel over the document any more (DocsPanels.gateAnswers).
// #328 the drawer's header (×, Esc), the queue in context and the selection's Apply now / Queue (docs-writer.js, DocsWriter); the run's moments in the next step bar (docs-run.js, DocsRun). #333 an intent's interview before its draft (docs-interview.js, DocsInterview: its step, gate and bar).
// Registers itself with registerView (view-registry.js); uses app.js globals ($, esc, state, api,
// errMsg, openModal, closeModal, showToast, showView, confirmDialog), markdownHtml (artifact-render.js),
// DocModel (packages/shared/doc-model.js), CurrentProject and AgentChat.
(() => {
  const FILE = 'write-doc.yaml';
  const slugOf = (title) => window.DocModel.itemName(title); // read when called: the module may load later
  const { SDLC, acceptedStatus, docFile, fileName, itemFolder, statusBadge, statusLabel, stepOfDoc } = window.DocsList;

  // open: the document in the editor { item, doc, data (docs:read), runId, base (the commit the
  // run started from, docs:changes'), gate (the run's waiting approval.requested), changes,
  // unreviewed, notes and checks (the reviewer's), messages, selection, requesting (a request in
  // flight), tab (edit | diff | preview), lang (en | pt), source (the markdown shown), mode (now |
  // queue), queue (the queued requests), pendingNotes (applied at the next edit gate), changeOpen,
  // #325 section (the chosen section's index), reviewed (the section ids marked reviewed: none is kept yet), #327 answers, decisionFocus, pendingDecisions (docs-decisions.js), #328 drawer, queueEditing (docs-writer.js), events, pastRuns (docs-run.js) }
  // #650 view: the list's tab (items | intents), intents: docs:intents' rows; #182 sort: the Items' order (oldest | date)
  // #319 filter: the cards' filter group (all | you | running | done | stopped)
  const docs = { projectId: null, items: [], intents: [], view: 'items', sort: 'oldest', filter: 'all', seq: 0, open: null, chat: null, busy: false, early: [] };

  const projectFolder = () => (state.projects || []).find((p) => p.id === docs.projectId)?.folder || null;
  const projectRepo = () => (state.projects || []).find((p) => p.id === docs.projectId)?.repo || null; // #376 the sign-off's rows
  const listError = (msg) => { $('#docs-list-error').textContent = msg || ''; };
  const editorError = (msg) => { const p = $('#docs-editor-error'); if (p) p.textContent = msg || ''; };
  // #671 the header's project, also before the app's start has listed the projects
  const currentProjectId = async () => (await (window.CurrentProject?.resolve?.() ?? window.CurrentProject?.get?.())) || null;

  // ---- the list ---------------------------------------------------------------------------------
  async function refresh() {
    const seq = ++docs.seq;
    docs.projectId = await currentProjectId();
    let [items, intents, location, error] = [[], [], null, '']; // #308 location: docs:location's answer
    if (docs.projectId) {
      try {
        [items, intents, location] = await Promise.all([api.listDocItems(docs.projectId), api.listDocIntents?.(docs.projectId) ?? [], api.docsLocation?.(docs.projectId) ?? null]);
      } catch (e) { error = errMsg(e); }
    }
    if (seq !== docs.seq) return; // a newer refresh answers
    docs.location = location || null;
    docs.items = items || [];
    docs.intents = Array.isArray(intents) ? intents : [];
    listError(error);
    renderList();
    const box = $('#docs-intents');
    if (box) box.innerHTML = DocsList.intentsHtml(docs.intents, docs.projectId);
    DocsList.applyView(docs.view);
  }

  // #650 an intent opens in the editor, with its write-doc run if any (#263 a draft starts no writer)
  async function openIntent(item) {
    if (docs.busy) return;
    const row = docs.intents.find((i) => i.item === item);
    const it = docs.items.find((i) => i.item === item);
    const runId = DocsList.runOf(it, 'intent');
    docs.busy = true;
    try {
      await openDoc(item, 'intent', runId);
      const o = docs.open;
      if (!o || o.item !== item) return;
      o.title = row?.title || it?.title || window.DocModel.itemLabel(item);
    } catch (e) {
      editorError(errMsg(e));
    } finally { docs.busy = false; }
  }

  // #670: the Product Owner proposes the epic and one issue per phase of a signed-off spec, each
  // screen task with its mockup, and checks that every mockup in scope has an issue (the Backlog's drawer);
  // #369 `request`: an accepted plan's sign-off with no run (its issues, language, epic and stage, docs-signoff.js)
  async function proposeIssues(item, request = null) {
    // the drawer plans for the Backlog's project: this item's, before the Backlog has loaded it
    window.BacklogActions?.focusProject?.(docs.projectId);
    showView('backlog');
    await window.BacklogPO?.ask(request || `Create the epic and one issue per phase from the signed-off spec ${itemFolder(docs.items.find((i) => i.item === item), item, docs.open?.item === item ? docs.open.data?.source?.file : null)}spec.md: every screen task names and embeds its mockup.`);
  }

  // the editor's Create the issues: an accepted plan with no run files its sign-off's request ('' asks nothing), any other document the spec's
  function fileIssues(o) { const request = signoff.request(o); return request === '' ? undefined : proposeIssues(o.item, request); }

  function renderList() {
    const project = (state.projects || []).find((p) => p.id === docs.projectId) || null; // #12 the issue links' page
    // #308 a missing documents repository: its notice and no New item, never docs/work/
    const notice = DocsAddRepo.notice(docs.projectId, docs.location, project?.name);
    // #319 the filters with their counts and the track's legend, above the cards (none with the notice)
    $('#docs-lead').textContent = t('docs.lead', { folder: docs.location?.folder || 'docs/work' }); // #259/#302 where they live
    const tools = $('#docs-list-tools');
    if (tools) tools.innerHTML = notice || !docs.projectId || !docs.items.length ? '' : DocsList.filtersHtml(window.DocModel.filterCounts(docs.items), docs.filter) + DocsList.legendHtml();
    $('#docs-list').innerHTML = notice || DocsList.itemsHtml(docs.items, docs.projectId, project, docs.sort, { filter: docs.filter, pinned: window.DocsNewItem?.pinned?.() });
  }

  function onListClick(e) {
    if (DocsAddRepo.click(e, refresh)) return undefined;
    // #319 a card's action: docs-card-actions.js (DocsCardActions)
    const action = e.target.closest('[data-action]');
    if (action && !action.disabled) return DocsCardActions.run(action.dataset.action, docs.items.find((i) => i.item === action.dataset.item), { openDoc });
    const open = e.target.closest('[data-docs-open]');
    if (open) return openDoc(open.dataset.item, open.dataset.docsOpen, open.dataset.run || null);
    return undefined;
  }

  // #319 a filter (on #docs-list-area: the filters are drawn above the list) shows that group only
  function onFilterClick(e) {
    const f = e.target.closest?.('[data-docs-filter]')?.dataset?.docsFilter || e.target?.dataset?.docsFilter;
    if (!f) return;
    docs.filter = ['you', 'running', 'done', 'stopped'].includes(f) ? f : 'all';
    renderList();
  }

  // A new document: its write-doc run creates the skeleton in the run's worktree, drafts and edits it; `writers`: Arena mode (#648)
  async function startDoc(item, doc, title, writers = null) {
    if (docs.busy) return;
    docs.busy = true;
    listError('');
    try {
      await openDoc(item, doc, null, { creating: true }); // creating: its run writes the skeleton, the first read has nothing yet
      Object.assign(docs.open, { title: title || docs.open.title || item, writers });
      await startWriter();
      refresh();
    } catch (e) {
      listError(errMsg(e));
    } finally { docs.busy = false; }
  }

  // The write-doc run of a document → its startRun answer { runId }; folder: the project's (none: left out)
  async function runWriter(projectId, folder, { item, doc, title, writers, prompt, issue, interview }) { // #333 interview: the composer's way to start
    const inputs = { ...(folder ? { project_path: folder } : {}), item, document: doc, title: title || item, ...(writers ? { writers } : {}), ...(prompt ? { prompt } : {}), ...(interview === true ? { interview: true } : {}) };
    if (language.preferred() === 'pt') inputs.docs_translation = 'pt-BR'; // #580 the person reads documents in pt-BR: the writer keeps the translation
    // the run starts from and merges into the project's default branch (main, master, develop…)
    const hints = await api.projectInputHints?.(projectId).catch(() => null);
    if (hints?.defaultBranch) inputs.base_branch = hints.defaultBranch; // an issue's run records it (run.issues)
    // #805 baseChoice: this screen does not ask about a local base behind origin: a toast and the run's log say it
    const payload = { file: FILE, inputs, mock: !!state.simulationOnly, projectId, baseChoice: 'continue', ...(issue ? { issues: [issue] } : {}) };
    if (payload.mock && window.e2eDocsMockSequences) { payload.mockSequences = window.e2eDocsMockSequences; delete window.e2eDocsMockSequences; } // #566 an E2E's simulated failure, once
    const out = await api.startRun(payload); // an ended run of the issue kept commits (#112, #170): from scratch or nothing (null)
    const run = !out?.kept ? out : (await keptWorkDialog(out.kept) === 'scratch' ? await api.startRun({ ...payload, confirmed: true }) : null);
    if (run?.baseCheck) baseStartedToast(run.baseCheck);
    return run;
  }

  async function startWriter() {
    const o = docs.open;
    const folder = projectFolder();
    if (!o || !folder) { editorError(t('docs.the_project_has_no_folder')); return; }
    o.starting = true;
    docs.early = [];
    renderGate();
    try {
      const out = await runWriter(docs.projectId, folder, o);
      if (docs.open !== o || !out) return; // no out: the owner kept the ended run's work
      o.runId = out.runId;
      const early = docs.early.splice(0).filter((ev) => ev.run_id === o.runId); // first events may come before startRun answers
      for (const ev of early) await onRunEvent(ev);
    } catch (e) {
      editorError(errMsg(e));
    } finally { o.starting = false; o.creating = false; }
    renderGate();
  }

  // ---- the editor ---------------------------------------------------------------------------------
  // runId: the write-doc run in progress on this document (the list's), its waiting gate found again
  async function openDoc(item, doc, runId, { creating = false, projectId = null } = {}) {
    docs.projectId = projectId || (await currentProjectId()) || docs.projectId;
    // opened before the list was read (DocsActions); the writer panel drawn in the saved language
    if (!docs.items.length && docs.projectId) docs.items = (await api.listDocItems(docs.projectId).catch(() => [])) || [];
    if (!docs.chat) mountChat();
    docs.open = {
      item, doc, data: null, runId: runId || null, creating, base: null, gate: null, changes: [], unreviewed: [], notes: [], checks: [], messages: [], selection: null, problems: [],
      tab: doc === 'maintain' ? 'preview' : 'edit', /* #650 maintain.md: no writer, opens whole */ lang: language.preferred(), original: false, moreOpen: false, source: false, mode: 'now', queue: [], pendingNotes: [], changeOpen: null,
      section: 0, reviewed: [], answers: {}, decisionFocus: null, pendingDecisions: null, drawer: { panel: 'closed', back: null }, queueEditing: null, events: [], pastRuns: null,
      // #369 any document opened from its card keeps its item's title (its sign-off, its epic)
      title: (docs.intents || []).find((i) => i.item === item)?.title || docs.items.find((i) => i.item === item)?.title || undefined,
    };
    notes.restore(docs.open); // #329 the notes a request in flight could not send once this document was left
    $('#docs-list-area').classList.add('hidden');
    $('#docs-editor-area').classList.remove('hidden');
    setDrawer(false); interview.clear(); // #333 never the last document's interview on this one
    $('#docs-editor').dataset.stage = doc;
    editorError('');
    docs.chat?.setMessages([]);
    if (runId) await restoreGate(docs.open);
    if (docs.open) run.load(docs.open); // #328 the run's events so far and the past runs' usual durations
    await reload(); if (docs.open) interview.render(docs.open); // #333 its run's interview, kept while it lasts
  }

  async function restoreGate(o) {
    try {
      const run = (await api.listActiveRuns?.() || []).find((r) => r.runId === o.runId);
      if (docs.open !== o) return;
      if (!run) { DocsPrimary.forgetRun(o, docs.items); await refresh(); return; }
      const g = (run.gates || [])[0];
      if (g && !interview.event(o, { ...g, type: 'approval.requested' })) o.gate = g.edit || g.step_id !== 'edit' ? g : { ...g, edit: { agent: 'writer' } }; // #333 the interview's gate is its own
    } catch (e) { editorError(errMsg(e)); }
  }

  function closeDoc() {
    docs.open = null; run.stop(); interview.clear();
    $('#docs-editor-area').classList.add('hidden');
    $('#docs-list-area').classList.remove('hidden');
    refresh();
  }

  // The document, its translation and its changes read again (after a draft, a request, an undo).
  async function reload() {
    const o = docs.open;
    if (!o) return;
    try {
      const [data, ch] = await Promise.all([
        api.readDoc(docs.projectId, o.item, o.doc, o.runId).catch((e) => {
          // a new item's run has not written its skeleton yet: the writer is working
          if (o.runId || o.starting || o.creating) return null;
          throw e;
        }),
        api.listDocChanges(docs.projectId, o.item, o.doc, o.base, o.runId),
      ]);
      if (docs.open !== o) return;
      editorError('');
      o.data = data;
      o.changes = ch.changes || [];
      o.unreviewed = ch.unreviewed || [];
      o.base = o.base || ch.base || null;
      const rec = DocsChanges.recorded(o.reviewVisit, ch); // #366 the verdict kept (a document opened after its review), the commits it read
      if (rec.show) { o.reviewVisit = rec.show.visit; showReview(o, rec.show.output); } o.reviewedChanges = rec.reviewed || o.reviewedChanges;
      if (!o.original || !language.more(o)) { o.original = false; o.lang = o.data?.translation ? language.preferred() : 'en'; } // #332 no pt-BR text yet: the English one; the preference changed, no original to show
    } catch (e) { editorError(errMsg(e)); }
    renderEditor();
  }

  // the changes still in the document, oldest first; the draft is v1, each request the next version
  const liveChanges = (o) => o.changes.filter((c) => !c.undone);
  const versionOf = (o) => liveChanges(o).length + 1;
  const stepName = (doc) => SDLC[stepOfDoc(doc)]?.name() || '';

  function renderEditor() {
    const o = docs.open;
    if (!o) return;
    renderHead();
    renderSections();
    renderToolbar();
    renderReader();
    review.render(); decisions.render();
    renderChip();
    renderChanges();
    renderNotes();
    renderGate();
  }

  // #671 the title bar (mock-2) and the item's SDLC steps (living-doc.jpg)
  function renderHead() {
    const o = docs.open;
    if (!o) return;
    const status = o.data?.status || 'draft';
    const it = docs.items.find((i) => i.item === o.item);
    const title = it?.title || o.title || window.DocModel.itemLabel(o.item);
    const docOf = (doc) => (it?.docs || []).find((d) => d.doc === doc);
    const roadmapDone = (o.doc === 'plan' && !!o.signoffFiled) || DocsPrimary.hasIssues(it);
    // #566 Intention, Spec, Plan, Roadmap, each with its state (the open one's: DocsPrimary.stepState); #376 skipped ones
    // #566 the Roadmap step open (o.atRoadmap): the plan's issues just created, or the step chosen on top
    const steps = DocsPanels.stepper({ current: o.atRoadmap ? 'roadmap' : o.doc, state: o.atRoadmap ? 'roadmap-done' : DocsPrimary.stepState(o, run.moment(o)), has: (doc) => !!docOf(doc) || doc === o.doc, approved: (doc) => DocsList.isAcceptedStatus(doc, docOf(doc)?.status), roadmapDone });
    const version = `${esc(docFile(o.doc))} · v${versionOf(o)}${o.gate?.edit ? ` · ${t('docs.pill_editing')}` : ''}`; // i18n-ignore
    const folder = itemFolder(it, o.item, o.data?.source?.file); // #264 the documents' real folder
    $('#docs-editor-head').innerHTML = `
      <div class="docs-titlebar" data-testid="doc-titlebar">
        <button type="button" class="btn sm ghost docs-back" data-docs-back aria-label="${t('docs.back_to_the_list')}" title="${t('docs.back_to_the_list')}">${window.Icons.icon('arrow-left')}</button>
        <span class="docs-titlebar-text" title="${esc(title)}">${t('docs.documents')} · ${esc(title)}</span>
        ${statusBadge(status, 'doc-status', 'docs-head-status')}
        <span class="mono muted small docs-version" data-testid="doc-version" title="${esc(o.data?.source?.file || '')}">${version}</span>
        <span id="docs-more-box" class="docs-more-box"></span>
      </div>
      <div class="docs-itemhead">
        <div class="docs-itemhead-name">
          <b title="${esc(title)}">${esc(title)}</b>
          <span class="mono muted small" data-testid="doc-folder" title="${esc(folder)}">${esc(folder)}</span>
        </div>
        <ol class="docs-stepper" data-testid="doc-stepper">${steps}</ol>
      </div>`; // i18n-ignore
    renderMore();
  }

  // the markdown shown in the reader and the contents: the source or, in PT, its translation
  const shownMarkdown = (o) => (o.lang === 'pt' && o.data?.translation ? o.data.translation.markdown : o.data?.source?.markdown) || '';
  // the sections of the document with their anchors (docs-page.js)
  const outline = (md, doc) => DocsPage.outline(md, doc);

  // a review note's anchor ("costs", "#spec-r2") matches a section's id, key or slug
  const noteKey = (anchor) => String(anchor || '').replace(/^#/, '');
  const matchesNote = (sec, doc, anchor) => {
    const a = noteKey(anchor);
    return a === sec.id || a === sec.key || a === sec.slug || `${doc}-${a}` === sec.id;
  };

  // ---- #325 the sections and the writer's drawer (docs-section-view.js) ----------------------------
  function setDrawer(open) { showDrawer(open); if (docs.open) renderSignoff(docs.open); } // #376 the plan's sign-off gives the document back (or takes its place again)
  const { changeRanges, chooseSection, drawerOpen, loadDiff, renderSections, sectionAt, sectionsOf, setDrawer: showDrawer } = DocsSectionView.create({
    docs, shownMarkdown, liveChanges, kicker: (o) => `${stepName(o.doc)} · ${docFile(o.doc)}`, renderDiff, renderReader, renderToolbar, // i18n-ignore
    pendingBySection: (o) => review.pendingBySection(o), notesBySection: (o, list) => notes.bySection(o, list), renderReview: () => { review.render(); decisions.render(); renderGate(); } });
  const review = DocsChanges.create({ docs, liveChanges, shownMarkdown, sectionAt, renderChip, setDrawer, accept: (c) => markReviewed(c), reload: () => reload(), editorError: (m) => editorError(m), showTab: (tab) => showTab(tab) }); // #326 one change at a time
  const decisions = DocsDecisions.create({ docs, sectionsOf, sectionAt, renderGate, reload: () => reload(), startWriter: () => startWriter(), editorError: (m) => editorError(m), chooseSection, renderSections, showTab: (tab) => showTab(tab) }); // #327, #374 a decision's row
  const signoff = DocsSignoff.create({ docs, render: () => renderGate(), error: (m) => editorError(m), showView: (v) => showView(v), refresh: () => refresh(), repo: projectRepo, repoLanguage: () => (state.projects || []).find((p) => p.id === docs.projectId)?.manifest?.language || null }); // #331 a plan's issues; #420 the repository's content language
  const notes = DocsNotes.create({ docs, outline, sectionsOf, sectionAt, matchesNote, noteKey, renderSections, renderGate, renderChip, setDrawer, sendFromView, answerGate, yesNoGate: (g) => DocsPrimary.yesNoGate(g), editorError, stale: (o) => DocsChanges.changedSince(liveChanges(o), o.reviewedChanges), readOnly: (o) => language.readOnly(o) }); // #329; #366 stale: changed since the verdict; #332
  const run = DocsRun.create({ docs, render: () => { renderHead(); renderGate(); } }); // #328 the run's moments; #566 the step's state on top
  const language = DocsLanguage.create({ docs, liveChanges, renderToolbar, settings: () => (typeof state !== 'undefined' ? state.settings : null), // #332
    redraw: (on) => { if (on) setDrawer(false); renderSections(); review.render(); decisions.render(); renderChip(); renderReader(); renderNotes(); renderDiff(); renderGate(); } });
  const writer = DocsWriter.create({ docs, moment: (o) => run.moment(o), setDrawer, drawerOpen, applyQueue: () => applyQueue(), refreshChat: () => docs.chat?.refresh?.(), readOnly: (o) => language.readOnly(o) }); // #328; #332 readOnly
  const interview = DocsInterview.controller({ docs, renderGate: () => renderGate(), error: (m) => editorError(m), reload: () => reload(), moment: (o) => run.html(o).hint }); // #333

  // #671 the toolbar of mock-2: the view tabs, the Markdown source and Versions; #332 the More menu with the original,
  // the original's banner and the translation's lag (frames C6, C6b)
  function renderToolbar() {
    const o = docs.open;
    const box = $('#docs-toolbar-box');
    if (!o || !box) return;
    box.innerHTML = window.DocsPanels.toolbar({ tab: o.tab, source: o.source, more: language.more(o), original: o.original, lag: language.lag(o) });
    $('#docs-editor-body')?.classList.toggle('docs-mode-diff', o.tab === 'diff');
    renderMore();
  }
  // #566 the ⋯ menu in the title bar (DocsLanguage.renderMore): Pause while a run writes it, Details at a gate
  const renderMore = () => docs.open && language.renderMore($('#docs-more-box'), docs.open, { pause: !!docs.open.runId, details: !!docs.open.gate && !DocsPrimary.yesNoGate(docs.open.gate) });

  // the reader's page (docs-page.js), in a sandboxed iframe without scripts: #325 the chosen section only (the
  // whole file in Markdown source), the blocks changes still to review touched marked
  function renderReader() {
    const frame = $('#docs-reader');
    const o = docs.open;
    if (!frame || !o) return;
    const list = sectionsOf(o);
    const sec = list[sectionAt(o, list)] || null;
    const changed = changeRanges(o) || [];
    o.drawnChanges = JSON.stringify(changed);
    // #362 Whole document (the preview tab, frame C1): the whole text with the changes marked
    frame.srcdoc = DocsPage.html(shownMarkdown(o), { doc: o.doc, kicker: `${stepName(o.doc)} · ${docFile(o.doc)} · v${versionOf(o)}`, source: o.source, range: o.tab === 'preview' ? null : sec, changed }); // i18n-ignore
    renderMocks(); notes.renderFloat(); // #374 the section's notes over the reader (docs-notes.js)
  }

  // #650 the document's ```html mock blocks, each running in its own opaque-origin frame (DocsPage.mockFrame);
  // #325 the chosen section's
  function renderMocks() {
    const box = $('#docs-mocks');
    const o = docs.open;
    if (!box || !o) return;
    const secs = sectionsOf(o);
    const list = o.source ? [] : DocsPage.mocks(secs[sectionAt(o, secs)]?.text ?? shownMarkdown(o));
    box.classList.toggle('hidden', !list.length);
    DocsPage.mountMocks(box, list.length
      ? `<div class="docs-section-head"><h3>${t('docs.mocks')}</h3><span class="muted small">${t('docs.mocks_help')}</span></div>${list.map((m) => DocsPage.mockFrame(m.html, { title: t('docs.mock_title', { title: m.title }) })).join('')}`
      : '');
  }

  // A selection on the page: the block it starts in (its data-src) and its text, for the chip. The Edit
  // tab's text maps back to the lines a request replaces: the English source's, or (#321) the pt-BR
  // text's, which DocModel.selectionPayload maps to the source's lines. #325 it opens the writer's drawer.
  function onReaderSelect() {
    const o = docs.open;
    const doc = $('#docs-reader')?.contentDocument;
    const sel = doc?.getSelection?.();
    if (!o?.data || !sel || sel.isCollapsed || o.tab !== 'edit' || o.source || o.original) return; // #332 the original is read-only
    const node = sel.getRangeAt(0).startContainer;
    const block = (node.nodeType === 1 ? node : node.parentElement)?.closest('[data-src]');
    if (!block) return;
    const file = o.lang === 'pt' && o.data.translation ? o.data.translation.file : o.data.source.file;
    o.selection = { file, src: block.dataset.src, text: sel.toString().trim(), title: sectionTitle(block) };
    renderChip();
    setDrawer(true);
    docs.chat?.refresh?.();
  }

  // the heading above a block (the section the selection is in)
  function sectionTitle(block) {
    for (let el = block; el; el = el.previousElementSibling) if (/^H[1-6]$/.test(el.tagName)) return el.textContent;
    return '';
  }

  // #322 what a disabled Send waits for ('' when it can send): the chat's title on Send, shown under the chip too
  function sendWhy(o) {
    if (!o) return '';
    if (o.requesting || o.answering) return t('docs.primary_wait_request');
    if (o.mode === 'queue' ? !o.data : !o.gate?.edit) return t('docs.the_writer_is_not_waiting');
    return o.selection ? '' : t('docs.select_a_passage_on_the_page');
  }

  function renderChip() {
    const box = $('#docs-chip');
    const s = docs.open?.selection;
    if (!box) return;
    if (docs.open) writer.syncMode(docs.open); // #566 the moment's mode first: the reason below reads it
    const why = sendWhy(docs.open);
    box.innerHTML = `<span class="muted small docs-chip-label">${t('docs.selected')}</span>${s ? `
      <span class="docs-chip" data-testid="doc-selection-chip" title="${esc(s.text)}">
        <span class="badge">${esc(s.title || t('docs.selection'))}</span>
        <span class="docs-chip-text">${esc(s.text)}</span>
        <button type="button" class="docs-chip-x" data-docs-unselect aria-label="${t('docs.clear_the_selection')}">${window.Icons.icon('close')}</button>
      </span>` : ''}${why || !s ? `<p class="muted small" data-testid="doc-send-why">${esc(why || t('docs.select_a_passage_on_the_page'))}</p>` : ''}`;
    writer.render(); // #328 the drawer's header, the selection's Apply now / Queue, the queue
  }

  // One request: a writer turn of the edit gate with the selection payload, its answer swapped into
  // both files as one commit. #671: in Queue mode the request waits in the queue instead.
  async function sendRequest(text, attachments) {
    const o = docs.open;
    if (o?.mode === 'queue') {
      if (!o.selection) return { ok: false, error: t('docs.select_a_passage_first') };
      if (!String(text || '').trim()) return { ok: false, error: t('docs.queue_needs_text') }; // the chat keeps the images
      // #328 the request with the passage and the drawer header's section (in the language read); applyQueue reads the raw selection again
      const payload = window.DocModel.selectionPayload({ selection: o.selection, source: o.data.source, translation: o.data.translation });
      const req = DocsWriter.requestFor({ text, selection: { ...payload, passage: o.selection.text }, markdown: o.data.source.markdown });
      o.queue = DocsWriter.add(o.queue, { ...req, section: o.selection.title || req.section, selection: o.selection, attachments: attachments || [] });
      o.selection = null;
      renderChip();
      return { messages: o.messages };
    }
    if (!o?.gate?.edit || !o.runId) return { ok: false, error: t('docs.the_writer_is_not_waiting') };
    if (!o.selection) return { ok: false, error: t('docs.select_a_passage_first') };
    const payload = window.DocModel.selectionPayload({ selection: o.selection, source: o.data.source, translation: o.data.translation });
    const prompt = [
      `Request: ${text}`,
      `Selection (${payload.anchor}, lines ${payload.lines.start}-${payload.lines.end} of ${payload.file}):`,
      JSON.stringify(payload),
      `Answer source_text with the lines that replace these lines, ${o.data.translation ? 'translation_text with the same lines in its translation, ' : ''}reply with one sentence.`,
    ].join('\n');
    o.messages = [...o.messages, { role: 'user', text, ts: new Date().toISOString() }];
    // the gate waits for this request's commit: Review again and the sign-off are off until then
    o.requesting = true;
    decisions.render(); renderGate(); // #374 the record button off, with its reason
    try {
      const images = await savedImages(attachments);
      const turn = await api.requestEdit(o.runId, o.gate.approval_id, prompt, images.length ? images : undefined);
      const out = turn?.output || {};
      if (typeof out.source_text !== 'string') throw new Error(t('docs.the_writer_gave_no_text'));
      const tr = o.data.translation ? window.DocModel.alignedLines(o.data.source.markdown, o.data.translation.markdown, payload.lines) : null;
      const done = await api.applyDocRequest(docs.projectId, o.item, o.doc, `req-${Date.now()}`, text, { lines: payload.lines, text: out.source_text },
        tr && typeof out.translation_text === 'string' ? { lines: tr, text: out.translation_text } : null, o.runId);
      if (docs.open !== o) return { messages: o.messages };
      o.problems = done.problems || [];
      o.selection = null;
      o.changeOpen = null;
      // #569 the lines already said it: nothing changed, the request is covered and the chat says so
      const covered = !!done.unchanged;
      const reply = [out.reply || turn.text || '', covered ? t('docs.request_already_covered') : ''].filter(Boolean).join('\n\n');
      o.messages = [...o.messages, { role: 'agent', text: reply, ts: new Date().toISOString() }];
      o.requesting = false;
      await reload();
      return { messages: o.messages, ...(covered ? { covered } : {}) };
    } catch (e) {
      o.messages = o.messages.slice(0, -1);
      return { ok: false, error: errMsg(e) };
    } finally {
      if (o.requesting) { o.requesting = false; decisions.render(); renderGate(); }
    }
  }

  // The chat's pasted images ({ name, dataUrl }) saved as files (clipboard:saveImage, as PasteImage
  // does), the { path, name } run:request-edit reads
  async function savedImages(attachments) {
    const out = [];
    for (const a of attachments || []) {
      if (a?.path) { out.push({ path: a.path, name: a.name }); continue; }
      const url = String(a?.dataUrl || '');
      if (!url.includes(',')) continue;
      const saved = await api.clipboardSaveImage(url.slice(url.indexOf(',') + 1), a.name || 'image.png');
      out.push({ path: saved.path, name: saved.name || a.name });
    }
    return out;
  }

  // ---- #671 the writer panel's controls (mock-2); #328 the queue is docs-writer.js's ---------------------
  // A request sent without the text box (a queued one, a review note), drawn in the writer's chat;
  // its answer ({ ok: false, error } on a failure) says whether it was applied
  async function sendFromView(text, attachments) {
    const o = docs.open;
    docs.chat?.update?.({ busy: true });
    const res = await sendRequest(text, attachments);
    docs.chat?.update?.({ busy: false, messages: o.messages, error: res?.ok === false ? res.error : '' });
    return res;
  }

  // The queued requests sent one by one, from the end of the document up, so that each request's
  // lines are still where its selection found them; one that fails stays queued with its error
  async function applyQueue() {
    const o = docs.open;
    if (!o || !writer.sendOf(o).ok) return; // #328 at the edit gate, no moment running
    o.mode = 'now';
    // #321 a pt-BR selection's src is the translation's line: order by the source's line (selectionPayload's rule)
    const start = (q) => {
      try {
        return window.DocModel.selectionPayload({ selection: q.selection, source: o.data.source, translation: o.data.translation }).lines.start;
      } catch { return Number(String(q.selection?.src || '0').split('-')[0]); }
    };
    const list = [...o.queue].sort((a, b) => start(b) - start(a));
    for (const q of list) {
      if (docs.open !== o || !o.gate?.edit) break;
      o.selection = q.selection;
      q.sending = true; // #566 the waiting message gives way to the sent one
      const res = await sendFromView(q.text, q.attachments);
      q.sending = false;
      if (res?.ok === false) q.error = res.error;
      else o.queue = o.queue.filter((x) => x !== q);
      docs.chat?.setMessages?.(o.messages);
    }
    o.selection = null;
    renderChip();
  }

  function attachImages(files) {
    for (const file of [...(files || [])]) {
      const r = new FileReader();
      r.onload = () => docs.chat?.addAttachment({ name: file.name || 'image.png', type: file.type, size: file.size, dataUrl: r.result });
      r.readAsDataURL(file);
    }
  }

  // ---- the changes by request (#671: mock-3) -----------------------------------------------------
  // the change whose page is open: the one clicked, else the newest unreviewed one, else the newest
  function openChange(o) {
    const list = liveChanges(o);
    return list.find((c) => c.commit === o.changeOpen) || [...DocsChanges.toReview(list, o.unreviewed)].pop() || list[list.length - 1] || null;
  }

  // #326 the commits still to review (DocsChanges.toReview: a chosen option enters reviewed)
  const toReviewIds = (o) => DocsChanges.toReview(liveChanges(o), o.unreviewed).map((c) => c.commit);

  function renderChanges() {
    const o = docs.open;
    const box = $('#docs-changes');
    if (!o || !box) return;
    // #362 frame C1: the changes by request are the git view's (Compare versions), never under the sections
    box.innerHTML = o.tab === 'diff' ? DocsDiff.cards({ list: liveChanges(o), open: openChange(o), unreviewed: toReviewIds(o), problems: o.problems }) : '';
    renderDiff();
  }

  // a view tab (#362 One at a time, Whole document, Compare versions): a selection only lives in One at a time
  function showTab(tab) {
    const o = docs.open;
    o.tab = tab; o.selection = tab === 'edit' ? o.selection : null;
    renderToolbar(); renderReader(); review.render(); decisions.render(); renderGate(); renderChanges(); renderChip();
    docs.chat?.refresh?.();
  }

  // The Diff tab's page (mock-3): the open change's head and actions, the sections it touched (read
  // at the change and its parent, docs:read-at, once per change: loadDiff) and the footnote
  function renderDiff() {
    const o = docs.open;
    const box = $('#docs-diff');
    if (!o || !box) return;
    const c = openChange(o);
    if (!c) { box.innerHTML = ''; return; } // #518 the changes list (DocsDiff.cards) says "No change yet", once
    o.diffs = o.diffs || {};
    if (o.tab === 'diff') loadDiff(o, c);
    const v = liveChanges(o).indexOf(c) + 2;
    box.innerHTML = DocsDiff.panel({
      doc: o.doc,
      from: v - 1,
      to: v,
      file: fileName((c.files || []).find((f) => /\.md$/.test(f) && !/\.pt-BR\.md$/.test(f)) || docFile(o.doc)),
      subject: c.subject,
      commit: c.commit,
      canUndo: !!o.runId && !o.original, // #332 the read-only original: no Undo, no Mark reviewed
      unreviewed: toReviewIds(o).includes(c.commit),
      diff: o.diffs[c.commit],
    });
  }

  async function markReviewed(commit) {
    const o = docs.open;
    if (!o?.runId) return;
    try { await api.markDocReviewed(o.runId, commit); review.answer(commit); o.focusReview = true; await reload(); } catch (e) { editorError(errMsg(e)); }
  }

  // ---- the review (#671: mock-4; #329 the verdict and the notes pinned to the sections: docs-notes.js, docs-review.js)
  const renderNotes = () => notes.render();

  // ---- the gates ----------------------------------------------------------------------------------
  // #328 frames C4a-f: the run's moment and what it means in the band under the header (hidden without one) → the bar's hint
  function renderBand(o) {
    const { band, hint } = run.html(o);
    const el = $('#docs-run-band');
    if (el) { el.innerHTML = band; el.hidden = !band; }
    return hint;
  }

  // #376 frame C5b: a plan's sign-off takes the document's place (DocsSignoff.render); the writer's drawer and the read-only original (#332) always
  // keep the document in view (kept), and at a gate an open note (#384 the bar's accept waits, off) or decision or a request in flight
  // (textLeft); #566 a writer's change still to review no longer holds the approve (the approve marks it reviewed), so
  // the sign-off takes the document's place at once; Compare versions (the ⋯ menu's) brings the document back while open
  const kept = (o) => drawerOpen() || !!language.readOnly(o);
  const textLeft = (o) => kept(o) || !!o.requesting || o.tab === 'diff' || DocsDecisions.parse(o.data?.source?.markdown || '').length > 0
    || DocsReview.open(o.notes).length > 0 || DocsPrimary.primaryAction(o, docs.items)?.action !== 'accept';
  const renderSignoff = (o) => signoff.render(o, textLeft, kept);

  function renderGate() {
    const o = docs.open;
    const box = $('#docs-gate');
    if (!o || !box) return;
    const status = o.data?.status;
    const g = o.gate;
    o.signoffAccept = signoff.acceptLabel(o); // #331 a plan's accept names its issues and the roadmap stage
    o.signoffFiled = signoff.filed(o); // #331 its issues filed at sign-off: the last stage, no "Create the issues"
    if (DocsPrimary.followRoadmap(o, signoff.creatingNow(o))) renderHead(); // #566 the issues just created: the Roadmap step opens
    let html = '';
    let note = ''; // #325 the next step bar's status line when the step is not off
    const moment = renderBand(o); // #328 the run's moment in the band under the header; its plain hint for the bar ('' when none)
    // a request still in flight: its commit lands before the gate is answered (#263 the tooltip says so)
    const wait = o.requesting || o.answering ? ` disabled title="${esc(t('docs.primary_wait_request'))}"` : '';
    if (g?.edit && !DocsPrimary.signoffGate(g)) {
      html = ''; // a run started before #366: Send to review is the next step bar's (#325)
    } else if (g && DocsPrimary.yesNoGate(g)) {
      // merge_blocked: the local merge failed, a yes/no gate (try again, stop as failed); #322 the bar says why they are off;
      // #569 issues_blocked: the plan's issues could not be created, the reason and the next step in its message
      if (wait) note = t('docs.primary_wait_request');
      const retry = g.step_id === 'issues_blocked' ? t('docs.try_again') : t('docs.retry_the_merge');
      html = `
        <p class="muted small docs-gate-message" title="${esc(g.message || '')}">${esc(g.message || '')}</p>
        <button type="button" class="btn" data-testid="doc-gate-retry" data-docs-gate="yes"${wait}>${retry}</button>
        <button type="button" class="btn ghost" data-testid="doc-gate-stop" data-docs-gate="no"${wait}>${t('docs.stop_as_failed')}</button>`;
    } else if (g) {
      // #329 no sign-off panel over the document: the approve is the bar's; #566 the gate's details in ⋯ › Details
      if (wait) note = t('docs.primary_wait_request');
      if (o.detailsOpen) html = DocsPanels.gateDetails({ from: o.data?.status, to: acceptedStatus(o.doc), message: g.message });
    } else if (o.doc === 'maintain') {
      html = ''; // #650 the Monitor and the Night watch write it, no writer run
    } else if (DocsPrimary.atLastStage(o, docs.items)) {
      html = `<p class="muted small" data-testid="doc-last-stage">${t('docs.last_stage')}</p>`; // #263
    } else if (o.starting || o.runId) {
      note = ''; // #566 the bar's status line says the run's moment and about how long (DocsRun.hintText)
    } else if (status !== acceptedStatus(o.doc)) {
      html = `<button type="button" class="btn" data-testid="docs-start-writer" data-docs-start>${t('docs.edit_with_the_writer')}</button>`;
    }
    // #332 on the original (read-only) nothing writes: the next step and the writer's drawer are off, saying why; the
    // way back is the banner's filled button
    const readOnly = language.readOnly(o);
    let primary = DocsPrimary.primaryAction(o, docs.items);
    if (readOnly) { primary = primary && { ...primary, disabled: true, why: readOnly, secondary: null }; html = ''; note = readOnly; }
    renderSignoff(o);
    box.innerHTML = interview.bar(o, `<div class="row docs-gate-panel">${html}</div>${DocsPanels.nextStepBar(primary, note, review.remaining(), '', readOnly ? '' : moment)}`); // i18n-ignore; #333 the interview's bar while it asks
    language.lockToggle(o, $('#docs-writer-toggle'));
    renderToolbar();
    renderChip();
    docs.chat?.refresh?.();
  }

  async function answerGate(choice) {
    const o = docs.open;
    const g = o?.gate;
    if (!g || o.answering || o.requesting) return;
    o.answering = true; o.detailsOpen = false;
    if (choice === 'accept' && drawerOpen()) setDrawer(false); // (review of #376) any accept closes the writer's drawer (a plan's: "Creating the issues…" in view)
    decisions.render(); renderGate(); // #322 its answers off, with the reason, while this one is on its way
    const yesNo = DocsPrimary.yesNoGate(g);
    try {
      // the SDLC gate: the front matter changes and commits before the run hears accept; #331 a plan's sign-off choices first
      // #566 approving marks the writer's changes left reviewed, and the next document is written once this run ends
      if (choice === 'accept' && !yesNo) { for (const c of toReviewIds(o)) await api.markDocReviewed(o.runId, c); await signoff.choose(o).then(() => api.acceptDoc(docs.projectId, o.item, o.doc, o.runId)); o.writeNext = DocsPrimary.NEXT_DOC[o.doc] || null; }
      await api.resolveApproval(g.approval_id, yesNo ? choice === 'yes' : choice, signoff.feedback(o, choice), o.runId);
      if (g.step_id === 'issues_blocked' && choice === 'yes') signoff.resume(o); // #569 the issues tried again: creating once more
      if (o.gate === g) o.gate = null;
      await reload();
    } catch (e) {
      if (o.gate === g && choice === 'accept' && !yesNo) signoff.cancel(o); // #376 the plan's accept failed, the gate still open: the preview again (another gate's failed answer keeps the creating state)
      editorError(errMsg(e));
    } finally {
      o.answering = false;
      if (docs.open === o) { decisions.render(); renderGate(); } // a failed answer gives the gate back (#322)
    }
  }

  // #263 what the primary action does (DocsPrimary.click)
  // #566 Apply the N recommended: the major notes and the decisions' recommended options; Go on without a review
  const next = (o) => () => writeNextDoc(o, DocsPrimary.NEXT_DOC[o.doc] || null);
  const applyRecommended = async (o) => { o.answers = DocsDecisions.acceptAll(DocsDecisions.parse(o.data?.source?.markdown || ''), o.answers || {}); decisions.render(); renderGate(); await notes.applyAll(); };
  const primaryHandlers = (o) => ({ answer: answerGate, issues: () => fileIssues(o), write: (doc) => startDoc(o.item, doc, o.title),
    applyRecommended: () => applyRecommended(o), skipReview: () => { o.skipReview = true; renderHead(); renderGate(); }, accept: () => DocsPrimary.acceptWithoutRun(o, docs.projectId, { refresh, reload, render: renderGate, error: editorError, next: next(o) }) });

  // #671 ⋯ › Pause this document: the run stops after a confirmation (nothing is approved); #566 one word: pause
  async function stopRun() {
    const o = docs.open;
    if (!o?.runId) return;
    if (!(await confirmDialog(t('docs.pause_document'), t('docs.pause_document_message'), t('docs.pause_document')))) return;
    try { await api.stopRun(o.runId); } catch (e) { editorError(errMsg(e)); }
  }

  // the toolbar's Markdown source: the whole file, then back to the chosen section
  function toggleSource() {
    const o = docs.open;
    o.source = !o.source;
    renderToolbar();
    renderSections();
    renderReader();
    decisions.render(); renderGate(); // #327 no cards over the Markdown source
  }

  // the writer panel's controls (Attach image, the queue): true when the click was one of them
  function onWriterClick(el, o) {
    if (el('[data-docs-attach]')) { $('#docs-attach-file')?.click(); return true; }
    return interview.click(el) || writer.click(el, o); // #333 the interview's next step; #328 the drawer's ×, the queue, the selection's Apply now / Queue
  }

  // #566 the ⋯ menu's items: Compare versions (the document back while it is open), Pause this document, Details
  function menuClick(el, o) {
    const act = ['versions', 'stop', 'details'].find((a) => el(`[data-docs-${a}]`));
    if (!act) return false;
    o.moreOpen = false;
    if (act === 'versions') showTab('diff');
    else if (act === 'stop') { renderToolbar(); stopRun(); } else { o.detailsOpen = !o.detailsOpen; renderGate(); }
    return true;
  }

  function onEditorClick(e) {
    const el = (sel) => e.target.closest(sel);
    const o = docs.open;
    if (el('[data-docs-back]')) return closeDoc();
    if (!o) return undefined;
    if (language.blocks(el, o)) return undefined; // #332 on the read-only original nothing writes
    // #329 a note's Apply / Edit / Discard first: the note itself carries data-docs-section (the section it is pinned to)
    for (const action of ['apply', 'edit', 'dismiss', 'more']) { // #566 the note's ⋯
      const note = el(`[data-docs-note-${action}]`);
      if (note) return notes.onNote(action, Number(note.getAttribute(`data-docs-note-${action}`)));
    }
    const section = el('[data-docs-section]'); // #325 a section item, a previous / next link
    if (section) return chooseSection(section.dataset.docsSection);
    if (el('[data-docs-writer-toggle]')) return setDrawer(!drawerOpen());
    if (el('[data-docs-unselect]')) { o.selection = null; renderChip(); return docs.chat?.refresh?.(); }
    const undo = el('[data-docs-undo]'), reviewed = el('[data-docs-reviewed]');
    if (undo) return review.undo(undo.dataset.docsUndo); // #569 its refusal said in plain words (DocsChanges)
    if (reviewed) return markReviewed(reviewed.dataset.docsReviewed);
    const adjust = el('[data-docs-adjust]'); // #326 Ask for an adjustment
    if (adjust) return review.adjust(adjust.dataset.docsAdjust);
    if (decisions.click(el)) return undefined; // #327 an option, "Other", Apply the recommended options
    const primary = el('[data-docs-gate], [data-docs-primary]');
    if (primary) return DocsPrimary.click(primary, primaryHandlers(o));
    if (menuClick(el, o)) return undefined; // #566 the ⋯ menu's items
    if (signoff.click(el)) return undefined; // #331 the issues' language, the roadmap stage, the done state's buttons
    if (el('[data-docs-start]')) return startWriter();
    const tab = el('[data-docs-tab]');
    if (tab) return showTab(tab.dataset.docsTab);
    if (language.click(el, o)) return undefined; // #332 the More menu, View the original / Back
    if (el('[data-docs-toc]')?.dataset.docsToc === 'source') return toggleSource();
    const step = el('[data-docs-step-open]'); // #566 a step on top only shows its document (the Roadmap: the plan's issues)
    if (step) return DocsPrimary.openStep(step.dataset.docsStepOpen, o, { docs, openDoc, renderHead });
    if (onWriterClick(el, o)) return undefined;
    const change = el('[data-docs-change]');
    if (change) { o.changeOpen = change.dataset.docsChange; o.tab = 'diff'; o.selection = null; renderToolbar(); review.render(); decisions.render(); renderGate(); renderChip(); return renderChanges(); }
    return undefined;
  }

  // ---- the run's events ---------------------------------------------------------------------------
  // #364 the list shown: a listed item's run moving (its step, its gate, its end) redraws its card
  const LIST_EVENTS = ['step.started', 'step.finished', 'approval.requested', 'approval.resolved'];
  const movesListedRun = (ev) => (LIST_EVENTS.includes(ev.type) || DocsRun.RUN_ENDED.includes(ev.type))
    && docs.items.some((it) => it.runId === ev.run_id);
  // the reviewer's verdict: its notes, checks and score; #366 the commits it read guessed (reviewedAt) until reload's recorded
  function showReview(o, out) {
    const list = (v) => (Array.isArray(v) ? v : []); Object.assign(o, { notes: list(out.notes), checks: list(out.checks), score: out.score, reviewedChanges: DocsChanges.reviewedAt(liveChanges(o), o.unreviewed) });
    renderNotes(); renderSections(); if (o.gate) renderGate();
  }

  async function onRunEvent(ev) {
    const o = docs.open;
    if (!ev) return;
    if (!o) { if (movesListedRun(ev)) await refresh(); return; }
    if (o.starting && !o.runId) { docs.early.push(ev); return; }
    if (ev.run_id !== o.runId) return;
    run.push(o, ev); run.sync(); // #328 the run's moment, from its events
    if (interview.event(o, ev)) return; // #333 the interview's step and gate
    if (ev.type === 'step.finished' && !ev.error) await onStepFinished(o, ev); // #566 a failed step (on_error) has no output
    else if (ev.type === 'step.failed' || (ev.type === 'step.finished' && ev.error)) { renderHead(); renderGate(); } // #566 the review failed: Review again; a run ending with an error still reaches onRunEnded
    else if (ev.type === 'step.started' && !o.data) await reload(); // the new document's skeleton, written at the run's first step
    else if (ev.type === 'approval.requested') await onApprovalRequested(o, ev);
    else if (ev.type === 'approval.resolved') {
      if (o.gate?.approval_id === ev.approval_id) o.gate = null;
      renderGate();
    } else if (DocsRun.RUN_ENDED.includes(ev.type)) await onRunEnded(o, ev);
  }

  async function onStepFinished(o, ev) {
    if (ev.step_id === 'draft') {
      // the draft is in the run's worktree (channels/docs.js): read it again; #327 a run for the recorded decisions replies once, in their flush
      if (ev.output?.reply && !o.pendingDecisions) o.messages = [...o.messages, { role: 'agent', text: ev.output.reply }];
      docs.chat?.setMessages(o.messages);
      await reload();
    } else if (ev.step_id === 'review' && ev.output) {
      o.reviewVisit = ev.visit; showReview(o, ev.output); await reload(); // #366 shown once; reload: the commits it read
    }
  }

  async function onApprovalRequested(o, ev) {
    o.gate = ev;
    if (!ev.edit) setDrawer(false); // #325 the sign-off's answers and the next step lead, the chat waits
    else writer.showQueue(o); // #328 the requests queued meanwhile
    renderGate();
    renderHead();
    renderNotes(); // #566 the verdict's quiet "Review again" needs the gate, which opens after the review
    if (!ev.edit) return;
    if (o.queue?.length) await applyQueue(); // #566 the requests asked while the writer was busy, sent now that it waits
    if (docs.open !== o || o.gate !== ev) return;
    // the review notes applied at the approval gate: sent now that the writer waits again
    if (o.pendingNotes.length) { const list = o.pendingNotes; o.pendingNotes = []; await notes.applyEach(o, list); }
    await decisions.flush(); // #327 the decisions recorded before the writer ran
  }

  async function onRunEnded(o, ev) {
    DocsPrimary.forgetRun(o, docs.items); // #263 and the list read again
    o.gate = null; o.pendingDecisions = null; // #327 ended before its edit gate: "Record N decisions" usable again
    const nextDoc = DocsRun.endedWell(ev) ? o.writeNext : null; // #566 a failed or paused run writes nothing next
    o.writeNext = null;
    renderGate();
    await refresh();
    await reload();
    await writeNextDoc(o, nextDoc);
  }

  // #566 approved: the next document is written, unless the item already has it or a run for it
  async function writeNextDoc(o, doc) {
    if (!doc || docs.open !== o || DocsPrimary.nextTaken(docs.items.find((i) => i.item === o.item), doc)) return;
    await startDoc(o.item, doc, o.title);
  }

  // #671 the writer panel of mock-2: the selection and Attach image beside Ask (#566, the old Send)
  function mountChat() {
    if (!window.AgentChat?.create) return;
    docs.chat = window.AgentChat.create($('#docs-chat'), {
      agent: t('docs.writer'),
      agentId: 'writer',
      placeholder: t('docs.say_what_to_change'),
      sendLabel: t('docs.ask'),
      pasteImages: true,
      classes: { form: 'docs-chat-form' },
      send: (text, attachments) => sendRequest(text, attachments),
      canSend: () => !!(docs.open?.selection && !docs.open.answering && (docs.open.mode === 'queue' ? docs.open.data : docs.open.gate?.edit)),
      inputEnabled: () => !!(docs.open?.mode === 'queue' ? docs.open?.data : docs.open?.gate?.edit),
      sendTitle: () => sendWhy(docs.open), // #322 a disabled Send says what it waits for
      emptyHtml: () => `<p class="muted small">${t('docs.the_writer_answers_here')}</p>`,
      afterHtml: () => DocsPanels.waitingHtml(docs.open), // #566 the requests waiting
    });
    const compose = docs.chat.slot?.('compose');
    if (compose) compose.innerHTML = '<div id="docs-chip" class="docs-chip-box"></div><div id="docs-selection-box"></div><div id="docs-queue" class="docs-queue"></div>'; // i18n-ignore
    const actions = docs.chat.slot?.('actions');
    if (actions) {
      // #566 no Apply now / Queue: a request asked while the writer is busy waits in "Your requests" by itself
      actions.innerHTML = `
        <button type="button" class="btn sm ghost" data-testid="doc-attach-image" data-docs-attach>${t('docs.attach_image')}</button>
        <input type="file" id="docs-attach-file" class="hidden" accept="image/*" multiple tabindex="-1" aria-hidden="true" />`;
      $('#docs-attach-file')?.addEventListener('change', (e) => { attachImages(e.target.files); e.target.value = ''; });
    }
  }

  // One document open in the editor, and a write-doc run followed from its events so far (the
  // screenshot seed's review state, scripts/screenshot/views/docs.js; a run resumed elsewhere). #346 `section`: a title RegExp.
  window.DocsActions = {
    openDoc: async (item, doc, { section = null, projectId = null, runId = null } = {}) => { showView('docs'); await openDoc(item, doc, runId, { projectId });const at = section && docs.open ? sectionsOf(docs.open).find((s) => section.test(s.title)) : null; if (at) chooseSection(at.id); },
    // #328 pastRuns: the past write-doc runs' events (the usual duration of each moment), as run.load reads them
    follow: async (runId, events = [], { pastRuns = null } = {}) => {
      if (!docs.open) return;
      if (docs.open.runId !== runId) docs.open.diffs = {}; // #325 the changes read from that run's worktree
      docs.open.runId = runId;
      if (pastRuns) docs.open.pastRuns = pastRuns;
      for (const ev of events) await onRunEvent({ run_id: runId, ...ev });
      if (pastRuns) renderGate();
    },
  };

  // #649 "Write a document" on a Discovery card (views/discovery/discovery.js): the writer on a new intent named after the
  // card, in this editor; the run is the card's (DiscoveryRuns), its document comes back as a version → the run id.
  // #648 Enrich on a Backlog issue (views/backlog/backlog.js, `issue` { number, url, title }, `prompt`): the issue's spec
  window.writeDocForCard = async ({ projectId, cardId, title, issue = null, prompt = '' }) => {
    if (labScreenBlocked('docs')) { showToast(t('settings.execution.developer_lab_screen'), labHiddenReason('docs')); return null; } // #215, #388
    let known = []; // #182 the card's folder of an earlier run (a second Enrich reopens the spec), else dated today
    try { known = ((projectId && (await api.listDocItems(projectId))) || []).map((i) => i.item); } catch { /* none known */ }
    const item = window.DocModel.itemFor(known, slugOf(issue ? `issue-${issue.number}-${title}` : title) || 'card'), doc = issue ? 'spec' : 'intent';
    const folder = (state.projects || []).find((p) => p.id === projectId)?.folder || null;
    const out = await runWriter(projectId, folder, { item, doc, title, prompt, issue });
    if (!out?.runId) return null; // the owner kept the ended run's work: no writer, no editor
    if (cardId) window.DiscoveryRuns?.started(out.runId, { projectId, cardId, source: 'write-doc', item, doc });
    if (projectId && window.CurrentProject?.get() !== projectId) window.CurrentProject?.set?.(projectId, { redraw: false }); // the header follows
    docs.projectId = projectId || docs.projectId; showView('docs');
    await openDoc(item, doc, out.runId, { creating: true, projectId });
    if (docs.open) docs.open.title = title;
    return out.runId;
  };

  registerView({
    id: 'docs',
    nav: {
      label: 'Documents', area: 'plan' /* #351: a regular screen, no longer lab (#215) */, title: 'Write the intent and the spec of a work item with the writer',
      icon: window.Icons.icon('document'),
    },
    markup: () => `
      <section id="view-docs" class="view hidden">
        <div id="docs-list-area" class="docs-list-area">
          <div class="docs-list-main">
            <div class="page-head">
              <div>
                <h1>${t('docs.documents')}</h1>
                <p id="docs-lead" class="muted docs-lead">${t('docs.lead', { folder: 'docs/work' })}</p>
              </div>
            </div>
            <section id="docs-new-item" class="docs-new-item" data-testid="docs-new-item" data-moment="idea" aria-labelledby="docs-new-heading"></section>
            ${DocsList.listBarHtml(docs.sort)}
            <div id="docs-list-tools" class="docs-list-tools"></div>
            <p id="docs-list-error" class="error small"></p>
            <div id="docs-list" class="docs-list" data-testid="docs-list" role="tabpanel"></div>
            <div id="docs-intents" class="docs-list hidden" data-testid="docs-intents" role="tabpanel"></div>
          </div>
        </div>
        ${DocsPanels.editorHtml()}
      </section>`,
    mount() {
      $('#docs-list').onclick = onListClick;
      $('#docs-list-area').addEventListener('click', onFilterClick);
      // #319 the New item composer: Start runs the writer (runWriter) and the list shows the new item first
      DocsNewItem.mount({
        start: async (req) => {
          if (!docs.projectId) throw new Error(t('docs.choose_a_project_in_the_header')); return runWriter(docs.projectId, projectFolder(), req);
        },
        changed: () => refresh(),
        // #364 the item just started opens at once: the writer working there until its draft arrives (as writeDocForCard)
        open: async (item, doc, runId, { creating = false, title = '', events = [] } = {}) => {
          await openDoc(item, doc, runId, { creating });
          if (docs.open?.item !== item || docs.open.runId !== runId) return;
          if (title) docs.open.title = title;
          for (const ev of events) await onRunEvent(ev); // sent before startRun answered
        },
        folder: () => docs.location?.folder || 'docs/work', // #259/#302 where the project's documents live
        items: () => docs.items,
      });
      $('#docs-intents').onclick = (e) => { const row = e.target.closest('[data-docs-intent]'); if (row) openIntent(row.dataset.docsIntent); };
      $('#docs-views').onclick = (e) => {
        const tab = e.target.closest('[data-docs-view]');
        if (!tab) return;
        docs.view = tab.dataset.docsView === 'intents' ? 'intents' : 'items';
        DocsList.applyView(docs.view);
      };
      DocsList.bindSort((sort) => { docs.sort = sort; renderList(); }); // #182 the Items' order
      $('#docs-editor').addEventListener('click', onEditorClick);
      // the page has no script of its own: the selection is read from here
      $('#docs-reader').addEventListener('load', () => {
        const doc = $('#docs-reader').contentDocument;
        doc?.addEventListener('mouseup', () => setTimeout(onReaderSelect, 0));
        doc?.addEventListener('keyup', (e) => { if (e.key !== 'Escape') onReaderSelect(); }); // #328 Esc's keyup never reopens it
        doc?.addEventListener('keydown', (e) => { if (!review.keydown(e)) writer.keydown(e); }); // #328 Esc closes the drawer, #362 Enter = Looks good
      });
      document.addEventListener('keydown', (e) => { if (docs.open && !$('#docs-editor-area')?.classList.contains('hidden') && !review.keydown(e)) writer.keydown(e); });
      api.onEvent?.((ev) => { onRunEvent(ev); });
    },
    // the menu's Documents entry goes back to the list (with its Items/Intents tabs) from an open document
    fromMenu() {
      if (!docs.open) return;
      docs.open = null; run.stop(); interview.clear();
      $('#docs-editor-area').classList.add('hidden');
      $('#docs-list-area').classList.remove('hidden');
    },
    show: () => { DocsNewItem.render(); return docs.open ? reload() : refresh(); },
  });
})();
