// Documents screen (#671, views/docs/docs.js): the markup of the panels the spec's mockups draw
// (craftorio-docs intents/2026-10-31-write-doc/images/): the editor's toolbar (mock-2), the review with its rubric checks
// and anchored notes (mock-4) and the sign-off gate (mock-5). Markup only, from the values docs.js
// passes (#319: the New item side panel became the composer of docs-new-item.js); #263 the toolbar's one highlighted
// primary action (data-docs-primary, the sign-off's Accept at the approval gate); the clicks are docs.js's (data-docs-*). #325 the editor's frame (editorHtml), its section list and links, the next step bar; #326 the section pane's change review box (docs-changes.js), each section's changes still to review and the bar's count. #329 the review keeps only its rubric checks (the verdict and the notes are docs-review.js's); no approval gate has a sign-off panel over the document any more (gateAnswers: Back to editing, Stop and a collapsed Details; a plan's issues preview is docs-signoff.js's, #331). Uses app.js globals (esc, t) and Select (select.js). Browser: window.DocsPanels.
(() => {
  // #322 a disabled control says what it waits for: ' disabled title="…"' ('' when enabled)
  const off = (why) => ` disabled title="${esc(why)}"`;
  // the reviewer's rubric checks ('' without any); #329 the score is the verdict and the open notes are listed apart,
  // pinned to their sections (docs-review.js, DocsReview)
  function review({ checks }) {
    if (!checks.length) return '';
    const result = (r) => {
      if (r === 'pass') return `<span class="docs-pill done">${t('docs.check_pass')}</span>`;
      if (r === 'note') return `<span class="docs-pill editing">${t('docs.check_note')}</span>`;
      return `<span class="docs-pill">${esc(r || '')}</span>`;
    };
    return `
      <div class="docs-section-head"><h3>${t('docs.review')}</h3></div>
      <ul class="docs-check-list">${checks.map((c) => `
        <li class="docs-check" data-testid="doc-review-check"><span class="docs-check-name" title="${esc(c.name)}">${esc(c.name)}</span>${result(c.result)}</li>`).join('')}</ul>`; // i18n-ignore
  }

  // #329 the approval gate (an intent, a spec, a plan: no sign-off panel over the document, frames C5a / C5b): the
  // accept is the next step bar's only filled button; Back to editing and Stop are secondary, the gate's message and
  // the front matter the accept writes (`from` → `to`, the file's own keys) in a collapsed "Details"; #366 at the edit
  // gate "Back to editing" opens the writer's drawer (docs.js answerGate)
  function gateAnswers({ from, to, message, wait }) {
    const today = new Date().toISOString().slice(0, 10);
    const fm = `status: ${esc(from || 'draft')} → <span class="docs-fm-new">${esc(to || '')}</span> · approver: ${t('docs.your_git_name')} · date: ${today}`; // i18n-ignore
    return `
      <details class="docs-gate-details" data-testid="doc-gate-details">
        <summary class="small muted">${t('docs.signoff_details')}</summary>
        ${message ? `<p class="muted small docs-gate-message" title="${esc(message)}">${esc(message)}</p>` : ''}
        <code class="docs-signoff-fm-line" data-testid="doc-signoff-frontmatter">${fm}</code>
      </details>
      <button type="button" class="btn ghost" data-testid="doc-gate-revise" data-docs-gate="revise"${wait}>${t('docs.back_to_editing')}</button>
      <button type="button" class="btn ghost" data-testid="doc-gate-cancel" data-docs-stop${wait}>${t('docs.stop')}</button>`; // i18n-ignore
  }

  // the gate's accept per document (intent, spec, #633 plan; #331 a plan's names its issues, docs-signoff.js)
  const GATE = {
    intent: { accept: () => t('docs.accept_intent') },
    spec: { accept: () => t('docs.sign_off_spec') },
    plan: { accept: () => t('docs.accept_plan') },
  };

  // #263 the label of an accepted document's primary action: the next stage (docs.js's primaryAction)
  const NEXT_STAGE = {
    intent: () => t('docs.write_the_spec'),
    plan: () => t('docs.create_the_issues'),
    spec: () => t('docs.write_the_plan'),
  };
  // #263 the one primary action ({ action, label, gate, disabled, why }, null: none), #325 the next step bar's
  // only filled button (docs-next-step): a gate answer carries data-docs-gate (#366 the sign-off at a run's edit
  // gate and at its approval gate), every one data-docs-primary="<action>"; a disabled one says why in
  // its title (and in the bar's status line, nextStepBar)
  // #327 `secondary` ({ gate, label, testid, disabled, why }): a ghost button before it (#366 "Review again" beside
  // the sign-off or "Record N decisions" at the edit gate, once the text changed after the review)
  // (demo 2026-12-07) a list of them in order; one with `action` (the ghost "Apply N notes") carries data-docs-primary
  function secondaryButton(s) {
    if (Array.isArray(s)) return s.map(secondaryButton).join('');
    if (!s) return '';
    const data = s.action ? `data-docs-primary="${esc(s.action)}"` : `data-docs-gate="${esc(s.gate)}"`;
    return `<button type="button" class="btn ghost docs-secondary" data-testid="${esc(s.testid || 'docs-secondary')}" ${data}${s.disabled ? off(s.why || '') : ''}>${esc(s.label)}</button>`; // i18n-ignore
  }
  function primaryButton(primary) {
    if (!primary) return '';
    const gate = primary.gate ? ` data-docs-gate="${esc(primary.gate)}"` : '';
    // off: why in its title; on: `help` (what the step does besides going there: accepting / signing the document)
    const state = primary.disabled ? off(primary.why || '') : primary.help ? ` title="${esc(primary.help)}"` : '';
    return `${secondaryButton(primary.secondary)}<button type="button" id="docs-next-step" class="btn primary docs-primary" data-testid="docs-next-step" data-docs-primary="${esc(primary.action)}"${gate}${state}>${esc(primary.label)}</button>`; // i18n-ignore
  }

  // #325 the bottom bar: the status line on the left (why the next step is off, or `note`), the next step on
  // the right, always in the same place
  // #326 `remaining`: the writer's changes still to review, said before the next step (nothing when none)
  const remainingText = (n) => t(n === 1 ? 'docs.changes_remaining_one' : 'docs.changes_remaining', { count: n });
  // #362 "1 change to review" / "2 changes to review": a section's count in words (frame C1), the git view's too
  const toReviewText = (n) => t('docs.changes_to_review', { count: n });
  // #329 `secondaries`: the gate's secondary answers (gateAnswers: details, Back to editing, Stop) in the same bar,
  // before the one filled next step (frame C5a)
  // #328 `moment`: the run's moment as plain text (DocsRun.hintText, "<moment> · usually takes ~X"), in the status line
  // instead of "The writer is working"; the moment itself, with its elapsed time, is in the band under the header
  // #374 `primary.status`: what the enabled step is about ("D1 · or choose another option above"), when no note says more
  function nextStepBar(primary, note = '', remaining = 0, secondaries = '', moment = '') {
    let status = primary?.disabled ? primary.why || '' : note || primary?.status || '';
    if (moment && (!status || status === t('docs.the_writer_is_working'))) status = moment;
    const left = remaining > 0 ? remainingText(remaining) : '';
    return `
      <div id="docs-next-step-bar" class="docs-next-step-bar" data-testid="docs-next-step-bar">
        <p id="docs-next-step-status" class="muted small docs-next-step-status" data-testid="docs-next-step-status" role="status" title="${esc(status)}">${esc(status)}</p>
        ${left ? `<span id="docs-changes-remaining" class="badge warn docs-changes-remaining" data-testid="docs-changes-remaining">${esc(left)}</span>` : ''}
        ${secondaries}
        ${primaryButton(primary)}
      </div>`; // i18n-ignore
  }

  // the editor's toolbar (mock-2): the view tabs, the Markdown source toggle and Versions (#325: the primary action
  // left it for the next step bar)
  // #362 the view tabs of frame C1: One at a time (edit: the section and its change to review), Whole document
  // (preview: the whole text, the changes marked), the git view behind Compare versions (diff, doc-versions)
  // #332 (frames C6, C6b) one language shown, no EN / PT switch: `more` the discreet "More" menu (open: `moreOpen`) whose
  // entry shows the original read-only (null: no translation, no menu); `original` the banner while the original is
  // shown, with its way back; `lag` the line saying the shown translation is behind the last change
  // more / original: { mine, original } the languages' names ('Português (Brasil)', 'English')
  function toolbar({ tab: current, source, more = null, moreOpen = false, original = false, lag = false }) {
    const tab = (id, label, extra = '') => `<button type="button" role="tab" class="${current === id ? 'active' : ''}" aria-selected="${current === id}" data-docs-tab="${id}"${extra}>${label}</button>`;
    const versions = ` data-testid="doc-versions" title="${t('docs.versions_help')}"`;
    const items = more && moreOpen ? `
          <div class="docs-more-pop" data-docs-more-pop>
            <p class="muted small docs-more-help">${esc(t('docs.more_help', { language: more.mine, original: more.original }))}</p>
            ${window.Menu.menuHtml([{ id: 'original', testid: 'docs-view-original', attrs: 'data-docs-original="view"', label: t('docs.view_original', { language: more.original }) }], { label: t('docs.more'), testid: 'docs-more-items' })}
          </div>` : '';
    const menu = more ? `
        <div class="docs-more">
          <button type="button" class="btn sm ghost" data-testid="docs-more-menu" data-docs-more aria-haspopup="menu" aria-expanded="${!!moreOpen}">${t('docs.more')} <span aria-hidden="true">▾</span></button>${items}
        </div>` : '';
    const banner = original && more ? `
      <div class="docs-original-banner" data-testid="docs-original-banner" role="status">
        <span class="docs-original-text"><b>${esc(t('docs.original_banner', { language: more.original }))}</b> · ${t('docs.read_only')}</span>
        <button type="button" class="btn sm primary" data-testid="docs-original-back" data-docs-original="back">${esc(t('docs.original_back', { language: more.mine }))}</button>
      </div>` : '';
    const lagLine = lag && !original ? `
      <p class="docs-translation-lag" data-testid="docs-translation-lag" role="status">
        <span>${t('docs.translation_lag')}</span>
        <button type="button" class="btn sm ghost"${off(t('docs.translation_lag_retry_help'))}>${t('docs.try_again')}</button>
      </p>` : '';
    return `
      <div class="docs-toolbar" data-testid="doc-toolbar">
        <div class="seg sm" role="tablist" aria-label="${t('docs.view')}">${tab('edit', t('docs.view_one_at_a_time'))}${tab('preview', t('docs.view_whole_document'))}${tab('diff', t('docs.compare_versions'), versions)}</div>
        <div class="docs-toolbar-end">
          <button type="button" class="btn sm ghost${source ? ' active' : ''}" data-testid="doc-source" data-docs-toc="source" aria-pressed="${!!source}">${t('docs.markdown_source')}</button>${menu}
        </div>
      </div>${banner}${lagLine}`; // i18n-ignore
  }

  // #325 the review state of a section in words (DocsSections.states' values)
  const SECTION_STATE = {
    changes: () => t('docs.section_state_changes'),
    decisions: () => t('docs.section_state_decisions'),
    reviewed: () => t('docs.section_state_reviewed'),
    'to-read': () => t('docs.section_state_to_read'),
  };
  const sectionTitle = (s) => s.title || t('docs.section_intro');

  // #325 the section list ({ sections: DocsSections.split's, states: DocsSections.states', current: the chosen
  // index }): one button per section with its title and its state in words; a state that cannot be told is left out
  // #326 pending: { [id]: n } the changes a section still has to review, a badge (nothing at 0)
  // #329 notes: { [id]: n } the review's open notes pinned to a section (DocsReview.counts), a neutral badge (nothing at 0)
  const notesText = (n) => window.DocsReview.openText(n);
  // #374 frame C2 decisions: { [section index]: { open: ['D1', …], decided: ['D4', …] } } and focus (the card shown):
  // under its section one row per open decision ("D1 · to decide", a click shows its card: data-docs-decision-row, no
  // data-docs-section) and the recorded ones in a collapsed "Decided · N" group
  // demo 2026-12-07 (frame C2): a row is dot · "D1 · question" · its state on the right; the text keeps "D1 · to decide"
  // in order (the question after it, put before the state by CSS order); questions: { [id]: question } ({} : none)
  function decisionRows(at, focus, questions = {}) {
    if (!at) return '';
    const label = t('docs.decision_to_decide', { id: '\u0000' }).split('\u0000');
    const q = (id) => (questions[id] ? ` <span class="docs-decision-row-q" title="${esc(questions[id])}">${esc(questions[id])}</span>` : '');
    const row = (id) => `<li><button type="button" class="docs-decision-row" data-testid="docs-decision-row" data-docs-decision="${esc(id)}" data-docs-decision-row="${esc(id)}"${id === focus ? ' aria-current="true"' : ''}><span class="docs-decision-row-dot" aria-hidden="true"></span><span class="docs-decision-row-id">${esc(`${label[0] || ''}${id}${(label[1] || '').replace(/[^·]*$/, '')}`.trim())}</span> <span class="docs-decision-row-state">${esc((label[1] || '').replace(/^[^·]*·/, '').trim())}</span>${q(id)}</button></li>`;
    const done = at.decided || [];
    const group = done.length ? `<li><details class="docs-decisions-decided" data-testid="docs-decisions-decided"><summary>${esc(t('docs.decisions_decided', { count: done.length }))}</summary><ul class="docs-decided-ids">${done.map((id) => `<li class="docs-decided-id"><span class="docs-decision-row-dot" aria-hidden="true"></span>${esc(id)}${questions[id] ? ` · <span class="docs-decision-row-q">${esc(questions[id])}</span>` : ''}</li>`).join('')}</ul></details></li>` : '';
    return (at.open || []).length || group ? `<li class="docs-decision-rows"><ul>${(at.open || []).map(row).join('')}${group}</ul></li>` : ''; // i18n-ignore
  }
  // the parts of a section row after its name: its state in words, the changes to review, the open notes' count
  function sectionTags(st, n, k) {
    const state = st ? ` <span class="docs-section-state">${SECTION_STATE[st]()}</span>` : '';
    const pend = n > 0 ? ` <span class="docs-section-pending" data-testid="docs-section-pending" title="${esc(remainingText(n))}">${esc(toReviewText(n))}</span>` : '';
    const note = k > 0 ? ` <span class="badge docs-section-notes" data-testid="docs-section-notes" title="${esc(notesText(k))}" aria-label="${esc(notesText(k))}">${k}</span>` : '';
    return `${state}${pend}${note}`;
  }
  function sectionList({ sections, states, current, pending = {}, notes = {}, decisions = {}, focus = null, questions = {} }) {
    const item = (s, i) => {
      const st = states[s.id] || null;
      return `<li><button type="button" class="docs-section-item" data-testid="docs-section-item" data-docs-section="${esc(s.id)}"${st ? ` data-state="${st}"` : ''}${i === current ? ' aria-current="true"' : ''} title="${esc(sectionTitle(s))}"><span class="docs-section-dot" aria-hidden="true"></span><span class="docs-section-name">${esc(sectionTitle(s))}</span>${sectionTags(st, Number(pending[s.id] || 0), Number(notes[s.id] || 0))}</button></li>${decisionRows(decisions[i], focus, questions)}`;
    };
    return `<ol class="docs-section-items">${sections.map(item).join('')}</ol>`; // i18n-ignore
  }

  // #325 the previous / next section links under the section ({ prev, next }: sections or null, absent at an edge)
  function sectionNav({ prev, next }) {
    const link = (s, testid, label, arrow) => (s
      ? `<button type="button" class="btn sm ghost docs-section-link" data-testid="${testid}" data-docs-section="${esc(s.id)}" aria-label="${esc(`${label}: ${sectionTitle(s)}`)}">${arrow === '←' ? `← ${esc(sectionTitle(s))}` : `${esc(sectionTitle(s))} →`}</button>`
      : '<span></span>');
    return `${link(prev, 'docs-section-prev', t('docs.previous_section'), '←')}${link(next, 'docs-section-next', t('docs.next_section'), '→')}`; // i18n-ignore
  }

  // #325 the editor's frame: the section list (with the review) on the left, the section
  // pane (toolbar, #326 the change to review, #327 the open decisions' cards, reader iframe, #362 the changes by request
  // and the Diff page of the git view, mocks, previous / next) on the right, #376 the plan's sign-off box (takes the
  // body's place, docs.js), the writer's drawer (closed) and
  // the foot with the drawer's button and the next step bar (#docs-gate); docs.js fills each box; #333 the interview's
  // box (DocsInterview, over the list and the pane while an intent's interview asks)
  const editorHtml = () => `
    <div id="docs-editor-area" class="hidden">
      <div id="docs-editor" class="docs-editor" data-testid="doc-editor" data-stage="intent">
        <div id="docs-editor-head" class="docs-editor-head"></div>
        <p id="docs-editor-error" class="error small"></p>
        <div id="docs-verdict" class="docs-verdict-box hidden"></div>
        <div id="docs-run-band" class="docs-run-band" data-testid="docs-run-band" role="status" hidden></div>
        <div id="docs-editor-body" class="docs-editor-body">
          <div id="docs-interview-box" class="docs-interview-box" hidden></div>
          <nav id="docs-section-list" class="docs-section-list" data-testid="docs-section-list" aria-label="${t('docs.sections')}">
            <div id="docs-section-items"></div>
            <section id="docs-notes" class="docs-notes hidden"></section>
          </nav>
          <section id="docs-section-pane" class="docs-section-pane" data-testid="docs-section-pane" aria-label="${t('docs.the_document')}">
            <div id="docs-toolbar-box" class="docs-toolbar-box"></div>
            <div id="docs-change-box" class="docs-change-box"></div>
            <div id="docs-decision-box" class="docs-decision-box"></div>
            <iframe id="docs-reader" class="docs-reader" sandbox="allow-same-origin" title="${t('docs.the_document')}"></iframe>
            <div id="docs-note-float" class="docs-note-float hidden" data-testid="docs-note-float" role="region" aria-label="${t('docs.review_notes')}"></div>
            <section id="docs-changes" class="docs-changes" data-testid="doc-changes"></section>
            <section id="docs-diff" class="docs-diff" data-testid="doc-diff" aria-label="${t('docs.diff')}"></section>
            <section id="docs-mocks" class="docs-mocks hidden" data-testid="doc-mocks" aria-label="${t('docs.mocks')}"></section>
            <div id="docs-section-nav" class="docs-section-nav"></div>
          </section>
        </div>
        <section id="docs-writer-drawer" class="docs-writer-drawer" data-testid="docs-writer-drawer" aria-label="${t('docs.writer')}" hidden>
          <div class="docs-writer" data-testid="doc-writer-panel">
            <div id="docs-writer-head" class="docs-writer-head" data-testid="docs-writer-head"></div>
            <div id="docs-chat" class="docs-chat"></div>
          </div>
        </section>
        <div class="docs-editor-foot">
          <button type="button" id="docs-writer-toggle" class="btn sm ghost docs-writer-toggle" data-testid="docs-writer-toggle" data-docs-writer-toggle aria-controls="docs-writer-drawer" aria-expanded="false">${t('docs.writer_open')}</button>
          <div id="docs-gate" class="docs-gate" role="group" aria-label="${t('docs.next_step')}"></div>
        </div>
      </div>
    </div>`;

  // the list's button that opens each document (#633: plan.md, written from the signed-off spec)
  const OPEN_LABEL = { intent: 'docs.open_intent', spec: 'docs.open_spec', plan: 'docs.open_plan' };
  const openLabel = (doc) => t(OPEN_LABEL[doc] || OPEN_LABEL.intent);

  window.DocsPanels = {
    GATE,
    NEXT_STAGE,
    editorHtml,
    gateAnswers,
    nextStepBar,
    openLabel,
    review,
    sectionList,
    sectionNav,
    toolbar,
  };
})();
