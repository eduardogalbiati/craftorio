/* global api, state */
// The sidebar's run queue indicator (#424), next to the Run item: "2 queued · 3 waiting" (the runs waiting for a free
// run slot, #423, and the live runs that only wait for a merge or a person's answer), hidden when both are zero. A click
// opens a small panel listing them in queue order, each a button to where it leads (openEntry, shared with the Runs
// screen): its run, its gate, its parent run, or, for a roadmap item with no run yet, its stage on its project's Roadmap.
// Reads the engine's runs:queue (api.runQueue, areas/runs.js runQueue): on every run event (at most once a second) and
// every 5 s. The Runs screen's Queue and Waiting sections (fronts/build/views/workflows/workflows-runs.js) share
// reasonText and waitsText. Browser: window.RunQueue; Node: module.exports (the model, tested).
(function (root) {
  const t = (...a) => (typeof module === 'object' && module.exports ? require('@craftorio/shared/i18n') : root.I18n)?.t(...a) ?? a[0];
  const REFRESH_MS = 5000;
  const SOON_MS = 1000;

  /** "1 queued · 2 waiting" (a part at zero left out); '' when nothing is queued nor waiting. */
  function indicatorText(q) {
    const queued = q?.queued?.length || 0;
    const waiting = q?.waiting?.length || 0;
    return [
      queued ? t('run_queue.indicator_queued', { count: queued }) : '',
      waiting ? t('run_queue.indicator_waiting', { count: waiting }) : '',
    ].filter(Boolean).join(' · ');
  }
  /** Why a queued entry waits: a returning run (going back to fix its PR, or to work) or a new one waiting for a slot. */
  function reasonText(e) {
    if (e?.reason === 'returning') return e.pr ? t('run_queue.reason_returning_pr', { pr: e.pr }) : t('run_queue.reason_returning');
    return t('run_queue.reason_slot');
  }
  /** What a waiting run waits for: a person's merge or a person's answer at a gate. */
  const waitsText = (w) => t(w?.waits === 'merge' ? 'run_queue.waits_merge' : 'run_queue.waits_gate');

  const api$ = { indicatorText, reasonText, waitsText };
  if (typeof module === 'object' && module.exports) { module.exports = api$; return; }
  root.RunQueue = api$;

  const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
  let timer = null;
  let pending = null;
  let last = { queued: [], waiting: [] };
  const button = () => document.getElementById('nav-run-queue');
  const panel = () => document.getElementById('run-queue-panel');

  function draw() {
    const btn = button();
    if (!btn) return;
    const text = indicatorText(last);
    btn.classList.toggle('hidden', !text);
    const label = btn.querySelector('.nrq-text');
    if (label) label.textContent = text;
    btn.title = t('run_queue.indicator_hint');
    if (!text) close();
    else if (!panel()?.classList.contains('hidden')) drawPanel();
  }
  // the panel's entries: the queue in order, then the runs that only wait
  function drawPanel() {
    const box = panel();
    if (!box) return;
    const entry = (e, key, lead, sub, testid) => {
      const ref = e.issue ? '#' + e.issue : '';
      const title = ref && !String(e.title).startsWith(ref + ' ') && e.title !== ref ? ref + ' ' + e.title : e.title;
      const current = e.runId && state.runId === e.runId && state.view === 'run';
      const pr = state.runMeta?.get(e.runId)?.pr || (e.pr || e.prUrl ? { number: e.pr, url: e.prUrl } : null);
      const badge = root.RunBadges.prBadgeHtml(pr, { compact: true });
      return `<li class="rqp-item" data-testid="${testid}">
        <button type="button" class="rqp-link" data-rq="${key}"${current ? ' aria-current="true"' : ''}>${lead}<span class="rqp-title text-cut" title="${escHtml(title)}">${escHtml(title)}</span></button>
        <span class="rqp-sub muted">${badge}<span>${escHtml(sub)}</span></span>
      </li>`;
    };
    const queued = last.queued.map((e, i) => entry(e, `q${i}`, `<span class="rqp-pos">${e.position}</span>`, reasonText({ reason: e.reason }), 'run-queue-panel-item'));
    const waiting = last.waiting.map((w, i) => entry(w, `w${i}`, '', waitsText(w), 'run-queue-panel-waiting'));
    box.innerHTML = `<div class="rqp-head">${escHtml(t('run_queue.panel_title'))}</div>
      ${queued.length ? `<div class="rqp-lbl">${escHtml(t('run_queue.title'))}</div><ol class="rqp-list">${queued.join('')}</ol>` : ''}
      ${waiting.length ? `<div class="rqp-lbl">${escHtml(t('run_queue.waiting_title'))}</div><ul class="rqp-list">${waiting.join('')}</ul>` : ''}
      ${queued.length || waiting.length ? '' : `<p class="muted small">${escHtml(t('run_queue.panel_empty'))}</p>`}`;
  }
  function open() {
    const box = panel();
    if (!box) return;
    drawPanel();
    box.classList.remove('hidden');
    button()?.setAttribute('aria-expanded', 'true');
    /** @type {HTMLElement | null} */ (box.querySelector('.rqp-link'))?.focus({ preventScroll: true });
  }
  function close() {
    panel()?.classList.add('hidden');
    button()?.setAttribute('aria-expanded', 'false');
  }
  // Where an entry of the queue or the waiting list leads (this panel and the Runs screen): its gate (its run when the
  // gate is not on screen, as the Runs screen's "review"), its run, its parent run (a new child has no run yet), or its
  // roadmap stage, in the item's own project (BacklogActions.focusProject first, as notification-center.js does)
  function openEntry(e) {
    const w = /** @type {any} */ (window);
    if (!e) return null;
    if (e.waits === 'gate' && e.runId) return typeof state === 'object' && state?.runs?.has(e.runId) ? w.openGateOf?.(e.runId) : w.showRun?.(e.runId);
    if (e.runId || e.parentRunId) return w.showRun?.(e.runId || e.parentRunId);
    if (!e.itemId) return null;
    if (e.projectId) w.BacklogActions?.focusProject(e.projectId);
    return e.stage ? w.BacklogActions?.openStage(e.stage) : w.BacklogActions?.showRoadmap();
  }
  function go(key) {
    const e = key[0] === 'q' ? last.queued[Number(key.slice(1))] : last.waiting[Number(key.slice(1))];
    close();
    return openEntry(e);
  }

  async function refresh() {
    if (!button()) return;
    try {
      // runs:queue takes a positional projectId (none: every project), never an options object
      const q = await api.runQueue();
      last = { queued: Array.isArray(q?.queued) ? q.queued : [], waiting: Array.isArray(q?.waiting) ? q.waiting : [] };
    } catch (err) {
      // no workspace yet: read again at the next tick
      console.warn('run queue: read failed', err);
      last = { queued: [], waiting: [] };
    }
    draw();
  }
  // run events come in bursts (logs): one read at most every SOON_MS
  const soon = () => { if (pending) return; pending = setTimeout(() => { pending = null; refresh(); }, SOON_MS); };

  function init() {
    const btn = button();
    if (!btn || btn.dataset.wired) return;
    btn.dataset.wired = '1';
    btn.addEventListener('click', (e) => {
      // The sidebar delegates navigation to every .nav-item. This one only toggles the queue.
      e.stopPropagation();
      if (panel()?.classList.contains('hidden')) open(); else close();
    });
    panel()?.addEventListener('click', (e) => {
      const link = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-rq]'));
      if (link) go(link.dataset.rq || '');
    });
    document.addEventListener('click', (e) => {
      const el = /** @type {Node} */ (e.target);
      if (!panel()?.classList.contains('hidden') && !panel()?.contains(el) && !button()?.contains(el)) close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !panel()?.classList.contains('hidden')) { close(); button()?.focus({ preventScroll: true }); }
    });
    api.onEvent?.(() => soon());
    timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    refresh();
  }
  root.RunQueue.openEntry = openEntry;
  root.RunQueue.refresh = refresh;
  root.RunQueue.soon = soon;
  root.RunQueue.stop = () => clearInterval(timer);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
