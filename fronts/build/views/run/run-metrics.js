// @ts-check
// Overview of a run's visits and AI consumption. SessionCost is also the source for the
// sessions panel and Usage. A recorded model is not evidence that a price was available.
window.RunMetrics = (() => {
  let expandedRun = null;
  const sessions = (run) => [...(run.sessions?.values() || [])].filter((s) => s.provider !== 'engine' && s.id !== 'orchestrator');
  const icon = (name) => Icons.icon(name);
  const amount = (list) => SessionCost.runCost(list, state.usage?.prices);
  const partial = (sum, list) => sum.partial || list.some((s) => s.cost_not_recorded || s.costNotRecorded);
  function price(sum, list) {
    if (!list.length || sum.unknown || (!sum.usd && list.some((s) => s.provider !== 'mock'))) return t('run.metrics_unavailable');
    return fmtUsd(sum.usd, sum.approx || partial(sum, list));
  }

  function group(list, key) {
    const groups = new Map();
    for (const s of list) {
      const id = key(s);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(s);
    }
    return [...groups];
  }

  function stepType(step) {
    if (step.status === 'skipped') return 'skip';
    if (step.type === 'human_approval') return 'human';
    if (step.type === 'agent' || step.type === 'parallel' || step.agents?.length) return 'ai';
    if (!step.type || step.type === 'workflow') return 'unknown';
    return 'machine';
  }

  function counts(steps) {
    const types = [
      ['machine', t('run.metrics_machine')], ['ai', t('run.metrics_ai')], ['human', t('run.metrics_human')],
      ['skip', t('run.metrics_skip')], ['unknown', t('run.metrics_unknown')],
    ];
    const visits = new Map(group(steps, stepType));
    const used = types.filter(([id]) => visits.has(id));
    const bars = used.map(([id]) => `<i class="rm-${id}" style="flex:${visits.get(id).length}"></i>`).join('');
    const labels = used.map(([id, name]) => `<span><i class="rm-${id}"></i>${name} <b>${fmtNum(visits.get(id).length)}</b></span>`).join('');
    return `<div class="rm-counts"><button type="button" class="rm-link" data-testid="run-overview-steps"${steps.length ? '' : ' disabled'}>${t('run.metrics_steps', { count: steps.length })}${icon('chevron-right')}</button>
      <div class="rm-split" aria-hidden="true">${bars}</div><div class="rm-labels">${labels}</div></div>`;
  }

  function cacheDetail(list, tokens, open) {
    const read = list.reduce((n, s) => n + (s.tokens?.cache_read || 0), 0);
    const write = tokens.cache - read;
    const input = tokens.input + tokens.cache;
    // Codex reports reads but its usage adapter fills the absent write field with zero.
    const missing = list.filter((s) => s.provider === 'codex' && !s.tokens?.cache_write);
    const writes = missing.length && missing.length === list.length ? t('run.metrics_unavailable') : fmtNum(write);
    const suffix = missing.length && missing.length < list.length ? ' (' + t('run_list.cost_partial') + ')' : '';
    const row = (label, value, key) => `<div><dt>${label}</dt><dd data-testid="run-overview-${key}">${value}</dd></div>`;
    return `<div id="run-overview-cache" data-testid="run-overview-cache" class="rm-cache"${open ? '' : ' hidden'}>
      <dl>${row(t('run.metrics_input'), fmtNum(tokens.input), 'input')}
      ${row(t('run.metrics_output'), fmtNum(tokens.output), 'output')}
      ${row(t('run.metrics_read'), fmtNum(read), 'cache-read')}
      ${row(t('run.metrics_write') + suffix, writes, 'cache-write')}
      ${row(t('run.metrics_hit'), input ? I18n.formatPercent(read / input) : '—', 'hit')}</dl>
      <span>${t('run.metrics_info')}</span></div>`;
  }

  function duration(ms) {
    if (ms > 0 && ms < 1000) return Math.round(ms) + ' ms';
    return ms < 10000 ? fmtNum(Math.round(ms / 100) / 10) + 's' : fmtDur(ms);
  }

  function summary(run) {
    const list = sessions(run);
    const sum = amount(list);
    const end = run.finishedAt ?? (run.status === 'running' ? Date.now() : null);
    const elapsed = end != null && run.startedAt != null && end >= run.startedAt ? duration(end - run.startedAt) : '—';
    const open = expandedRun === run.id;
    const button = `<button class="rm-link" type="button" data-testid="run-overview-token-details" aria-controls="run-overview-cache" aria-expanded="${open}" aria-label="${esc(t('run.metrics_cache'))}">${t('run.metrics_details')}${icon('chevron-right')}</button>`;
    const metric = (name, label, value, key) => `<div><dt>${icon(name)}${label}</dt><dd data-testid="run-overview-${key}">${value}</dd></div>`;
    return `<section class="rm-summary" data-testid="run-overview-metrics"><dl class="rm-stats">
      ${metric('clock', t('run.metrics_duration'), elapsed, 'duration')}
      ${metric('tag', sum.usd && partial(sum, list) ? t('run.metrics_partial') : t('run.metrics_cost'), price(sum, list), 'cost')}
      ${metric('layers', t('run.metrics_tokens') + button, fmtNum(sum.tokens.total), 'tokens')}
      ${metric('bot', t('run.metrics_agents'), fmtNum(group(list, (s) => s.agent).length), 'agents')}
      </dl>${cacheDetail(list, sum.tokens, open)}${counts(run.steps || [])}</section>`;
  }

  function modelLabel(id) {
    // Leave custom model identifiers intact.
    return /^(claude|gpt)(-[a-z0-9.]+)+$/i.test(id) ? window.Robots?.plaqueFor?.(id) || id : id;
  }

  function agents(run) {
    const list = sessions(run);
    const ranked = group(list, (s) => s.agent).map(([agent, rows]) => ({
      agent, total: rows.reduce((n, s) => n + SessionCost.sessionTokens(s).total, 0),
      models: [...new Set(rows.map((s) => s.model).filter(Boolean))],
    })).sort((a, b) => b.total - a.total);
    const rows = ranked.map(({ agent, models, total }) => {
      const label = agent ? agentLabel(agent, run.agentNames) : t('run.metrics_agent_unknown');
      const width = 100 * total / (ranked[0].total || 1);
      return `<li><span class="text-prose">${esc(label)}</span><small class="text-prose" title="${esc(models.join(', '))}">${esc(models.map(modelLabel).join(', '))}</small>
        <div aria-hidden="true"><i style="width:${width}%"></i></div><b>${fmtNum(total)}</b></li>`;
    }).join('');
    const providers = group(list, (s) => s.simulates || s.provider).map(([provider, rows]) => {
      const sum = amount(rows);
      const suffix = sum.usd && partial(sum, rows) ? ' (' + t('run_list.cost_partial') + ')' : '';
      return `${esc(provider ? cliName(provider) : t('run.metrics_provider_unknown'))} ${price(sum, rows)}${suffix}`;
    });
    const reads = list.reduce((n, s) => n + (s.tokens?.cache_read || 0), 0);
    return `<section class="rm-agents" data-testid="run-overview-by-agent"><header><h3>${t('run.metrics_by_agent')}</h3>
      <button type="button" class="rm-link" data-testid="run-overview-activity">${t('run.metrics_activity')}${icon('chevron-right')}</button></header>
      ${rows ? `<ol>${rows}</ol><div class="rm-spend text-prose"><span>${t('run.metrics_provider')} · ${providers.join(' · ')}</span>
        <span>${t('run.metrics_context', { tokens: fmtNum(reads) })}</span></div>` : `<p class="muted small">${t('run.metrics_no_agent')}</p>`}</section>`;
  }

  function bind(container, run, { openSteps, openActivity }) {
    const find = (id) => container.querySelector(`[data-testid="run-overview-${id}"]`);
    const toggle = find('token-details');
    if (toggle) toggle.onclick = () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      expandedRun = open ? run.id : null;
      toggle.setAttribute('aria-expanded', String(open));
      find('cache').hidden = !open;
    };
    const steps = find('steps');
    if (steps) steps.onclick = openSteps;
    const activity = find('activity');
    if (activity) activity.onclick = openActivity;
  }
  return { summary, agents, bind, duration };
})();
