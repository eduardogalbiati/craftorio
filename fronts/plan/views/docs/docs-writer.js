// @ts-check
// Documents screen (#328, views/docs/docs.js): the writer drawer and its queue in context (frames C3 / C3b). A
// request: { id, text, section, passage, selection, attachments? }. Pure part (Node and page): requestFor({ text,
// selection, markdown }) → the request with the `##` section holding the selection (DocsSections.split) and the
// passage; add / edit / remove → a NEW queue (ids unique strings; a blank text changes nothing); sendState({ moment,
// gate }) → { ok, why }: the queue is sent only at the open edit gate with no moment running (DocsRun.current), held
// while the reviewer reads; modes(run) → "Apply now" paused while the reviewer reads, "Queue" always usable;
// toggleQueue / close / closesOn: the drawer's state { panel, back }, collapsing the queue returns to the panel it
// was opened from, Esc closes. Page part: headerHtml (title · selection · queue toggle · the close × last, tooltip
// "Close (Esc)"), queueHtml (each request with its section and passage, edit / remove, apply), selectionActionsHtml
// (the "Apply now" / "Queue" chip over a selected passage). Uses app.js globals (esc, t).
// Browser: window.DocsWriter; Node: module.exports (add, close, closesOn, edit, modes, remove, requestFor, sendState,
// toggleQueue).
(function (root) {
  'use strict';

  /** @type {Record<string, any>} */
  const g = /** @type {Record<string, any>} */ (/** @type {unknown} */ (root)); // the page's window or Node's globalThis
  const sections = () => (typeof module === 'object' && module.exports ? require('./docs-sections.js') : g.DocsSections);

  /**
   * @typedef {{ start: number, end: number }} Lines
   * @typedef {{ file?: string, anchor?: string, lines?: Lines, passage?: string, context?: any, version?: string }} Selection
   * @typedef {{ id?: string, text: string, section?: string, passage?: string, selection?: Selection, attachments?: any[] }} Request
   * @typedef {{ moment?: string | null, gate?: { edit?: any } | null }} RunState
   * @typedef {{ panel?: string, back?: string | null }} DrawerState
   */

  /** @param {{ text?: string, selection?: Selection, markdown?: string }} args */
  function requestFor({ text, selection, markdown }) {
    const at = Number(selection?.lines?.start);
    const hit = (sections().split(markdown || '') || []).find((/** @type {any} */ s) => s.start <= at && at <= s.end);
    return { text: String(text || '').trim(), section: hit ? hit.title : '', passage: String(selection?.passage || '').trim(), selection };
  }

  /** @param {Request[]} queue */
  function nextId(queue) {
    const used = new Set((queue || []).map((q) => q.id));
    let n = (queue || []).length + 1;
    while (used.has(`q${n}`)) n += 1;
    return `q${n}`;
  }

  /** @param {Request[]} queue @param {Request} request */
  function add(queue, request) {
    const list = queue || [];
    const text = String(request?.text || '').trim();
    if (!text) return list.slice();
    return list.concat([{ ...request, text, id: nextId(list) }]);
  }

  /** @param {Request[]} queue @param {string} id @param {string} text */
  function edit(queue, id, text) {
    const clean = String(text || '').trim();
    return (queue || []).map((q) => (q.id === id && clean ? { ...q, text: clean } : q));
  }

  /** @param {Request[]} queue @param {string} id */
  const remove = (queue, id) => (queue || []).filter((q) => q.id !== id);

  /** @param {RunState} run */
  function sendState(run) {
    if (run?.gate?.edit && !run?.moment) return { ok: true, why: '' };
    return { ok: false, why: run?.moment === 'reviewing' ? 'docs.queue_wait_review' : 'docs.queue_wait' };
  }

  /** @param {RunState} run */
  function modes(run) {
    const reading = run?.moment === 'reviewing';
    return { now: { disabled: reading, why: reading ? 'docs.apply_now_wait_review' : '' }, queue: { disabled: false, why: '' } };
  }

  /** @param {DrawerState} state */
  function toggleQueue(state) {
    if (state?.panel === 'queue') return { panel: state.back || 'closed', back: null };
    return { panel: 'queue', back: state?.panel || 'closed' };
  }

  /** @param {DrawerState} [_state] */
  const close = (_state) => ({ panel: 'closed', back: null });

  /** @param {{ key?: string }} e */
  const closesOn = (e) => e?.key === 'Escape';

  const api = { add, close, closesOn, edit, modes, remove, requestFor, sendState, toggleQueue };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  // esc and t: app.js's page globals (lexical, not window properties), as docs-changes.js uses them

  // the queue toggle (C3 "2 na fila ▾" / "Fila vazia", C3b "Ocultar a fila ▴"); aria-expanded tells whether it is open
  /** @param {number} count @param {boolean} open */
  function toggleHtml(count, open) {
    const label = open ? t('docs.queue_hide') : count > 0 ? t('docs.queue_count', { count }) : t('docs.queue_none');
    return `<button type="button" class="docs-queue-toggle${count > 0 ? ' has-items' : ''}" data-docs-queue-toggle aria-expanded="${open ? 'true' : 'false'}" data-testid="docs-queue-toggle">` + // i18n-ignore
      `${esc(label)}${open && count > 0 ? ` <span class="badge">${count}</span>` : ''} <span aria-hidden="true">${open ? '▴' : '▾'}</span></button>`; // i18n-ignore
  }

  // the drawer's header row: "Ask the writer" · the selection · Queue · ×
  /** @param {{ request?: { section?: string, passage?: string } | null, queueCount?: number, queueOpen?: boolean }} args */
  function headerHtml({ request, queueCount = 0, queueOpen = false }) {
    const section = request?.section ? `<span class="docs-writer-sel-section">${esc(request.section)}</span>` : ''; // i18n-ignore
    const passage = request?.passage ? `<span class="docs-writer-sel-passage" title="${esc(request.passage)}">“${esc(request.passage)}”</span>` : ''; // i18n-ignore
    const sep = section && passage ? '<span class="muted" aria-hidden="true">·</span>' : ''; // i18n-ignore
    const tip = esc(t('docs.writer_close_tooltip'));
    return '<div class="docs-writer-head-row">' + // i18n-ignore
      `<h3 class="docs-writer-title">${esc(t('docs.writer_open'))}</h3>` + // i18n-ignore
      `<span class="docs-writer-sel" data-testid="docs-writer-selection">${section}${sep}${passage}</span>` + // i18n-ignore
      toggleHtml(queueCount, queueOpen) +
      `<button type="button" class="icon-btn docs-writer-close" data-testid="docs-writer-close" data-docs-writer-close title="${tip}" aria-label="${tip}">${window.Icons.icon('close')}</button>` + // i18n-ignore
      '</div>';
  }

  // the queue (C3b): its header (the count, the toggle, the apply control) always shown, the requests always in the
  // page (hidden while it is collapsed, C3), each with its section and its passage, edit / remove, and the error of a
  // send that failed
  /** @param {Request[]} queue @param {{ send?: { ok: boolean, why?: string, text?: string }, editing?: string | null, open?: boolean }} [opts] */
  function queueHtml(queue, opts = {}) {
    const send = opts.send || { ok: true, why: '' };
    const list = queue || [];
    const open = opts.open !== false;
    const items = list.map((/** @type {Request & { error?: string }} */ q) => {
      const id = esc(q.id);
      const body = opts.editing === q.id
        ? `<input type="text" class="docs-queue-input" data-docs-queue-input="${id}" value="${esc(q.text)}" aria-label="${esc(t('docs.queue_edit'))}">` // i18n-ignore
        : `<span class="docs-queue-text" title="${esc(q.text)}">${esc(q.text)}</span>`; // i18n-ignore
      // C3b: the section, the passage on up to two lines, then the request.
      return `<li class="docs-queue-item" data-testid="docs-queue-item" data-docs-queue-id="${id}">` + // i18n-ignore
        '<div class="docs-queue-where">' + // i18n-ignore
        `<span class="docs-queue-section" data-testid="docs-queue-item-section">${esc(q.section || t('docs.section_intro'))}</span>` + // i18n-ignore
        `<span class="docs-queue-passage" data-testid="docs-queue-item-passage" title="${esc(q.passage || '')}">“${esc(q.passage || '')}”</span>` + // i18n-ignore
        '</div>' + body + // i18n-ignore
        (q.error ? `<span class="error small docs-queue-error" title="${esc(q.error)}">${esc(q.error)}</span>` : '') + // i18n-ignore
        '<span class="docs-queue-actions">' + // i18n-ignore
        `<button type="button" class="btn sm ghost" data-docs-queue-edit="${id}">${esc(t('docs.queue_edit'))}</button>` + // i18n-ignore
        `<button type="button" class="docs-chip-x" data-docs-queue-remove="${id}" aria-label="${esc(t('docs.remove_from_queue'))}" title="${esc(t('docs.remove_from_queue'))}">${window.Icons.icon('close')}</button>` + // i18n-ignore
        '</span></li>'; // i18n-ignore
    }).join('');
    const whyText = send.ok ? '' : send.text || t(send.why || ''); // send.text: already in the interface's words (#332)
    const why = send.ok ? '' : ` disabled title="${esc(whyText)}"`; // i18n-ignore
    return `<div class="docs-writer-queue${open ? ' open' : ''}" data-testid="docs-writer-queue">` + // i18n-ignore
      '<div class="docs-queue-head">' + toggleHtml(list.length, open) + '</div>' + // i18n-ignore
      (!list.length ? (open ? `<p class="muted small">${esc(t('docs.queue_empty'))}</p>` : '') // i18n-ignore
        : `<ol class="docs-queue-list"${open ? '' : ' hidden'}>${items}</ol>`) + // i18n-ignore
      // C3b: "Apply the queue" at the bottom right, secondary (the bar's button stays the only filled one), why when off
      (list.length ? '<div class="docs-queue-foot">' + // i18n-ignore
        (!send.ok ? `<span class="muted small docs-queue-why">${esc(whyText)}</span>` : '') + // i18n-ignore
        `<button type="button" class="btn sm ghost docs-queue-apply" data-docs-queue-apply${why}>${esc(t('docs.apply_queued'))}</button></div>` : '') + // i18n-ignore
      '</div>';
  }

  // the page's drawer, queue and selection actions over the open document (docs.js's docs.open: selection, queue,
  // mode, drawer { panel, back }, queueEditing). ctx: { docs, moment(o), setDrawer(open), drawerOpen(), applyQueue(),
  // refreshChat() }
  /** @param {any} ctx */
  function create(ctx) {
    const $ = (/** @type {string} */ s) => document.querySelector(s);
    const runOf = (/** @type {any} */ o) => ({ moment: ctx.moment(o)?.id || null, gate: o.gate });
    /** @param {any} o @returns {{ ok: boolean, why?: string, text?: string }} */
    function sendOf(o) {
      const locked = ctx.readOnly?.(o); // #332 on the read-only original the queue is not applied
      if (locked) return { ok: false, text: locked };
      if (o.requesting || o.answering) return { ok: false, why: 'docs.primary_wait_request' };
      return o.runId ? sendState(runOf(o)) : { ok: false, why: 'docs.queue_wait' };
    }
    // #566 no Apply now / Queue choice: a request asked while the writer is busy (or the reviewer reads) waits in
    // "Your requests" by itself and is applied when the writer waits again (docs.js onApprovalRequested)
    /** @param {any} o */
    function syncMode(o) { o.mode = sendState(runOf(o)).ok ? 'now' : 'queue'; }
    function render() {
      const o = ctx.docs.open;
      if (!o) return;
      const s = o.selection;
      const head = $('#docs-writer-head');
      if (head) head.innerHTML = headerHtml({ request: s ? { section: s.title, passage: s.text } : null, queueCount: o.queue.length, queueOpen: o.drawer?.panel === 'queue' });
      syncMode(o);
      const acts = $('#docs-selection-box');
      if (acts) acts.innerHTML = '';
      const box = $('#docs-queue');
      if (!box) return;
      const field = () => /** @type {HTMLInputElement | null} */ (box.querySelector('[data-docs-queue-input]'));
      const typing = field()?.value; // a redraw while a request is edited keeps what was typed
      const open = o.drawer?.panel === 'queue'; // an open empty queue says so (C3b), a collapsed one draws nothing
      box.innerHTML = o.queue.length || open ? queueHtml(o.queue, { send: sendOf(o), open, editing: o.queueEditing }) : '';
      const input = field();
      if (input && typing != null) input.value = typing;
      input?.focus({ preventScroll: true });
    }
    /** @param {any} o */
    function closeDrawer(o) {
      o.drawer = close(o.drawer);
      o.queueEditing = null;
      ctx.setDrawer(false);
    }
    // a click of the drawer's header, the queue or the selection actions: true when it was one of them
    /** @param {(sel: string) => HTMLElement | null} el @param {any} o */
    function click(el, o) {
      if (el('[data-docs-writer-close]')) { closeDrawer(o); return true; }
      if (el('[data-docs-queue-toggle]')) {
        o.drawer = toggleQueue(o.drawer?.panel === 'queue' ? o.drawer : { panel: ctx.drawerOpen() ? 'chat' : 'closed' });
        if (o.drawer.panel === 'closed') closeDrawer(o);
        else ctx.setDrawer(true);
        render();
        return true;
      }
      const ed = el('[data-docs-queue-edit]');
      if (ed) { o.queueEditing = ed.dataset.docsQueueEdit; render(); return true; }
      const rm = el('[data-docs-queue-remove]');
      if (rm) { o.queue = remove(o.queue, rm.dataset.docsQueueRemove || ''); render(); ctx.docs.chat?.setMessages?.(o.messages); return true; } // #566 its waiting message too
      if (el('[data-docs-queue-apply]')) { ctx.applyQueue(); return true; }
      return false;
    }
    // Enter saves a queued request being edited, Esc cancels it; elsewhere Esc closes the drawer (the page or the reader)
    /** @param {KeyboardEvent} e */
    function keydown(e) {
      const o = ctx.docs.open;
      if (!o || e.defaultPrevented) return;
      const target = /** @type {Element | null} */ (e.target);
      const input = /** @type {HTMLInputElement | null} */ (target?.closest?.('[data-docs-queue-input]') || null);
      if (input && (e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault();
        if (e.key === 'Enter') o.queue = edit(o.queue, input.dataset.docsQueueInput || '', input.value);
        o.queueEditing = null;
        render();
        ctx.docs.chat?.setMessages?.(o.messages); // #566 its waiting message reads the new text
        return;
      }
      if (closesOn(e) && ctx.drawerOpen() && !document.querySelector('.modal:not(.hidden)')) closeDrawer(o);
    }
    // the run back at the edit gate with requests queued (the sign-off closed the drawer): the queue shown open, its
    // Apply ready, the drawer remembering it was closed
    /** @param {any} o */
    function showQueue(o) {
      if (!o?.queue?.length || o.drawer?.panel === 'queue') return;
      o.drawer = { panel: 'queue', back: ctx.drawerOpen() ? 'chat' : 'closed' };
      ctx.setDrawer(true);
      render();
    }
    return { click, closeDrawer, keydown, render, sendOf, showQueue, syncMode };
  }

  // the chip over a selected passage: "Apply now" or "Queue"
  /** @param {{ now?: { disabled: boolean, why: string }, queue?: { disabled: boolean, why: string } }} [m] */
  function selectionActionsHtml(m = {}) {
    const btn = (/** @type {string} */ id, /** @type {string} */ key, /** @type {any} */ mode, /** @type {string} */ cls) => {
      const off = mode?.disabled ? ` disabled title="${esc(t(mode.why))}"` : ''; // i18n-ignore
      return `<button type="button" class="${cls}" data-docs-selection-action="${id}"${off}>${esc(t(key))}</button>`; // i18n-ignore
    };
    // #322: the reason a mode is off stays visible too.
    return '<div class="docs-selection-actions" data-testid="docs-selection-actions" role="toolbar">' + // i18n-ignore
      btn('now', 'docs.apply_now', m.now, 'btn sm ghost') + btn('queue', 'docs.queue', m.queue, 'btn sm ghost') + // i18n-ignore
      (m.now?.disabled ? `<span class="muted small">${esc(t(m.now.why))}</span>` : '') + '</div>'; // i18n-ignore
  }

  g.DocsWriter = { ...api, create, headerHtml, queueHtml, selectionActionsHtml };
})(typeof window !== 'undefined' ? window : globalThis);
