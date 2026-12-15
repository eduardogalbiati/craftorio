/* global api, state */
// Sidebar summary and grouped queue. Active attempts come from run-meta, the rest from runs:queue.
// #741: only documents awaiting an answer appear under Needs you. They open directly in Documents.
// #657: the engine pushes the queue as it changes (runs:queue-changed), so it is asked for only as the window opens,
// when the connection comes back and every SAFETY_MS; an engine that does not push it is asked every REFRESH_MS and
// after the runs' events, as before. Until the first answers (the queue's and the active runs') the rows the last
// window showed are drawn (last-state.js), and a read that fails keeps what is shown.
(function (root) {
  const t = (...a) => (typeof module === 'object' && module.exports ? require('@craftorio/shared/i18n') : root.I18n)?.t(...a) ?? a[0];
  const REFRESH_MS = 5000;
  const SAFETY_MS = 60000;
  const SOON_MS = 1000;
  const LAST = 'run-queue';
  const LAST_ROWS = 20;

  /**
   * "1 queued · 2 waiting · 3 documents" (a part at zero left out); '' when nothing is queued, waiting nor on hold.
   * #741: the documents on hold are their own part, never counted among the waiting runs.
   */
  function indicatorText(q) {
    const queued = q?.queued?.length || 0;
    const waiting = q?.waiting?.length || 0;
    const documents = q?.documents?.length || 0;
    return [
      queued ? t('run_queue.indicator_queued', { count: queued }) : '',
      waiting ? t('run_queue.indicator_waiting', { count: waiting }) : '',
      documents ? t('run_queue.indicator_documents', { count: documents }) : '',
    ].filter(Boolean).join(' · ');
  }
  /** #741 where a document on hold stopped: "3 interview questions", "review to read", "ready to sign", "Create issues". */
  function docWaitsText(d) {
    if (d?.waitsFor === 'interview') return Number(d.questions) > 0 ? t('run_queue.doc_waits_interview', { count: Number(d.questions) }) : t('run_queue.doc_waits_interview_open');
    if (d?.waitsFor === 'review') return t('run_queue.doc_waits_review');
    if (d?.waitsFor === 'sign') return t('run_queue.doc_waits_sign');
    if (d?.waitsFor === 'issues') return t('run_queue.doc_waits_issues');
    return t('run_queue.doc_waits_you');
  }
  /** Why a queued entry waits: a returning run (going back to fix its PR, or to work) or a new one waiting for a slot. */
  function reasonText(e) {
    if (e?.reason === 'returning') return e.pr ? t('run_queue.reason_returning_pr', { pr: e.pr }) : t('run_queue.reason_returning');
    return t('run_queue.reason_slot');
  }
  /** What a waiting run waits for: a person's merge or a person's answer at a gate. */
  const waitsText = (w) => t(w?.waits === 'merge' ? 'run_queue.waits_merge' : 'run_queue.waits_gate');

  const api$ = {
    docWaitsText,
    indicatorText,
    reasonText,
    waitsText,
  };
  if (typeof module === 'object' && module.exports) { module.exports = api$; return; }
  root.RunQueue = api$;

  const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
  let timer = null;
  let pending = null;
  let last = { queued: [], waiting: [], documents: [] };
  const answered = { queue: false, active: false }; // what the engine told this window already
  let saved = '';
  const button = () => document.getElementById('nav-run-queue');
  const panel = () => document.getElementById('run-queue-panel');

  const icon = name => root.Icons.icon(name);
  const actionKinds = ['failure', 'decision', 'documents'];
  const kinds = [...actionKinds, 'live', 'external', 'slot', 'hold'];
  const mini = () => document.getElementById('nav-runs');
  const previewLimit = 3;
  let active = [];
  let rows = new Map();
  let origin;
  const waitingKinds = ['external', 'slot', 'hold'];
  const panelKinds = ['failure', 'decision', 'waiting', 'live', 'slot', 'hold'];
  const scopes = { waiting: waitingKinds, actions: actionKinds, all: kinds };
  const kindLabels = () => ({
    failure: t('run_queue.sidebar_failure'),
    decision: t('run_queue.sidebar_decision'),
    live: t('run_queue.sidebar_live'),
    waiting: t('run_queue.sidebar_waiting'),
    external: t('run_queue.sidebar_external'),
    slot: t('run_queue.sidebar_slot'),
    hold: t('run_queue.sidebar_hold'),
  });

  function classify(v, entry, step) {
    if (v?.approvals?.size || entry.waits === 'gate') return 'decision';
    if (entry.queued) return 'slot';
    const status = v?.run?.status;
    if (status === 'failed' || status === 'interrupted') return 'failure';
    if (status === 'paused' || v?.waitingCredits) return 'hold';
    if (entry.waits === 'merge' || step?.type === 'pr_monitor' ||
      (step?.id === 'ci' && step.status === 'waiting')) return 'external';
    return 'live';
  }

  function row(v, entry, id) {
    const r = v?.run;
    const [key, step] = [...(v?.steps || [])].findLast(([, s]) => ['running', 'waiting', 'failed'].includes(s.status)) || [];
    const kind = classify(v, entry, step);
    const ref = entry.issue ? '#' + entry.issue : '';
    const entryTitle = entry.title || entry.itemId || entry.runId || '';
    const title = r ? root.runTitle(r) : ref && !String(entryTitle).includes(ref) ? ref + ' ' + entryTitle : entryTitle;
    const shown = new Set(title.match(/(?:#|\bL-)\d+\b/g));
    const refs = r ? issueRefs(r).split(', ').filter(issue => !shown.has(issue)).join(', ') : '';
    const gate = v?.approvals?.values().next().value;
    // Finished steps are marked done, including failed steps replayed from history.
    const failedStep = kind === 'failure' && v?.events?.findLast(event =>
      event.type === 'step.finished' && (event.error || event.status === 'failed'));
    const stepId = gate?.step_id || failedStep?.step_id || step?.id || key;
    const phase = stepId && agentLabel(stepId, root.runStepNames?.(r) ?? r?.stepNames);
    const status = {
      decision: phase ? t('app.waiting_for_you_at', { step: phase }) : t('run_queue.sidebar_answer'),
      failure: phase ? t('run.stopped_at_step', { step: phase }) : t('run_queue.sidebar_error'),
      external: step?.id === 'ci' ? t('run.timeline_ci_wait') : t('app.run_waiting_for_merge'),
      slot: reasonText(entry), hold: t('run_queue.sidebar_hold'), live: phase || t('app.run_starting'),
    }[kind];
    return { id, kind, title, v, entry, subtitle: [refs, status].filter(Boolean).join(' · ') };
  }

  // An accepted answer takes effect while the next queue poll is still pending.
  function pendingGate(entry) {
    if (!entry.gate) return true;
    const view = state.runs.get(entry.runId);
    return !view?.answered?.has(entry.gate) && !view?.events?.some(event =>
      event.type === 'approval.resolved' && event.approval_id === entry.gate);
  }

  function collect({ waiting, queued, documents }) {
    const map = new Map();
    const add = (e, index) => {
      const key = e.runId || 'queue-' + index;
      map.set(key, row(state.runs.get(e.runId), e, key));
    };
    waiting.forEach(add);
    queued.forEach((e,i) => add({ ...e, queued: true }, i));
    for (const { v, attempt, earlier } of active) {
      const id = v.run.id;
      const item = map.get(id) || row(v, { runId: id }, id);
      map.set(id, { ...item, attempt, earlier });
    }
    // Prefer the document title and destination over a run from an earlier poll.
    for (const entry of documents) {
      map.set(entry.runId, { id: entry.runId, kind: 'decision', title: entry.title, entry, subtitle: docWaitsText(entry) });
    }
    return map;
  }

  function phases(item) {
    const v = item.v;
    if (item.kind === 'slot' || !v || typeof root.runStations !== 'function') return {};
    const stations = root.runStations(v);
    const names = root.runStepNames?.(v.run) ?? v.run.stepNames;
    const current = stations.findIndex(s => ['running', 'waiting', 'failed', 'stopped'].includes(s.state));
    const round = stations[current]?.round;
    const bars = stations.map((station, i) => {
      const name = root.RunProgress.stationLabel(station, t, agentLabel, names);
      const ms = (v.trail?.steps || []).reduce((sum, step) => sum + (station.steps?.includes(step.step) ? step.durationMs || 0 : 0), 0);
      const hint = name + (ms && root.RunMetrics?.duration ? ' · ' + root.RunMetrics.duration(ms) : '');
      const progressClass = i === current ? 'current' : station.state === 'done' ? 'complete' : '';
      return `<i class="${progressClass}" title="${escHtml(hint)}"></i>`;
    }).join('');
    return { round, bar: bars ? `<span class="rq-phases">${bars}</span>` : '' };
  }

  function prBadge(entry) {
    const pr = state.runMeta?.get(entry.runId)?.pr || (entry.pr || entry.prUrl ? { number: entry.pr, url: entry.prUrl } : null);
    return root.RunBadges.prBadgeHtml(pr, { compact: true });
  }

  function itemHtml(item, compact = false) {
    const { kind, title, subtitle, id, v, entry } = item;
    const { round, bar = '' } = compact ? {} : phases(item);
    const caption = round > 1 ? subtitle + ' · ' + t('run_queue.sidebar_round', { n: round }) : subtitle;
    const phase = v?.trail?.steps?.at(-1)?.step;
    const liveIcon = /review|revis/i.test(phase) ? 'eye' : /develop|desenvolv|build|compil/i.test(phase) ? 'code' : 'flow';
    const glyph = { failure: 'circle-alert', decision: entry.document ? 'document' : 'user',
      live: liveIcon, external: 'git-merge', slot: 'clock', hold: 'clock' }[kind];
    const testid = compact ? 'run-queue-sidebar-item' : 'run-queue-panel-item';
    const current = entry.runId && state.runId === entry.runId && state.view === 'run';
    const badge = compact || entry.document ? '' : prBadge(entry);
    const doc = entry.document ? ` data-document="${escHtml(entry.document)}"` : '';
    const workflow = v?.run.workflow?.replace(/\.ya?ml$/i, '');
    const hint = [title, workflow && !title.startsWith(workflow) && workflow, subtitle].filter(Boolean).join(' · ');
    const attempt = item.attempt > 1 ? `<span class="nav-run-attempt-chip" data-testid="nav-run-attempt">
      ${escHtml(t('backlog_roadmap.attempt_n', { n: item.attempt }))}</span>` : '';
    const card = `<button type="button" class="rq-entry rq-${kind}" data-rq="${escHtml(id)}" data-kind="${kind}"${doc}
      data-testid="${testid}" title="${escHtml(hint)}"${current ? ' aria-current="true"' : ''}>
      <span title="${escHtml(subtitle)}">${icon(glyph)}</span>
      <span class="rq-copy"><b>${escHtml(title)}</b><small>${escHtml(caption)}</small>${bar}</span>
      ${attempt}${badge}${compact ? '' : icon('chevron-right')}</button>`;
    return item.earlier?.length ? attemptGroup(item, card) : card;
  }

  function attemptGroup(item, card) {
    const earlier = item.earlier.map(run => {
      const timestamp = new Date(run.finishedAt || run.startedAt);
      const when = Number.isNaN(+timestamp) ? '' : fmtRelative(timestamp.toISOString());
      const title = [t('app.open_earlier_attempt', { run: root.runTitle(run) }), run.error].filter(Boolean).join(' · ');
      return `<button type="button" class="nav-run-attempt st-${runSessionStatus(run.status)}"
        data-testid="nav-run-earlier" data-rq-earlier="${escHtml(run.id)}" title="${escHtml(title)}"
        ${run.id === state.runId && state.view === 'run' ? 'aria-current="true"' : ''}>
        <span class="status-dot"></span><span class="nav-run-text"><span class="nav-run-sub">
        <span class="nav-run-at">${escHtml(statusLabel(run))}</span><span class="nav-run-when">${escHtml(when)}</span></span>
        ${run.error ? `<span class="nav-run-error">${escHtml(run.error)}</span>` : ''}</span></button>`;
    }).join('');
    const opened = item.earlier.some(run => run.id === state.runId) ? ' open' : '';
    return `<div class="nav-run-group">${card}<details class="nav-run-attempts" data-attempts="${escHtml(item.id)}"${opened}>
      <summary data-testid="nav-run-attempts">${escHtml(t('app.earlier_attempts', { count: item.earlier.length }))}</summary>
      ${earlier}</details></div>`;
  }

  function updateQueueRows(box, html) {
    if (box._html === html) return;
    const opened = new Set([...box.querySelectorAll('.nav-run-attempts[open]')].map(el => el.dataset.attempts));
    box.innerHTML = html;
    box._html = html;
    for (const el of box.querySelectorAll('.nav-run-attempts')) {
      if (opened.has(el.dataset.attempts)) el.open = true;
    }
  }

  function drawIndicator(btn, { failure, decision, documents, live }, labels, queue) {
    const actions = failure.length + decision.length + documents.length;
    root.ViewRegistry?.setQueueCount?.(actions);
    const count = actions || live.length || rows.size;
    const name = actions ? decision.length || documents.length ? t('run_queue.sidebar_needs') : labels.failure
      : live.length ? labels.live : rows.size ? t('run_queue.sidebar_waiting') : t('run_queue.sidebar_runs');
    const summary = indicatorText(queue);
    btn.dataset.panel = actions ? 'actions' : 'all';
    btn.title = summary || name;
    btn.setAttribute('aria-label', summary ? `${name} · ${summary}` : name);
    const badge = count ? `<span>${count}</span>` : '';
    const html = `${escHtml(name)}${badge}${icon('chevron-right')}`;
    if (btn._text === html) return;
    btn.innerHTML = html;
    btn._text = html;
  }

  function sidebarFooter(live, actions, shown) {
    if (rows.size && rows.size <= shown) return '';
    const count = rows.size;
    const label = count === 1 ? t('run_queue.sidebar_one') : t('run_queue.sidebar_total', { count });
    const running = actions && live.length ? `${live.length} ${escHtml(t('run_queue.sidebar_running'))}` : '';
    if (!count) return `<button type="button" class="rq-foot" data-all>${escHtml(t('run_queue.sidebar_history'))}${icon('chevron-right')}</button>`;
    return `<button type="button" class="rq-foot" data-panel>${running}<span>${escHtml(label)}${icon('chevron-right')}</span></button>`;
  }

  function summaryHtml(buckets, labels) {
    const { live } = buckets;
    // Show one of each action first, then fill unused slots in the same order.
    const groups = actionKinds.map(k => buckets[k]).filter(group => group.length);
    const priority = [...groups.map(group => group[0]), ...groups.flatMap(group => group.slice(1))];
    const actions = priority.length;
    const visible = (actions ? priority : live).slice(0, previewLimit);
    const remaining = actions ? actions - visible.length : 0;
    const waits = waitingKinds.filter(k => buckets[k].length).map(k => `${buckets[k].length} ${labels[k].toLowerCase()}`).join(' · ');
    const more = remaining ? `<button type="button" data-panel="actions">+${remaining} ${escHtml(t('run_queue.sidebar_more'))}</button>` : '';
    const waiting = waits ? `<button type="button" class="rq-waits" data-panel="waiting">${icon('clock')}<span>${escHtml(waits)}</span></button>` : '';
    return visible.map(item => itemHtml(item, true)).join('') + more + waiting + sidebarFooter(live, actions, visible.length);
  }

  function draw() {
    const box = mini(), btn = button(), queuePanel = panel();
    if (!box || !btn || !queuePanel) return;
    const documents = last.documents.filter(pendingGate);
    const docIds = new Set(last.documents.map(d => d.runId));
    const queue = {
      documents,
      waiting: last.waiting.filter(e => !docIds.has(e.runId) && pendingGate(e)),
      queued: last.queued.filter(e => !docIds.has(e.runId)),
    };
    rows = collect(queue);
    keepOrRecall();
    const buckets = Object.fromEntries(kinds.map(k => [k, []]));
    for (const item of rows.values()) buckets[item.entry.document ? 'documents' : item.kind].push(item);
    const labels = kindLabels();
    drawIndicator(btn, buckets, labels, queue);
    const html = summaryHtml(buckets, labels);
    box.parentElement?.classList.toggle('rq-moving', buckets.live.length > 0);
    updateQueueRows(box, html);
    if (!queuePanel.classList.contains('hidden')) drawPanel(queuePanel, buckets, labels);
  }

  // Before both answers, the last window's rows stand for what is still unknown; after them, this window's are kept
  function keepOrRecall() {
    if (!answered.queue || !answered.active) {
      for (const r of root.LastState?.read(LAST) || []) if (!rows.has(r.id)) rows.set(r.id, r);
      return;
    }
    const now = [...rows.values()].slice(0, LAST_ROWS).map(({ id, kind, title, subtitle, entry }) => ({ id, kind, title, subtitle, entry }));
    const key = JSON.stringify(now);
    if (key === saved) return;
    saved = key;
    root.LastState?.save(LAST, now);
  }

  function drawPanel(box, buckets, labels) {
    // Only the panel groups human and external waits together. The sidebar counts them separately.
    const groups = { ...buckets, waiting: [...buckets.documents, ...buckets.external] };
    const html = panelKinds.filter(k => groups[k].length).map(k => {
      const attrs = k === 'waiting' ? ' data-testid="run-queue-panel-waiting"' : '';
      return `<details open data-kind="${k}"${attrs}><summary class="rq-${k}">${escHtml(labels[k])} · ${groups[k].length}
        ${icon('chevron-down')}</summary>${groups[k].map(item => itemHtml(item)).join('')}</details>`;
    }).join('');
    const list = box.querySelector('.rq-list');
    const content = html || `<p>${escHtml(t('run_queue.sidebar_panel_empty'))}</p>`;
    if (!list || list._html === content) return;
    const expanded = new Map([...list.querySelectorAll('details[data-kind]')].map(d => [d.dataset.kind, d.open]));
    const focus = document.activeElement;
    const scroll = list.scrollTop;
    const scope = scopes[box.dataset.scope] || kinds;
    updateQueueRows(list, content);
    for (const d of list.querySelectorAll('details[data-kind]')) {
      const kind = d.dataset.kind;
      const inScope = kind === 'waiting'
        ? ['documents', 'external'].some(k => scope.includes(k) && buckets[k].length)
        : scope.includes(kind);
      d.open = expanded.get(kind) ?? inScope;
      if (focus?.tagName === 'SUMMARY' && focus.parentElement?.dataset.kind === d.dataset.kind) d.firstElementChild?.focus({ preventScroll: true });
    }
    if (focus?.dataset.rq) [...list.querySelectorAll('[data-rq]')].find(b => b.dataset.rq === focus.dataset.rq)?.focus({ preventScroll: true });
    list.scrollTop = scroll;
  }

  function open(from) {
    origin = from;
    if (from.classList.contains('rail-queue')) {
      document.body.append(panel());
      panel().classList.add('rq-floating');
      from.setAttribute('aria-expanded', 'true');
    }
    const box = panel();
    box.dataset.scope = from.dataset.panel || 'all';
    box.innerHTML = `<div class="rq-head"><b>${escHtml(t('run_queue.sidebar_runs'))}</b>
      <button type="button" data-all data-testid="run-queue-all">${escHtml(t('run_queue.sidebar_all'))}${icon('arrow-right')}</button>
      <button type="button" data-close aria-label="${escHtml(t('common.close'))}">${icon('close')}</button>
      </div><div class="rq-list"></div>`;
    box.classList.remove('hidden');
    button().setAttribute('aria-expanded', 'true');
    draw();
    if (from.matches(':focus-visible')) box.querySelector('[data-close]')?.focus({ preventScroll: true });
  }
  function close(restore = false) {
    panel().classList.add('hidden');
    if (panel().classList.contains('rq-floating')) {
      panel().classList.remove('rq-floating');
      button().parentElement.append(panel());
      origin?.setAttribute('aria-expanded', 'false');
    }
    button().setAttribute('aria-expanded','false');
    if (restore) (origin?.isConnected ? origin : button()).focus({ preventScroll: true });
  }
  root.RunQueue.setActive = list => { active = list; draw(); };
  // the engine said which runs are active (app.js loadActiveRuns): the rows recalled for them go
  root.RunQueue.activeRead = () => { if (answered.active) return; answered.active = true; draw(); };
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

  async function refresh() {
    if (!button()) return;
    try {
      // runs:queue takes a positional projectId (none: every project), never an options object
      take(await api.runQueue());
    } catch (err) {
      // no workspace yet, or an engine that did not answer: what is shown stays, read again at the next tick
      console.warn('run queue: read failed', err);
    }
  }
  // the engine's queue, asked for or pushed
  function take(q) {
    const list = (v) => (Array.isArray(v) ? v : []);
    last = { queued: list(q?.queued), waiting: list(q?.waiting), documents: list(q?.documents) };
    answered.queue = true;
    draw();
  }
  // run events come in bursts (logs): one read at most every SOON_MS
  const soon = () => { if (pending) return; pending = setTimeout(() => { pending = null; refresh(); }, SOON_MS); };

  function onQueueClick(e) {
    const btn = button(), box = panel();
    const link = e.currentTarget === btn ? btn : e.target.closest('button, [data-all], [data-rq], [data-rq-earlier]');
    if (!link) return;
    if (link.hasAttribute('data-panel') || link === btn) {
      if (box.classList.contains('hidden') || box.dataset.scope !== (link.dataset.panel || 'all')) open(link);
      else close(true);
      return;
    }
    if (link.hasAttribute('data-close')) return close(true);
    close();
    if (link.hasAttribute('data-all')) {
      state.workflowsTab = 'runs';
      return showView('workflows', { tab: 'runs' });
    }
    if (link.dataset.rqEarlier) return openEntry({ runId: link.dataset.rqEarlier });
    const item = rows.get(link.dataset.rq);
    if (!item) return;
    if (item.entry.document) {
      const { item: key, document: doc, runId, projectId } = item.entry;
      return root.DocsActions?.openDoc(key, doc, { runId, projectId: projectId || null });
    }
    return openEntry(item.kind === 'decision' ? { ...item.entry, waits: 'gate' } : item.entry);
  }

  function init() {
    const btn = button(), box = mini(), queuePanel = panel();
    if (!btn || !box || !queuePanel || btn.dataset.wired) return;
    btn.dataset.wired = '1';
    for (const el of [btn, box, queuePanel]) el.addEventListener('click', onQueueClick);
    const outside = e => {
      if (!queuePanel.classList.contains('hidden') && !e.target.closest?.(".rail-queue") && ![btn, box, queuePanel].some(el => el === e.target || el === e.currentTarget || el.contains(e.target))) close();
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !queuePanel.classList.contains('hidden')) { e.stopPropagation(); close(true); }
    });
    const pushes = typeof api.onRunQueueChanged === 'function';
    if (pushes) api.onRunQueueChanged(take);
    else api.onEvent?.(() => soon());
    api.onReconnect?.(() => refresh());
    timer = setInterval(() => { if (!document.hidden) refresh(); }, pushes ? SAFETY_MS : REFRESH_MS);
    draw();
    refresh();
  }
  root.RunQueue.toggleRail = (from) => panel().classList.contains('hidden') ? open(from) : close(true);
  root.RunQueue.openEntry = openEntry;
  root.RunQueue.refresh = refresh;
  root.RunQueue.soon = soon;
  root.RunQueue.stop = () => clearInterval(timer);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
