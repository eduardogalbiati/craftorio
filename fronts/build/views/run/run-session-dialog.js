// @ts-check
// Technical details stay attached to the selected run and its Activity feed.
function runSessionDialog() {
  return `<div class="modal hidden" id="run-session-dialog" role="dialog" aria-modal="true" aria-labelledby="run-session-heading">
    <section class="run-session-sheet">
      <header><h2 id="run-session-heading">${t('run.sessions')}</h2>
        <button id="run-session-close" type="button" class="btn ghost sm" data-dialog-cancel aria-label="${t('common.close')}">${Icons.icon('close')}</button></header>
      <div id="sessions" class="sessions"></div>
      <div id="tab-detail" class="tab-body"></div>
    </section>
  </div>`;
}

function closeRunActivity() {
  window.RunActivity?.close();
  const dialog = $('#run-session-dialog');
  if (dialog && window.Dialog?.isOpen(dialog)) window.Dialog.close(dialog, { restore: false });
}

function renderRunActivity(view) {
  const dialog = $('#run-session-dialog');
  if (window.Dialog.isOpen(dialog)) {
    if (dialog.dataset.run !== state.runId) closeRunActivity();
    else renderDetail();
  }
  const sessions = (id) => {
    if (id && state.sessions.has(id)) state.selected = id;
    dialog.dataset.run = state.runId;
    renderSessions();
    renderDetail();
    window.Dialog.open(dialog);
  };
  window.RunActivity.render(view, { sessions, gate: focusRunGate, status: activityStatus, machine: activityMachine });
}

// A closed run has one end marker. Pending approvals in an interrupted replay
// cannot be answered until the run is resumed.
function activityStatus(box, view) {
  const run = view.run;
  const allowance = view.events.find(e => e.type === 'log' && e.kind === 'context_allowance');
  const start = box.querySelector('.ra-start');
  start.dataset.testid = 'run-chat-context-allowance';
  start.hidden = !allowance;
  start.textContent = allowance?.message || '';
  const target = box.querySelector('.ra-end');
  const interrupted = run.status === 'interrupted';
  const elsewhere = view.past && run.status === 'running';
  const gate = interrupted ? activityPendingGate(view) : null;
  const step = gate?.step_id || view.events.findLast(e => e.type === 'step.started')?.step_id;
  const finished = run.finishedAt != null || interrupted;
  const status = elsewhere ? t('runchat.running_in_another_app_window') : interrupted
    ? t('runchat.interrupted_at') + ' ' + agentLabel(step || run.workflow, run.stepNames)
    : StatusPill.statusLabel(run.status);
  const id = interrupted ? 'runchat-interrupted-note' : elsewhere ? 'runchat-elsewhere-note' : 'run-chat-finished';
  const elapsedText = activityElapsed(view, interrupted);
  const cost = activityTotal(view, interrupted);
  const resume = interrupted || run.status === 'failed';
  const waiting = elsewhere && view.approvals.size ? `<p data-testid="runchat-gate-elsewhere">${esc(t('runchat.this_gate_waits_in_another_app'))}</p>` : gate ? `<p data-testid="runchat-gate-interrupted">${esc(t('runchat.this_gate_was_waiting_when_the'))}</p>${window.GateOracle?.gateOracleButtonHtml(gate) || ''}` : '';
  const html = finished || elsewhere ? `<section data-testid="${id}">
    <strong data-status="${esc(run.status)}">${esc(status)}</strong> ${esc(run.runningElsewhere?.host || "")} ${esc(elapsedText)} <span data-testid="runchat-cost">${cost}</span>
    ${testedPillHtml(run).replace('run-tested-pill', 'runchat-tested')}
    ${waiting}
    ${resume ? `<button type="button" class="btn sm primary" data-testid="runchat-resume">${t(interrupted ? 'runchat.resume' : 'runchat.resume_from_step')}</button>` : ''}
  </section>` : `<span data-testid="runchat-cost">${cost}</span>`;
  if (target._markup === html) return;
  target._markup = html;
  target.innerHTML = html;
  const button = target.querySelector('[data-testid="runchat-resume"]');
  if (button) button.onclick = () => openResumeDialog(run.id, { step });
}

