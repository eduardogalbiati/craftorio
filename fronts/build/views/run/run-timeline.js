// @ts-check
// The Overview timeline uses the same visit trail for live and replayed runs.
// Never infer a pause or a CI wait from a gap between recorded visits.
(() => {
  /** @type {Array<[string, () => string, string]>} */
  const phases = [
    ['info', () => t('run.timeline_preparation'), 'acceptance_tests red_check warm_up'],
    ['accent', () => t('run.timeline_development'), 'develop testid_check developer_screenshots'],
    ['purple', () => t('run.timeline_review'), 'code_review rule_check secret_scan commit_check dependency_check docs_check'],
    ['green', () => t('run.timeline_validation'), 'test suite e2e build evidence verify_change'],
    ['amber', () => t('run.timeline_integration'), 'clean_history push_main resolve_merge ci pr_monitor'],
    ['yellow', () => t('run.timeline_human'), ''],
    ['muted', () => t('run.timeline_other'), ''],
  ];
  const phaseByStep = new Map();
  phases.forEach(([, , ids], i) => { if (ids) for (const id of ids.split(' ')) phaseByStep.set(id, i); });
  const stamp = (value) => typeof value === 'number' ? value : Date.parse(value);
  const icon = (name) => window.Icons.icon(name);
  const duration = (ms) => ms > 0 && ms < 1000 ? `${Math.round(ms)} ms` : fmtDur(ms);
  const interval = (s) => `${timeOf(s.start)} – ${timeOf(s.end)} · ${duration(s.end - s.start)}`;

  function timeline(run) {
    const live = run.status === 'running' && !run.finishedAt;
    const now = live ? Date.now() : stamp(run.finishedAt);
    const steps = [];
    (run.steps || []).forEach((s, i) => {
      const start = stamp(s.ts ?? s.startedAt);
      const open = s.status === 'running' || s.status === 'waiting';
      const finish = open ? now : s.finishedAt ? stamp(s.finishedAt) : start + s.durationMs;
      if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start) return;
      const phase = s.type === 'human_approval' ? 5 : phaseByStep.get(s.step) ?? 6;
      steps.push({ i, start, end: finish, phase, s, name: agentLabel(s.step, run.stepNames) });
    });
    if (!steps.length) return null;
    steps.sort((a, b) => a.start - b.start);
    const origin = stamp(run.startedAt);
    const start = Number.isFinite(origin) ? Math.min(origin, steps[0].start) : steps[0].start;
    let end = Number.isFinite(now) ? now : start;
    let cursor = start, covered = 0, developmentVisits = 0;
    const passes = [], points = [], failed = new Set(), counts = Array(phases.length).fill(0);
    for (const item of steps) {
      const { phase, s, name } = item;
      const prev = passes.at(-1);
      const mark = (at, label, color, symbol) => points.push({ at, label, color, symbol, item });
      end = Math.max(end, item.end);
      covered += Math.max(0, item.end - Math.max(cursor, item.start));
      cursor = Math.max(cursor, item.end);
      if (prev && prev.phase === phase && item.start <= prev.end + 2000) {
        prev.end = Math.max(prev.end, item.end);
        prev.items.push(item);
      } else {
        const [color, title] = phases[phase];
        const label = t('run.timeline_pass', { name: title(), number: ++counts[phase] });
        passes.push({ phase, color, label, start: item.start, end: item.end, items: [item] });
      }
      if (s.step === 'develop') developmentVisits++;
      if (phase === 5) mark(item.start, s.status === 'waiting' ? t('run.timeline_waiting') : name, 'yellow', 'user');
      // A check or screenshot can split a phase without another developer turn.
      else if (s.step === 'develop' && developmentVisits > 1) mark(item.start, t('run.timeline_back'), 'accent', 'refresh');
      else if (failed.has(s.step)) mark(item.start, t('run.timeline_retry', { name }), 'accent', 'refresh');
      if (s.status === 'failed' || s.status === 'fail') mark(item.end, t('run.timeline_failure', { name }), 'red', 'circle-alert');
      if (s.status === 'failed' || s.status === 'fail') failed.add(s.step);
      else failed.delete(s.step);
    }
    points.sort((a, b) => a.at - b.at);
    if (run.status === 'success') points.push({ at: end, label: t('run.timeline_complete'), color: 'green', symbol: 'circle-check', item: steps.at(-1) });
    return { steps, start, elapsed: end - start, covered, passes, points, counts };
  }

  function content(run, data) {
    if (!data) return `<p class="small muted">${run.steps?.length ? t('run.timeline_missing') : t('run.timeline_empty')}</p>`;
    const { elapsed, start, passes, points, counts, covered, steps } = data;
    const pct = (ms) => (100 * ms / Math.max(1, elapsed)).toFixed(4) + '%';
    const bars = passes.map((p, i) => {
      const label = esc(p.label + ' · ' + interval(p));
      return `<span style="left:${pct(p.start - start)};width:${pct(p.end - p.start)};--phase:var(--${p.color})" title="${label}">
        <button type="button" data-testid="run-timeline-pass" data-pass="${i}" aria-label="${label}"></button></span>`;
    }).join('');
    const legend = phases.map(([color, name], i) => counts[i] ? `<button type="button" data-testid="run-timeline-phase" data-phase="${i}"><i style="background:var(--${color})"></i>${esc(name())}</button>` : '').join('');
    const tick = (ms) => elapsed < 10000 && ms >= 1000 ? fmtNum(Math.round(ms / 100) / 10) + 's' : duration(ms);
    const ticks = elapsed ? [0, 1, 2, 3, 4].map(i => `<span>${tick(elapsed * i / 4)}</span>`).join('') : '';
    // Make room for adjacent markers, without moving events to invented times.
    // At 320px this separation leaves at least one button width. Every event
    // remains accessible in the list, including coincident visits.
    const visible = [];
    for (let i = points.length - 1; i >= 0 && visible.length < 4; i--) {
      if (!visible.length || points[visible[0]].at - points[i].at >= Math.max(1, elapsed * 0.13)) visible.unshift(i);
    }
    const markers = visible.map(i => {
      const p = points[i];
      const label = esc(timeOf(p.at) + ' · ' + p.label);
      return `<button type="button" class="run-timeline-mark" data-testid="run-timeline-marker" data-point="${i}" title="${label}" aria-label="${label}"
        style="color:var(--${p.color});left:clamp(13px,${pct(p.at - start)},100% - 13px)">${icon(p.symbol)}</button>`;
    }).join('');
    const line = (p, i) => `<button type="button" data-testid="run-timeline-event" data-point="${i}"><time>${timeOf(p.at)}</time><i style="color:var(--${p.color})">${icon(p.symbol)}</i><span class="text-prose">${esc(p.label)}</span>${icon('chevron-right')}</button>`;
    const events = points.length > 3
      ? points.slice(0, 3).map(line).join('') + `<details><summary data-testid="run-timeline-all">${t('run.timeline_all', { count: points.length })}</summary>${points.slice(3).map((p, i) => line(p, i + 3)).join('')}</details>`
      : points.map(line).join('');
    const location = run.inputs?.tests_where;
    const metric = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
    const longest = steps.reduce((a, b) => a.end - a.start >= b.end - b.start ? a : b);
    return `<div class="run-timeline-strip">${markers}<div class="run-timeline-bars">${bars}</div></div>
      <div class="run-timeline-ticks">${ticks}</div><div class="run-timeline-legend">${legend}</div>
      <div class="run-timeline-info">
        <div class="run-timeline-events">${events ? `<h4>${t('run.timeline_occurrences')}</h4>${events}` : ''}
          ${steps.length !== run.steps.length ? `<p class="muted small">${t('run.timeline_missing')}</p>` : ''}</div>
        <dl>${metric(t('run.timeline_steps'), duration(covered))}
          ${metric(t('run.timeline_between'), duration(elapsed - covered))}
          ${metric(t('run.timeline_humans'), steps.filter(s => s.phase === 5).length)}
          ${location === 'ci' || location === 'local' ? metric(t('run.timeline_suites'), location === 'ci' ? t('run.timeline_ci') : t('run.timeline_local'))
            : metric(t('run.timeline_longest'), duration(longest.end - longest.start))}</dl>
      </div>`;
  }

  function render(run) {
    return `<section class="run-timeline" data-testid="run-overview-timeline"><h3>${t('run.timeline_title')}</h3>${content(run, timeline(run))}</section>`;
  }

  function bind(container, run, { openStep }) {
    const box = container.querySelector('.run-timeline');
    if (!box) return;
    box.onclick = (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const { phase, pass, point } = button.dataset;
      const data = timeline(run);
      if (!data) return;
      const { passes, points } = data;
      const selected = points[point];
      const spans = selected ? [] : pass != null ? [passes[pass]] : passes.filter(p => p.phase === Number(phase));
      if (!selected && !spans[0]) return;
      const title = selected ? selected.label : pass != null ? spans[0].label : phases[phase][1]();
      const visit = ({ s, i, name, start, end }) => {
        const label = t('run.timeline_visit', { name, number: s.visit || 1 });
        const agents = (s.agents || []).map(a => agentLabel(a.agent, run.agentNames)).join(' · ');
        return `<button type="button" data-testid="run-timeline-visit" data-visit="${i}"><span class="text-prose">${esc(label)}
          <small>${esc(interval({ start, end }))}</small>${agents ? `<small>${esc(agents)}</small>` : ''}</span>${icon('chevron-right')}</button>`;
      };
      const dialog = document.createElement('dialog');
      dialog.className = 'run-timeline-sheet';
      dialog.setAttribute('aria-label', title);
      dialog.innerHTML = `<header><h3 class="text-prose">${esc(title)}</h3>
        <button class="btn ghost sm" type="button" data-testid="run-timeline-close" data-close aria-label="${t('common.close')}">${icon('close')}</button></header>
        ${selected ? visit(selected.item) : spans.map(p => `<h4>${esc(interval(p))}</h4>${p.items.map(visit).join('')}`).join('')}`;
      dialog.onclick = (e) => {
        const target = /** @type {Element | null} */ (e.target)?.closest('button');
        if (!target) return;
        dialog.close();
        if (target.dataset.visit != null) openStep(Number(target.dataset.visit));
      };
      dialog.onclose = () => dialog.remove();
      document.body.appendChild(dialog);
      dialog.showModal();
    };
  }

  window.RunTimeline = { render, bind };
})();
