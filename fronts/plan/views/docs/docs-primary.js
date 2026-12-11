/* global api */
// Documents screen (#263, views/docs/docs.js): the editor's one main button, by the open document's state.
// #566 (craftorio-docs assets/issues/documents-simple-flow: proposta.md, mockup.html) one main button per state, the
// same for the intent, the spec and the plan:
// - none while the writer reads the code, writes or the reviewer reads (the status line says the moment and about how
//   long, docs-run.js), and none on an approved document shown from the steps on top ("Intent approved");
// - "Apply the N recommended" while notes or questions are left (recommended: an open `major` note, an unanswered
//   decision with a recommended option; its status "N left"); an optional (minor) note never holds the approve;
// - "Approve the intention and write the spec" / "Approve the spec and write the plan" / "Approve the plan and create N
//   issues" (o.signoffAccept, docs-signoff.js) when ready, at a run's gate (#366 the edit gate, #325 the approval gate)
//   or with no run (docs:accept writes the front matter and commits, nothing is pushed; no confirmation: the button
//   says what it does), the next document written right after (docs.js);
// - "Review again" when the review failed (DocsRun.reviewFailed), "Go on without a review" quiet beside it.
// The writer's changes to review never hold the approve (approving marks them reviewed, docs.js); "Review again" once
// the text changed is a quiet link beside the score (docs-review.js); #374 the approve still waits, off with "Record the
// decisions first", for answered decisions not recorded yet. None at the merge gate (Retry, yesNoGate); a run started
// before #366: its edit gate's Send to review. State only: the markup is DocsPanels.nextStepBar's, the clicks docs.js's.
// Uses app.js globals (t, errMsg), DocsList, DocsPanels, DocsReview, DocsDecisions, DocsRun. Browser: window.DocsPrimary.
(() => {
  const NEXT_DOC = { intent: 'spec', spec: 'plan' };
  // #566 one verb, saying both things it does (a plan's names its issues: o.signoffAccept)
  const APPROVE = { intent: 'docs.approve_intent_write_spec', spec: 'docs.approve_spec_write_plan' };
  const approveLabel = (o) => (APPROVE[o.doc] ? t(APPROVE[o.doc]) : o.signoffAccept || t('docs.signoff_accept'));
  // the document is past its SDLC gate (a spec's `signed-off` too)
  const isAccepted = (o) => DocsList.isAcceptedStatus(o.doc, o.data?.status);
  // the next stage's label: Write the spec / Write the plan / Create the issues
  const nextLabel = (doc) => (NEXT_DOC[doc] ? DocsPanels.NEXT_STAGE[doc]() : DocsPanels.NEXT_STAGE.plan());

  // #566 the item's plan has its issues: its issue or the issues docs:list knows (the Roadmap step done, docs.js)
  const hasIssues = (it) => !!it && (!!DocsList.issueOf(it) || (Array.isArray(it.issues) && it.issues.length > 0));
  // #566 the next document is there or on its way (its run): approving never writes it again
  const nextTaken = (it, next) => (it?.docs || []).some((d) => d.doc === next) || !!DocsList.runOf(it, next);

  // the last stage: an accepted plan whose item has its issue already (or is done), a signed-off spec of a done item without a plan
  function atLastStage(o, items) {
    if (o.gate || o.runId || o.starting || !isAccepted(o)) return false;
    // #331 a plan whose issues were filed at its sign-off (its done state, o.signoffFiled, docs-signoff.js filed) or
    // whose item knows its issues (docs:list): never "Create the issues" again (duplicates)
    if (o.doc === 'plan' && o.signoffFiled) return true;
    const it = items.find((i) => i.item === o.item);
    if (!it) return false;
    if (o.doc === 'plan') return hasIssues(it) || DocsList.isDone(it);
    return o.doc === 'spec' && !it.docs.some((d) => d.doc === 'plan') && DocsList.isDone(it);
  }

  // a gate without choices answers true or false (merge_blocked); a gate restored without its
  // choices is the SDLC one only at the `approval` step (#366 or the `edit` one, it signs off too)
  function yesNoGate(g) {
    return Array.isArray(g.choices) ? !g.choices.length : !['approval', 'edit'].includes(g.step_id);
  }

  // #366 the gate the approve answers: the approval gate, or the edit gate that offers accept (restored without
  // its choices too; a run started before #366 has Send to review there instead)
  const choiceIds = (g) => (g.choices || []).map((c) => (typeof c === 'string' ? c : c?.id));
  const legacyEdit = (g) => !!g?.edit && choiceIds(g).includes('send_to_review') && !choiceIds(g).includes('accept');
  function signoffGate(g) {
    if (!g) return false;
    return g.edit ? !legacyEdit(g) : !yesNoGate(g);
  }

  // #566 no main button: the status line says what is the case (the run's moment when '', docs.js)
  const none = (status = '') => ({ action: 'none', none: true, label: '', status });

  // #374, #384 the approve waits, off, for the decisions answered and not recorded yet ("Record the decisions first");
  // "Recording… · usually takes ~1 min" while the writer records them
  function decisionsWhy(o) {
    const D = window.DocsDecisions;
    const decisions = D ? D.parse(o.data?.source?.markdown) : [];
    if (!decisions.length || isAccepted(o)) return '';
    if (o.recordingDecisions) return D.recordingText();
    const st = D.recordState(decisions, o.answers || {});
    return st.count > 0 ? t('docs.decisions_record_first') : t('docs.decisions_why_unanswered', { count: decisions.length });
  }
  function waitDecisions(o, base) {
    if (!base || base.disabled) return base;
    const why = decisionsWhy(o);
    return why ? { ...base, disabled: true, why } : base;
  }

  // #566 what is left to resolve: the open notes (a queued one is no longer open) and the unanswered decisions;
  // recommended: the `major` notes and the decisions with a recommended option (what "Apply the N recommended" applies)
  function toResolve(o) {
    const notes = window.DocsReview.open(o.notes);
    const D = window.DocsDecisions;
    const decisions = D && !isAccepted(o) ? D.parse(o.data?.source?.markdown) : [];
    const unanswered = decisions.filter((d) => !D.valid(d, o.answers || {}));
    const majors = notes.filter((n) => n?.severity === 'major');
    return { majors, recommended: majors.length + unanswered.filter((d) => d.options.some((x) => x.recommended)).length, left: notes.length + unanswered.length };
  }
  const leftText = (n) => (n ? t('docs.left', { count: n }) : '');

  // "Apply the N recommended" (null when none is recommended); with no run (`notes` false) the notes cannot be sent to a
  // writer: only the decisions count
  function applyAction(o, busy, wait, notes = true) {
    const r = toResolve(o);
    const count = notes ? r.recommended : r.recommended - r.majors.length;
    if (!count) return null;
    return { action: 'apply_recommended', label: t('docs.apply_recommended', { count }), disabled: busy || !!o.recordingDecisions, why: busy ? wait : decisionsWhy(o), status: leftText(r.left) };
  }

  // #566 the review failed: "Review again" (answered at the edit gate; with no gate to answer, off saying why) and the
  // quiet "Go on without a review"
  function failedAction(o, busy, wait) {
    const off = !o.gate?.edit;
    const why = t('docs.review_failed');
    return {
      action: 'review_again', gate: 'review_again', label: t('docs.review_again'), disabled: busy || off, why: busy ? wait : why, status: why,
      secondary: { action: 'skip_review', label: t('docs.go_on_without_review'), testid: 'docs-skip-review', disabled: busy || off, why: busy ? wait : why },
    };
  }

  // a run's approval gate or edit gate (#366): the review failed, notes to resolve, or the approve
  function gateAction(o, busy, wait) {
    if (window.DocsRun?.reviewFailed(o.events) && !o.skipReview) return failedAction(o, busy, wait);
    const apply = applyAction(o, busy, wait);
    if (apply) return apply;
    const status = o.skipReview ? t('docs.going_on_without_review') : leftText(toResolve(o).left);
    return waitDecisions(o, { action: 'accept', gate: 'accept', label: approveLabel(o), disabled: busy, why: wait, status });
  }

  // { action, label, disabled, why, status, secondary } ({ none } no main button; null: nothing at all); `items` docs:list's
  // rows (the next document may exist)
  function primaryAction(o, items) {
    if (o.doc === 'maintain' || (o.gate && !o.gate.edit && yesNoGate(o.gate)) || atLastStage(o, items)) return null;
    const busy = !!o.requesting || !!o.answering;
    const wait = t('docs.primary_wait_request');
    // a run started before #366: its edit gate's Send to review
    if (legacyEdit(o.gate)) return { action: 'send_to_review', gate: 'send_to_review', label: t('docs.review_again'), disabled: busy, why: wait };
    if (o.gate) return gateAction(o, busy, wait);
    return noGateAction(o, items.find((i) => i.item === o.item), busy, wait);
  }

  // the main button with no gate open: a run writes it, the document's own approve, or the next stage
  function noGateAction(o, it, busy, wait) {
    // a run writes this document (opened here without it too): none, the status line says the moment
    if (o.starting || o.runId || DocsList.runOf(it, o.doc)) return o.runId && window.DocsRun?.reviewFailed(o.events) ? failedAction(o, busy, wait) : none();
    if (!isAccepted(o)) return applyAction(o, busy, wait, false) || waitDecisions(o, { action: 'accept_without_run', label: approveLabel(o), disabled: busy, why: wait });
    const next = NEXT_DOC[o.doc];
    if (!next) return { action: 'issues', label: nextLabel(o.doc), disabled: busy, why: wait };
    // #566 approved, the next document there or on its way: shown only (the steps on top lead on)
    if (nextTaken(it, next)) return none(t(`docs.doc_approved_${o.doc}`));
    return { action: `write_${next}`, label: nextLabel(o.doc), disabled: busy, why: wait };
  }

  // #566 the open step's state on top (DocsPanels.stepper's data-state): approved, review-failed, the run's moment
  // (reading, writing, reviewing), at a gate notes (something left) or ready, else draft; `moment` DocsRun's current
  const MOMENT_STATE = { applying: 'writing', 'filing-issues': 'approved', 'first-draft': 'writing', merging: 'approved', reading: 'reading', reviewing: 'reviewing' };
  function stepState(o, moment) {
    if (isAccepted(o)) return 'approved';
    if (o.runId && window.DocsRun?.reviewFailed(o.events) && !o.skipReview) return 'review-failed';
    if (moment && MOMENT_STATE[moment.id]) return MOMENT_STATE[moment.id];
    if (o.starting) return 'reading';
    if (o.gate && signoffGate(o.gate)) return toResolve(o).left ? 'notes' : 'ready';
    return 'draft';
  }

  // a click on a gate answer (data-docs-gate) or on a bar's button (data-docs-primary): the handler docs.js gives
  // { answer(choice), accept(), write(doc), issues(), applyRecommended(), skipReview() }
  function click(el, on) {
    if (el.dataset.docsGate) return on.answer(el.dataset.docsGate);
    const action = el.dataset.docsPrimary || '';
    if (action === 'apply_recommended') return on.applyRecommended(); // #566
    if (action === 'skip_review') return on.skipReview(); // #566
    if (action === 'accept_without_run') return on.accept();
    if (action === 'issues') return on.issues();
    const [verb, doc] = action.split('_');
    if (verb === 'write') return on.write(doc);
    return undefined;
  }

  // a document no run is writing, approved: docs:accept without a runId writes its front matter (status, approver,
  // date, both languages) and commits in the documents repository; nothing is pushed. #566 no confirmation (the button
  // says what it does). Then { refresh, reload } read the list (the steps on top) and the document again, `next` writes
  // the next document; `render` redraws the bar, `error` shows a failure
  async function acceptWithoutRun(o, projectId, { refresh, reload, render, error, next }) {
    if (!o || o.gate || o.runId || o.starting || o.answering) return;
    o.answering = true;
    render();
    try {
      await api.acceptDoc(projectId, o.item, o.doc);
    } catch (e) {
      error(errMsg(e));
      return;
    } finally {
      o.answering = false;
      render();
    }
    await refresh();
    await reload();
    await next?.();
  }

  // the open document's run ended: neither it nor its list item carries the run (DocsList.runOf), so the
  // primary action is not left on "the writer is working"; the caller reads the list again
  function forgetRun(o, items) {
    const it = items.find((i) => i.item === o.item && i.runId === o.runId);
    if (it) { it.runId = null; it.runDoc = null; }
    o.runId = null;
  }

  // #566 (mockup's Roadmap state) the Roadmap step on top opens once the plan's issues were just created here (`creating`:
  // DocsSignoff's creatingNow, seen before its filed done state): true when it opened now (the head to draw again)
  function followRoadmap(o, creating) {
    if (creating) { o.sawCreating = true; return false; }
    if (!o.sawCreating || !o.signoffFiled) return false;
    o.sawCreating = false; o.atRoadmap = true;
    return true;
  }

  // #566 a step on top only shows its document; the Roadmap shows the plan's issues created (the plan, its step open)
  async function openStep(id, o, { docs, openDoc, renderHead }) {
    const doc = id === 'roadmap' ? 'plan' : id;
    await openDoc(o.item, doc, window.DocsList.runOf(docs.items.find((i) => i.item === o.item), doc));
    if (id === 'roadmap' && docs.open?.item === o.item && docs.open.doc === 'plan') { docs.open.atRoadmap = true; renderHead(); }
  }

  window.DocsPrimary = {
    NEXT_DOC,
    followRoadmap,
    openStep,
    acceptWithoutRun,
    atLastStage,
    click,
    forgetRun,
    hasIssues,
    isAccepted,
    nextTaken,
    primaryAction,
    signoffGate,
    stepState,
    toResolve,
    yesNoGate,
  };
})();