function activityElapsed(view, interrupted) {
  const run = view.run;
  const end = run.finishedAt || Date.parse(view.events.at(-1)?.ts);
  const elapsed = end >= run.startedAt ? fmtDur(end - run.startedAt) : '';
  return interrupted ? t('runchat.the_app_closed_value', { value: elapsed }) : elapsed;
}

function activityPendingGate(view) {
  const pending = new Map();
  for (const event of view.events) {
    if (event.type === 'approval.requested') pending.set(event.approval_id, event);
    if (event.type === 'approval.resolved') pending.delete(event.approval_id);
  }
  return [...pending.values()].at(-1);
}

function activityTotal(view, interrupted) {
  const run = view.run;
  const summary = view.events.findLast(e => e.type === 'workflow.finished')?.summary;
  const prices = state.usage?.prices;
  const sum = summary?.sessions?.length ? SessionCost.runCost(summary.sessions, prices) : activityTurnCost(view, summary, prices);
  return run.mock && !interrupted ? (showsTokens() ? fmtTokCost(0) : fmtUsd(0)) : runCostText(sum, fmtUsd);
}

// Older replays can lack session snapshots. Sum their recorded turns instead.
function activityTurnCost(view, summary, prices) {
  let usd = 0, total = 0, missing = false, approx = false;
  for (const event of view.events) {
    if (event.type !== 'session.message_received') continue;
    const turn = SessionCost.turnCost(event, prices, event.session?.model ?? view.sessions.get(event.session_id)?.model);
    usd += turn.usd;
    total += turn.tokens.total;
    missing ||= 'unknown' in turn && !!turn.unknown;
    approx ||= turn.approx;
  }
  usd = summary?.cost_usd ?? usd;
  return { usd, approx: approx || summary?.cost_approx, tokens: total ? { total } : null, ...SessionCost.totalMarks(usd, missing) };
}

function activityMachine(dialog, item) {
  if (!item.log) return;
  const runId = state.runId;
  const log = item.log;
  const region = document.createElement('div');
  region.innerHTML = `<button type="button" class="btn ghost sm" aria-expanded="false" data-testid="runchat-orchestrator-log-toggle">${t('runchat.orch_show_log')}</button>
    <button type="button" class="link-btn small mono" data-term="log" data-testid="runchat-orchestrator-log-link" title="${esc(t('runchat.orch_whole_log', { log }))}">${esc(log)}</button>
    <pre hidden data-testid="runchat-orchestrator-log-tail"></pre>`;
  dialog.querySelector('.ra-body').append(region);
  const tail = /** @type {HTMLPreElement} */ (region.querySelector('pre'));
  const [toggle, whole] = region.querySelectorAll('button');
  whole.onclick = async () => {
    const result = await termAction(whole, { sessionId: log, runId, label: log });
    if (result?.error) showToast(t('runchat.orch_whole_log_failed'), result.text);
    else window.RunActivity.close();
  };
  let generation = 0;
  async function refresh(key) {
    if (!dialog.isConnected || key !== generation || state.runId !== runId) return;
    try { tail.textContent = (await api.runLogTail(runId, log))?.text || t('runchat.orch_tail_empty'); }
    catch (err) { tail.textContent = t('runchat.orch_tail_error', { error: errMsg(err) }); }
    if (item.status === 'running' && dialog.isConnected && key === generation) setTimeout(() => refresh(key), 2000);
  }
  toggle.onclick = () => {
    tail.hidden = !tail.hidden;
    toggle.setAttribute('aria-expanded', String(!tail.hidden));
    toggle.textContent = t(tail.hidden ? 'runchat.orch_show_log' : 'runchat.orch_hide_log');
    generation++;
    if (!tail.hidden) refresh(generation);
  };
}
