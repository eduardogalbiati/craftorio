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
// the text changed is a quiet link beside the score (docs-review.js). #567 the score never blocks: below 7 with an important
// note left as it is the status warns in one line (approveWarning) and the approve stays on; an optional note with no
// answer stays as it is, the status says so; only a question with no recommended option holds the approve until it is
// answered. While answers or requests are on their way (o.requesting, o.sending) it waits, off. None at the merge gate (Retry, yesNoGate); a run started
// before #366: its edit gate's Send to review. State only: the markup is DocsPanels.nextStepBar's, the clicks docs.js's.
// #568 (same proposal) the documents joined: approving writes the next one (docs.js), "Approve … without writing … now"
// is the ⋯ menu's (approveOnlyLabel); the plan's issues not created (the issues_blocked gate, or the run ended failed
// while filing them: o.issuesFailed) have "Try again" as the main button; the step open on top (shownStep) is the
// Roadmap once the plan's issues are created and the next document's once this one is approved and the next is not
// written yet, so leaving and coming back lands on the same step.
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

  // #567 a request, or the answers and requests still on their way one after the other (DocsRequests)
  const isBusy = (o) => !!o.requesting || !!o.answering || !!o.sending;

  // #566 what is left to resolve: the notes and the questions with no answer (#567 one on its way, or being reworded, has
  // none yet: `left`); recommended: the `major` notes and the questions with a recommended option (what "Apply the N
  // recommended" applies); optional: the open minor notes; holding: what still holds the approve
  function toResolve(o) {
    const all = (o.notes || []).filter((n) => n && !n.answer);
    const notes = window.DocsReview.open(o.notes);
    const D = window.DocsDecisions;
    const decisions = D && !isAccepted(o) ? D.parse(o.data?.source?.markdown) : [];
    const unanswered = decisions.filter((d) => !D.valid(d, o.answers || {}));
    const majors = notes.filter((n) => n.severity === 'major');
    const recommended = unanswered.filter((d) => d.options.some((x) => x.recommended)).length;
    return { majors, recommended: majors.length + recommended, left: all.length + decisions.length, optional: notes.length - majors.length, unanswered: unanswered.length - recommended, holding: majors.length + decisions.length };
  }
  const leftText = (n) => (n ? t('docs.left', { count: n }) : '');

  // #567 the one case where the score matters: below 7 and an important note left as it is ('' otherwise)
  function approveWarning(o) {
    if (window.DocModel?.scoreQuality(o.score) !== 'weak' || !(o.notes || []).some((n) => n?.severity === 'major' && n.answer === 'left')) return '';
    return t(`docs.approve_warning_${o.doc}`, { score: window.I18n.formatNumber(o.score) });
  }
  // the approve with its status: the warning, the optional notes that stay as they are, else what is left; off while a
  // question with nothing recommended has no answer
  function approveAction(o, base) {
    const r = toResolve(o);
    const warning = approveWarning(o);
    const optional = r.optional && r.optional === r.left ? t('docs.optional_left', { count: r.optional }) : '';
    const out = { ...base, label: approveLabel(o), status: warning || optional || base.status || leftText(r.left), warn: !!warning };
    return !out.disabled && r.unanswered ? { ...out, disabled: true, why: t('docs.decisions_why_unanswered', { count: r.unanswered }) } : out;
  }

  // "Apply the N recommended" (null when none is recommended); with no run (`notes` false) the notes cannot be sent to a
  // writer: only the decisions count
  function applyAction(o, busy, wait, notes = true) {
    const r = toResolve(o);
    const count = notes ? r.recommended : r.recommended - r.majors.length;
    if (!count) return null;
    return { action: 'apply_recommended', label: t('docs.apply_recommended', { count }), disabled: busy, why: busy ? wait : '', status: leftText(r.left) };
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
    return approveAction(o, { action: 'accept', gate: 'accept', disabled: busy, why: wait, status: o.skipReview ? t('docs.going_on_without_review') : '' });
  }

  // { action, label, disabled, why, status, secondary } ({ none } no main button; null: nothing at all); `items` docs:list's
  // rows (the next document may exist)
  function primaryAction(o, items) {
    const busy = isBusy(o);
    const wait = t('docs.primary_wait_request');
    // #568 the plan's issues blocked (#569 issues_blocked, a yes/no gate): "Try again" answers it yes
    if (o.gate?.step_id === 'issues_blocked' && yesNoGate(o.gate)) return { action: 'retry', gate: 'yes', label: t('docs.try_again'), disabled: busy, why: wait };
    if (o.doc === 'maintain' || (o.gate && !o.gate.edit && yesNoGate(o.gate)) || atLastStage(o, items)) return null;
    // a run started before #366: its edit gate's Send to review
    if (legacyEdit(o.gate)) return { action: 'send_to_review', gate: 'send_to_review', label: t('docs.review_again'), disabled: busy, why: wait };
    if (o.gate) return gateAction(o, busy, wait);
    return noGateAction(o, items.find((i) => i.item === o.item), busy, wait);
  }

  // the main button with no gate open: a run writes it, the document's own approve, or the next stage
  function noGateAction(o, it, busy, wait) {
    // a run writes this document (opened here without it too): none, the status line says the moment
    if (o.starting || o.runId || DocsList.runOf(it, o.doc)) return o.runId && window.DocsRun?.reviewFailed(o.events) ? failedAction(o, busy, wait) : none();
    if (!isAccepted(o)) return applyAction(o, busy, wait, false) || approveAction(o, { action: 'accept_without_run', disabled: busy, why: wait });
    const next = NEXT_DOC[o.doc];
    // #568 the run ended failed while filing the plan's issues: the screen says why (docs.js), "Try again" files them
    if (!next && o.issuesFailed != null) return { action: 'retry_issues', label: t('docs.try_again'), disabled: busy, why: wait };
    // #568 the preview read and nothing left to create (every step names its issue): no main button, never "Approve
    // the plan" again on an approved plan (o.nothingToFile, docs-signoff.js)
    if (!next && o.nothingToFile) return none(t('docs.doc_approved_plan'));
    // #568 the accepted plan's button names its issues ("Approve the plan and create N issues") once the preview is read
    if (!next) return { action: 'issues', label: o.signoffAccept || nextLabel(o.doc), disabled: busy, why: wait };
    // #566 approved, the next document there or on its way: shown only (the steps on top lead on)
    if (nextTaken(it, next)) return none(t(`docs.doc_approved_${o.doc}`));
    return { action: `write_${next}`, label: nextLabel(o.doc), disabled: busy, why: wait };
  }

  // #566 the open step's state on top (DocsPanels.stepper's data-state): approved, review-failed, the run's moment
  // (reading, writing, reviewing), at a gate notes (an answer is needed) or ready, else draft; `moment` DocsRun's current
  const MOMENT_STATE = { applying: 'writing', 'filing-issues': 'approved', 'first-draft': 'writing', merging: 'approved', reading: 'reading', reviewing: 'reviewing' };
  function stepState(o, moment) {
    if (isAccepted(o)) return 'approved';
    if (o.runId && window.DocsRun?.reviewFailed(o.events) && !o.skipReview) return 'review-failed';
    if (moment && MOMENT_STATE[moment.id]) return MOMENT_STATE[moment.id];
    if (o.starting) return 'reading';
    if (o.gate && signoffGate(o.gate)) return toResolve(o).holding ? 'notes' : 'ready'; // #567 an optional note holds nothing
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
    if (action === 'retry_issues') return on.retryIssues(); // #568
    const [verb, doc] = action.split('_');
    if (verb === 'write') return on.write(doc);
    return undefined;
  }

  // a document no run is writing, approved: docs:accept without a runId writes its front matter (status, approver,
  // date, both languages) and commits in the documents repository; #652 then publishes it (one push). #566 no confirmation (the button
  // says what it does). Then { refresh, reload } read the list (the steps on top) and the document again, `next` writes
  // the next document; `render` redraws the bar, `error` shows a failure
  async function acceptWithoutRun(o, projectId, { refresh, reload, render, error, next }) {
    if (!o || o.gate || o.runId || o.starting || o.answering) return;
    if (['intent', 'spec'].includes(o.doc) && window.DocsDecisions?.parse(o.data?.source?.markdown).length) return error(t(o.doc === 'spec' ? 'docs.spec_answer_first' : 'docs.read_answer_first'));
    o.answering = true;
    render();
    try {
      const out = await api.acceptDoc(projectId, o.item, o.doc);
      await window.DocsActions?.published?.(out?.publish); // #652 the approval published: what arrived, a conflict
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
  // #568 another step chosen there stays open (stepChosen: shownStep leads nowhere else)
  async function openStep(id, o, { docs, openDoc, renderHead }) {
    const doc = id === 'roadmap' ? 'plan' : id;
    await openDoc(o.item, doc, window.DocsList.runOf(docs.items.find((i) => i.item === o.item), doc));
    if (docs.open?.item !== o.item || docs.open.doc !== doc) return;
    if (id === 'roadmap') docs.open.atRoadmap = true; else docs.open.stepChosen = true;
    renderHead();
  }

  // #568 the step open on top: the Roadmap once the plan's issues are created (o.atRoadmap, or its sign-off filed); the
  // next document's once this one is approved and the next is not written nor on its way (its main button writes it);
  // else the open document's. A step chosen on top stays (o.stepChosen)
  function shownStep(o, it) {
    if (o.atRoadmap || o.showPlanIssues) return 'roadmap';
    if (o.stepChosen) return o.doc;
    if (o.doc === 'plan' && o.signoffFiled) return 'roadmap';
    const next = NEXT_DOC[o.doc];
    return next && !o.gate && !o.runId && !o.starting && isAccepted(o) && !nextTaken(it, next) ? next : o.doc;
  }

  // #568 the ⋯ menu's "Approve … without writing … now": an intent or a spec whose main button approves it; null otherwise
  function approveOnlyLabel(o, items) {
    if (!NEXT_DOC[o.doc]) return null;
    const p = primaryAction(o, items);
    return p && !p.disabled && ['accept', 'accept_without_run'].includes(p.action) ? t(`docs.approve_only_${o.doc}`) : null;
  }

  window.DocsPrimary = {
    NEXT_DOC,
    followRoadmap,
    openStep,
    acceptWithoutRun,
    approveOnlyLabel,
    approveWarning,
    atLastStage,
    click,
    forgetRun,
    hasIssues,
    isAccepted,
    isBusy,
    nextTaken,
    primaryAction,
    shownStep,
    signoffGate,
    stepState,
    toResolve,
    yesNoGate,
  };
})();
