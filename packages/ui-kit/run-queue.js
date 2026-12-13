/* global api, state */
// Sidebar summary and grouped queue. Active attempts come from run-meta, queued and waiting entries from runs:queue.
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

  const icon = name => root.Icons.icon(name);
  const label = (key, args) => escHtml(t('run_queue.sidebar_' + key, args));
  const kinds = ['failure', 'decision', 'live', 'external', 'slot', 'hold'];
  const mini = () => document.getElementById('nav-runs');
  const previewLimit = 3;
  let active = [];
  let rows = new Map();
  let origin;
  const waitingKinds = ['external', 'slot', 'hold'];
  const scopes = { waiting: waitingKinds, actions: ['failure', 'decision'], all: kinds };
  const isDoc = r => /(^|\/)write-doc(?:\.ya?ml)?$/.test(r?.workflow || r?.file || '') && r.inputs?.item && r.inputs.document;

  function classify(v, entry, step) {
    if (v?.approvals.size || entry.waits === 'gate') return 'decision';
    if (entry.queued) return 'slot';
    const status = v?.run.status;
    if (status === 'failed' || status === 'interrupted') return 'failure';
    if (status === 'paused' || v?.waitingCredits) return 'hold';
    if (entry.waits === 'merge' || step?.type === 'pr_monitor' ||
      (step?.id === 'ci' && step.status === 'waiting')) return 'external';
    return 'live';
  }

  function row(v, entry, id) {
    const r = v?.run;
    const step = [...(v?.steps?.values() || [])].reverse().find(s => ['running','waiting','failed'].includes(s.status));
    const kind = classify(v, entry, step);
    const title = r ? root.runTitle(r) : entry.title || entry.itemId || entry.runId;
    const ref = r ? issueRefs(r) : entry.issue ? '#' + entry.issue : '';
    const phase = step?.id && agentLabel(step.id, root.runStepNames?.(r) ?? r?.stepNames);
    const status = {
      decision: isDoc(r) ? t('run_queue.sidebar_document') : t('run_queue.sidebar_answer'),
      failure: phase ? t('run.stopped_at_step', { step: phase }) : t('run_queue.sidebar_error'),
      external: step?.id === 'ci' ? t('run.timeline_ci_wait') : t('app.run_waiting_for_merge'),
      slot: reasonText(entry), hold: t('run_queue.sidebar_hold'), live: phase || t('app.run_starting'),
    }[kind];
    return { id, kind, title, v, entry, subtitle: [ref && !String(title).includes(ref) && ref, status].filter(Boolean).join(' · ') };
  }

  function collect() {
    const map = new Map();
    const add = (e, index) => {
      const key = e.runId || 'queue-' + index;
      map.set(key, row(state.runs.get(e.runId), e, key));
    };
    last.waiting.forEach(add);
    last.queued.forEach((e,i) => add({ ...e, queued: true }, i));
    for (const v of active) {
      const id = v.run.id;
      if (!map.has(id)) map.set(id, row(v, { runId: id }, id));
    }
    return map;
  }

  // Temporary visual preview. No simulated ids are passed to the engine or the router.
  let scenario;
  let previewId;
  let historyRows;
  let historyStatus = '';
  // Local interaction preview only. No run or issue is changed.
  const dismissed = new Map();
  let archive = '';
  const canPreview = () => state.simulationOnly && ['mixed','failure'].includes(scenario?.value);
  const previewKey = id => scenario.value + ':' + id;

  function failureRow(item, compact = false) {
    const base = itemHtml(item, compact);
    if (!canPreview() || item.kind !== 'failure' || !item.destination) return base;
    const action = '<button type="button" class="rq-dismiss" data-dismiss="' + escHtml(item.id) +
      '" aria-label="Dispensar ' + escHtml(item.title) + '">Dispensar</button>';
    return '<div class="rq-failure-line">' + base + action + '</div>';
  }

  function historyHtml() {
    const entries = [...dismissed.entries()].reverse();
    const tabs = '<div class="rq-filters">' + [['dismissed','Dispensadas'],['resolved','Superadas']].map(([key,name]) =>
      '<button type="button" data-archive="' + key + '" aria-pressed="' + (archive === key) + '">' + name + '</button>').join('') + '</div>';
    if (archive === 'resolved') return tabs + '<div class="rq-record">' + icon('circle-check') +
      '<span class="rq-copy"><b>Busca por cliente</b><small>#768 · Nova tentativa concluída</small></span></div>';
    return tabs + (entries.map(([key,entry]) => '<div class="rq-record">' + icon('history') +
      '<span class="rq-copy"><b>' + escHtml(entry.title) + '</b><small>' + escHtml(entry.ref) +
      '</small></span><button type="button" data-restore="' + escHtml(key) + '">' + icon('undo') + 'Desfazer</button></div>').join('') ||
      '<p>Nenhuma falha dispensada nesta prévia.</p>');
  }

  function drawPreview(box) {
    const controls = box.querySelector('.rq-preview-controls');
    const html = canPreview() ? '<div class="rq-nav"><span>Simulação</span><button type="button" data-history>' +
      (archive ? 'Voltar à fila' : icon('history') + ' Histórico de falhas') + '</button></div>' : '';
    if (controls._html !== html) { controls.innerHTML = html; controls._html = html; }
  }

  function previewAction(link) {
    if (!canPreview()) return false;
    const box = panel();
    const data = link.dataset;
    if (data.dismiss) {
      const item = rows.get(data.dismiss);
      if (!item?.destination || item.kind !== 'failure') return true;
      const inside = box.contains(link);
      dismissed.set(previewKey(item.id), { title: item.title, ref: item.subtitle.split(' · ')[0] });
      previewId = null;
      draw();
      (inside ? box.querySelector('[data-history]') : button())?.focus({ preventScroll: true });
    } else if (data.restore) {
      dismissed.delete(data.restore);
      draw();
      box.querySelector('[aria-pressed="true"]')?.focus();
    } else if ('history' in data || data.archive) {
      archive = data.archive || (archive ? '' : 'dismissed');


      draw();
      box.querySelector('.rq-list').scrollTop = 0;
      box.querySelector(archive ? '[aria-pressed="true"]' : '[data-history]')?.focus();
    } else return false;
    return true;
  }
  function historicalFailures() {
    if (historyRows) return historyRows;
    historyRows = new Map();
    historyStatus = 'Carregando histórico…';
    api.listRuns({ limit: 30, filter: 'failed', showSim: false }).then(({ runs }) => {
      for (const r of runs || []) {
        if (r.mock || r.status !== 'failed' || !r.runId) continue;
        const trail = Array.isArray(r.progress) ? r.progress : [];
        const stopped = trail.at(-1);
        const v = { run: { ...r, id: r.runId }, past: true, trail: { steps: trail }, approvals: new Map(),
          steps: new Map(trail.map(s => [s.step, { ...s, id: s.step }])) };
        const item = row(v, { runId: r.runId }, r.runId);
        if (stopped?.step) item.subtitle = t('run.stopped_at_step', { step: agentLabel(stopped.step, r.stepNames) });
        item.title = r.title || item.title;
        historyRows.set(r.runId, item);
        if (historyRows.size === 12) break;
      }
      historyStatus = historyRows.size ? '' : 'Nenhuma falha registrada nesta cópia.';
      if (scenario.value === 'past') draw();
    }).catch(() => {
      historyStatus = 'Não foi possível carregar o histórico.';
      if (scenario.value === 'past') draw();
    });
    return historyRows;
  }
  function previewRows(real) {
    if (!state.simulationOnly) return real;
    if (!scenario) {
      const field = document.createElement('label');
      field.className = 'rq-simulation';
      field.textContent = 'Fonte';
      scenario = document.createElement('select');
      scenario.dataset.testid = 'queue-preview';
      for (const [id, name] of Object.entries({
        actual: 'Motor local', past: 'Falhas do histórico', mixed: 'Simular · Fila completa', live: 'Só rodando', decision: 'Precisa de você',
        failure: 'Com falha', waiting: 'Só em espera', empty: 'Fila vazia'
      })) scenario.add(new Option(name, id));
      scenario.value = 'mixed';
      field.append(scenario);
      button().before(field);
      scenario.onchange = () => { close(); previewId = null; if (scenario.value === 'past') historyRows = null; draw(); };
    }
    const mode = scenario.value;
    if (mode === 'actual') return real;
    if (mode === 'past') return historicalFailures();
    const samples = [
      ['failure','Importar repositório','Testes falharam',2,'Ver a falha e retomar a etapa'],
      ['decision','Política de acesso','Revisar o Intent',1,'Abrir em Documentos'],
      ['decision','Central de notificações','Aprovar implementação',3,'Abrir a decisão na execução'],
      ['live','Filtros do backlog','Desenvolvendo',1,'Acompanhar a execução'],
      ['live','Mapa de dependências','Em revisão',3,'Acompanhar a execução'],
      ['live','Atalhos de teclado','Executando testes',2,'Acompanhar a execução'],
      ['external','Painel de custos','Esperando revisão',5,'Ver o PR na execução'],
      ['external','Histórico de decisões','Aguardando o CI',4,'Ver o CI na execução'],
      ['slot','Busca por projeto','Aguarda vaga',-1,'Ver a fila de execuções'],
      ['slot','Gerar changelog','Aguarda vaga',-1,'Ver a fila de execuções'],
      ['hold','Exportação de dados','Em pausa',1,'Ver opções de retomada']
    ];
    if (mode === 'mixed') {
      samples[0] = ['failure','Cadastro de clientes','Resolver conflito',5,'Ver o conflito no PR'];
      samples[1] = ['decision','Importar repositório','Revisar mudanças',3,'Abrir a decisão na execução'];
      samples.pop();
      samples.push(['decision','Política de acesso','Revisar o Intent',1,'Abrir em Documentos'],
        ['live','Validação de entrada','Desenvolvendo',1,'Acompanhar a execução']);
    }
    const demo = new Map();
    samples.forEach(([kind,title,status,at,destination],i) => {
      if (mode !== 'mixed' && mode !== kind && !(mode === 'waiting' && ['slot','external','hold'].includes(kind))) return;
      const id = 'preview-' + i;
      const doc = destination === 'Abrir em Documentos';
      const names = doc ? ['Entrevista','Intent','Spec','Plan'] : ['Entender','Desenvolver','Testar','Revisar','CI','Merge'];
      const stations = names.map((name,j) => ({
        name, state: j < at ? 'done' : j > at ? 'todo' : kind === 'failure' ? 'failed' : kind === 'live' ? 'running' : 'waiting',
        round: i === 3 && j === at ? 2 : 1, elapsed: j <= at ? (1 + (i+j)%5) + ' min' : ''
      }));
      demo.set(id,{ id, kind, title, subtitle: (mode === 'mixed' && i === 0 ? 'PR #791' : '#' + (786-i)) + ' · ' + status, destination, stations, doc });
    });
    for (const id of demo.keys()) if (dismissed.has(previewKey(id))) demo.delete(id);
    return demo;
  }
  function phases(item) {
    if (item.kind === 'slot' || (!item.stations && (!item.v || typeof root.runStations !== 'function'))) return {};
    const v = item.v;
    const stations = item.stations || root.runStations(v);
    const names = v && (root.runStepNames?.(v.run) ?? v.run.stepNames);
    const current = stations.findIndex(s => ['running','waiting','failed','stopped'].includes(s.state));
    const round = stations[current]?.round;
    const bars = stations.map((s,i) => {
      const name = item.stations ? s.name : root.RunProgress.stationLabel(s, t, agentLabel, names);
      const ms = (v?.trail?.steps || []).reduce((sum,x) => sum + (s.steps?.includes(x.step) ? x.durationMs || 0 : 0), 0);
      const hint = name + (s.elapsed ? ' · ' + s.elapsed : ms && root.RunMetrics?.duration ? ' · ' + root.RunMetrics.duration(ms) : '');
      return '<i class="' + (i === current ? 'current' : s.state === 'done' ? 'complete' : '') + '" title="' + escHtml(hint) + '"></i>';
    }).join('');
    return { round, bar: bars ? '<span class="rq-phases">' + bars + '</span>' : '' };
  }

  function itemHtml(item, compact = false) {
    const { kind, title, subtitle, id, v } = item;
    const { round, bar = '' } = compact ? {} : phases(item);
    const caption = round > 1 ? subtitle + ' · ' + t('run_queue.sidebar_round', { n: round }) : subtitle;
    const phase = item.stations?.find(s => s.state === 'running')?.name || v?.trail?.steps?.at(-1)?.step;
    const liveIcon = /review|revis/i.test(phase) ? 'eye' : /develop|desenvolv|build|compil/i.test(phase) ? 'code' : 'flow';
    const glyph = { failure: 'circle-alert', decision: item.doc || isDoc(v?.run) ? 'document' : 'user', live: liveIcon, external: 'git-merge', slot: 'clock', hold: 'clock' }[kind];
    const lead = '<span title="' + escHtml(subtitle) + '">' + icon(glyph) + '</span>';
    const expanded = !compact && item.destination && id === previewId;
    const detail = expanded ? '<small class="rq-destination">Simulação · ' + escHtml(item.destination) + '</small>' : '';
    return '<button type="button" ' + (item.destination && !compact ? 'aria-expanded="' + !!expanded + '" ' : '') + 'class="rq-entry rq-' + kind + '" data-rq="' + escHtml(id) + '" title="' + escHtml(title + ' · ' + subtitle) + '">' +
      lead + '<span class="rq-copy"><b>' + escHtml(title) + '</b><small>' + escHtml(caption) + '</small>' +
      bar + detail + '</span>' + (compact ? '' : icon('chevron-right')) + '</button>';
  }

  function draw() {
    const box = mini();
    if (!box) return;
    rows = previewRows(collect());
    const buckets = Object.fromEntries(kinds.map(k => [k, [...rows.values()].filter(x => x.kind === k)]));
    const { failure, decision, live } = buckets;
    const actions = failure.length + decision.length;
    const key = actions ? (decision.length ? 'needs' : 'failure') : live.length ? 'live' : rows.size ? 'waiting' : 'runs';
    button().dataset.panel = actions ? 'actions' : 'all';
    const count = actions || live.length || rows.size;
    const priority = [failure[0], decision[0], ...failure.slice(1), ...decision.slice(1)].filter(Boolean);
    const preview = (actions ? priority : live).slice(0, previewLimit);
    const remaining = actions && scenario?.value !== 'past' ? actions - preview.length : 0;
    const waits = waitingKinds.filter(k => buckets[k].length).map(k => buckets[k].length + ' ' + label(k).toLowerCase()).join(' · ');
    const text = (scenario?.value === 'past' ? 'Falhas anteriores' : label(key)) + (count ? '<span>' + count + '</span>' : '') + icon('chevron-right');
    if (button()._text !== text) { button().innerHTML = text; button()._text = text; }
    const showFooter = !rows.size || rows.size > preview.length;
    const total = rows.size ? label(rows.size === 1 ? 'one' : 'total', { count: rows.size }) : label('history');
    const html = (scenario?.value === 'past' && historyStatus ? '<div class="rq-history-status" role="status">' + escHtml(historyStatus) + '</div>' : '') + preview.map(x => failureRow(x, true)).join('') +
      (remaining ? '<button type="button" data-panel="actions">+' + remaining + ' ' + label(remaining === 1 ? 'one_more' : 'more') + '</button>' : '') +
      (waits ? '<button type="button" class="rq-waits" data-panel="waiting">' + icon('clock') + '<span>' + waits + '</span></button>' : '') +
      (showFooter ? '<button type="button" class="rq-foot" ' + (rows.size ? 'data-panel' : 'data-all') + '>' +
      (actions && live.length ? live.length + ' ' + label('running') : '') + '<span>' + total + icon('chevron-right') + '</span></button>' : '');
    box.parentElement.classList.toggle('rq-moving', !!live.length);
    if (box._html !== html) { box.innerHTML = html; box._html = html; }
    if (!panel().classList.contains('hidden')) drawPanel(buckets);
  }

  function drawPanel(buckets) {
    const box = panel();
    drawPreview(box);
    const html = archive ? historyHtml() : kinds.filter(k => buckets[k].length).map(k =>
      '<details open data-kind="' + k + '"><summary class="rq-' + k + '">' + (scenario?.value === 'past' ? 'Falhas anteriores' : label(k)) + ' · ' + buckets[k].length +
      icon('chevron-down') + '</summary>' + buckets[k].map(x => failureRow(x)).join('') + '</details>').join('');
    const list = box.querySelector('.rq-list');
    if (list._html === html) return;
    const expanded = new Map([...list.querySelectorAll('details')].map(d => [d.dataset.kind, d.open]));
    const focus = document.activeElement;
    const scroll = list.scrollTop;
    list.innerHTML = html || '<p>' + label('panel_empty') + '</p>';
    list._html = html;
    for (const d of list.querySelectorAll('details')) {
      d.open = expanded.get(d.dataset.kind) ?? scopes[box.dataset.scope].includes(d.dataset.kind);
      if (focus.tagName === 'SUMMARY' && focus.parentElement?.dataset.kind === d.dataset.kind) d.firstChild.focus();
    }
    if (focus.dataset.rq) [...list.querySelectorAll('[data-rq]')].find(b => b.dataset.rq === focus.dataset.rq)?.focus({ preventScroll: true });
    list.scrollTop = scroll;
  }
  function open(from) {
    origin = from;
    const box = panel();
    box.dataset.scope = from.dataset.panel || 'all';
    box.innerHTML = '<div class="rq-head"><b>' + label('runs') + '</b><button type="button" data-all>' + label('all') +
      icon('arrow-right') + '</button><button type="button" data-close aria-label="' + escHtml(t('common.close')) + '">' + icon('close') +
      '</button></div><div class="rq-preview-controls"></div><div class="rq-list"></div>';
    box.classList.remove('hidden');
    button().setAttribute('aria-expanded','true');
    draw();
    if (from.matches(':focus-visible')) box.querySelector('[data-close]').focus({ preventScroll: true });
  }
  function close(restore = false) {
    archive = '';
    panel().classList.add('hidden');
    button().setAttribute('aria-expanded','false');
    if (restore) (origin?.isConnected ? origin : button()).focus({ preventScroll: true });
  }
  root.RunQueue.setActive = list => { active = list; draw(); };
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
    const hub = btn.parentElement;
    hub.addEventListener('click', e => {
      const link = e.target.closest('button');
      if (!link || previewAction(link)) return;
      if (link.hasAttribute('data-panel') || link === btn) {
        if (panel().classList.contains('hidden') || panel().dataset.scope !== (link.dataset.panel || 'all')) open(link);
        else close(true);
        return;
      }
      if (link.hasAttribute('data-close')) return close(true);
      const sample = rows.get(link.dataset.rq);
      if (sample?.destination) {
        archive = '';
        const inside = panel().contains(link);
        previewId = inside && previewId === sample.id ? null : sample.id;
        if (panel().classList.contains('hidden')) open(link); else draw();
        const target = panel().querySelector('[data-rq="' + sample.id + '"]');
        if (target) {
          target.closest('details').open = true;
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      close();
      if (link.hasAttribute('data-all')) {
        state.workflowsTab = 'runs';
        return showView('workflows', { tab: 'runs' });
      }
      const item = rows.get(link.dataset.rq);
      if (!item) return;
      if (scenario?.value === 'past') return root.showRun(item.id, { overview: true, running: false });
      const r = item.v?.run;
      if (item.kind === 'decision' && isDoc(r) && root.DocsActions?.openDoc) {
        const projectId = r.projectId || r.project_id || state.projects?.find(p => p.folder === r.inputs.project_path)?.id;
        return root.DocsActions.openDoc(r.inputs.item, r.inputs.document, { runId: r.id, projectId });
      }
      return openEntry(item.kind === 'decision' ? { ...item.entry, waits: 'gate' } : item.entry);
    });
    const outside = e => { if (!panel().classList.contains('hidden') && !hub.contains(e.target)) close(); };
    document.addEventListener('click', outside, true);
    document.addEventListener('focusin', outside);
    hub.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !panel().classList.contains('hidden')) { e.stopPropagation(); close(true); }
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
