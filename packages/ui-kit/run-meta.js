// What every list shows of a run (#84): its issues (issuesOfRun, issueRefs), its display title
// (runTitle, runLabel, runTitleHtml with the pencil and editRunTitle, the inline rename), its PR
// (runPr, prBadge, askPrStates: the PR states the lists show, read on demand) and the record of
// both from the service (state.runMeta: noteRunMeta, onRunMeta on 'run:meta'). Moved out of app.js;
// its names stay globals (window.runTitle, runTitleHtml, runPrBadge, noteRunMeta, askPrStates for
// the screens). Uses app.js globals ($, esc, state, errMsg, showToast, scheduleRender), RunBadges
// (run-badges.js) and renderRunListsSoon (run-list.js), all read when called, never as it loads.
// The sidebar's run list (#199, moved out of app.js): navRunsList, navRunState and renderNavRuns,
// one card per item with its earlier attempts folded under it (RunAttempts, run-attempts.js).

// The issues a run implements (Backlog; several for a group) and their "#53, #65" label. Runs
// recorded before groups have a single `issue`.
const issuesOfRun = (r) => r?.issues || (r?.issue ? [r.issue] : []);
// #207: a local issue reads "L-<n>", the platform's "#<n>" (roadmap-model.js issueLabel)
const issueRefs = (r) => issuesOfRun(r).map((i) => globalThis.RoadmapModel?.issueLabel?.(i) ?? `#${i.number}`).join(', ');
// The run's display title (#84): the owner's, else its issue or its task's first line, else the
// workflow. r: a run list item ({ runId }) or a window run view ({ id }).
const runMetaOf = (r) => state.runMeta.get(r?.runId || r?.id) || {};
const runTitle = (r) => runMetaOf(r).title || r?.title || RunBadges.defaultTitle(r) || r?.workflow || 'workflow';
const runPr = (r) => runMetaOf(r).pr || r?.pr || null;
// "title · workflow · project" of a run, for toasts, dialogs and tooltips
const runLabel = (r) => {
  const title = runTitle(r);
  return [title, r?.workflow && r.workflow !== title ? r.workflow : null, r?.project].filter(Boolean).join(' · ');
};
// Records what the service says of runs (lists, runs:active, run:meta); a PR without its state
// keeps the state already known for the same URL.
function noteRunMeta(list) {
  for (const r of list || []) {
    const id = r?.runId;
    if (!id) continue;
    const cur = state.runMeta.get(id) || {};
    const next = { ...cur };
    if ('title' in r) { next.title = r.title; next.customTitle = r.customTitle || null; }
    if ('pr' in r) next.pr = r.pr && !r.pr.state && cur.pr?.url === r.pr.url && cur.pr.state ? { ...r.pr, ...pickKeys(cur.pr, ['state', 'detail', 'checkedAt']) } : r.pr;
    state.runMeta.set(id, next);
  }
}
const pickKeys = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
function onRunMeta(m) {
  noteRunMeta([m]);
  renderRunListsSoon();
  scheduleRender();
  window.runChatRefreshHead?.();
  window.renderBacklogCards?.();
}
// The PR states the lists show and the service has not read yet (finished runs: on demand, cached
// by the service), one request per run at a time.
const prAsked = new Set();
function askPrStates(list) {
  for (const r of list || []) {
    const id = r?.runId || r?.id;
    const pr = runPr(r);
    if (!pr?.url || pr.state || prAsked.has(id)) continue;
    prAsked.add(id);
    Promise.resolve(api.runPrState?.(id))
      .then((p) => { if (p) onRunMeta({ runId: id, pr: p }); })
      .catch(() => {})
      .finally(() => setTimeout(() => prAsked.delete(id), 60 * 1000));
  }
}
const prBadge = (r, opts) => RunBadges.prBadgeHtml(runPr(r), opts);
// The title with its pencil (shown on hover): a click edits it inline, Enter saves, Esc cancels,
// an empty title goes back to the default. #437: the text ends in "…" where room is short (next to a
// status pill), its whole text in its title.
const PENCIL_SVG = window.Icons.icon('pencil');
function runTitleHtml(r, runId = r?.runId || r?.id) {
  return `<span class="run-title" data-title-run="${esc(runId)}"><span class="run-title-text" data-testid="run-title-text" title="${esc(runTitle(r))}">${esc(runTitle(r))}</span><button type="button" class="icon-btn run-title-edit" data-title-edit title="${t('run_meta.rename_this_run_only_its_display')}">${PENCIL_SVG}</button></span>`;
}
function editRunTitle(btn) {
  const box = btn.closest('[data-title-run]');
  const runId = box.dataset.titleRun;
  const meta = state.runMeta.get(runId) || {};
  const input = document.createElement('input');
  input.className = 'run-title-input';
  input.value = meta.customTitle || box.querySelector('.run-title-text').textContent;
  input.placeholder = t('run_meta.default_title');
  box.replaceChildren(input);
  input.focus({ preventScroll: true });
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    input.remove(); // every place draws the title again below
    if (save) {
      try { onRunMeta(await api.setRunTitle(runId, value)); } catch (e) { showToast(t('run_meta.could_not_rename_the_run'), errMsg(e)); }
    }
    $('#run-summary')._html = null; // drawn again even when nothing changed (Esc)
    if ($('#run-screen-title')) $('#run-screen-title')._html = null; // the Run screen's tab row (redesign 2026-11-28)
    window.runChatRefreshHead?.();
    renderRunListsSoon();
    scheduleRender();
  };
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
  input.onclick = (e) => e.stopPropagation();
  input.onblur = () => finish(true);
}
// The runs the sidebar lists under Run: in progress, or failed/interrupted/paused (they need attention:
// resume, supervisor, and are otherwise unreachable here), or waiting at a gate. A run that
// finished leaves the list, even when it is the one shown in the top bar.
// #741: a document run (write-doc of a Documents item: runs:active `document`, else DocModel's rule) is never a card
// here while it works or waits: it sits in the run queue's Documents group, on hold; one that failed, was interrupted
// or paused still shows. A write-doc run without an item is a common run.
const navRunIsDoc = (v) => !!v?.run && (v.run.document === true || (typeof DocModel === 'object' && !!DocModel?.isDocItemRun?.(v.run)));
const navRunsList = () => [...state.runs.values()].filter((v) => v.run && (['running', 'failed', 'interrupted', 'paused'].includes(v.run.status) || v.approvals.size) && !(navRunIsDoc(v) && (v.run.status === 'running' || v.approvals.size)));
// The Run item's dot (#142): what is in progress across runs, not the run shown in the top bar.
// A gate wins (it needs the owner), then a running run, then a failed/interrupted one still listed.
// #741: a document run (write-doc) waiting for the person is on hold, like a pull request: no attention badge nor dot
function navRunState(list) {
  const waiting = list.filter((v) => v.approvals.size && !navRunIsDoc(v)).length;
  const running = list.filter((v) => v.run.status === 'running').length;
  const failed = list.length - list.filter((v) => v.approvals.size || v.run.status === 'running').length;
  if (waiting) return { status: 'waiting', title: t('app.runs_waiting_for_you', { count: waiting }) };
  if (running) return { status: 'active', title: t('app.runs_in_progress', { count: running }) };
  if (failed) return { status: 'failed', title: t('app.runs_failed_open_to_resume', { count: failed }) };
  return { status: 'idle', title: t('app.no_run_in_progress') };
}

// The Run menu item and the runs listed under it (navRunsList), even a single one (#113): each
// row has its status dot, its title (#84) and issues, its workflow and the step it is at or the
// gate it waits at; the selected run is highlighted. The Run item's dot sums them up (navRunState),
// a count badge shows when several cards are listed and the gates badge counts the gates across runs.
// A run waiting at a gate is listed until the engine no longer lists the gate (loadActiveRuns);
// clicking it opens the gate in its run. The rows are rebuilt only when their markup changes.
// #199: one card per item: the runs a Retry replaced (RunAttempts.group, packages/shared/run-attempts.js)
// fold under the latest attempt, whose card reads "attempt N" (the roadmap card's wording) and its
// own state; a <details> under it lists the earlier attempts (state, when, why it failed), each
// opening its run. A run at a gate is never folded. The attempts are grouped over every run in
// state.runs (a Retry that ended with success still hides the run it replaced). Moved out of app.js
// with #199.
function renderNavRuns() {
  // #741: never a document run's gate
  const gates = [...state.runs.values()].filter((v) => !navRunIsDoc(v)).reduce((n, v) => n + v.approvals.size, 0);
  const badge = $('#nav-run-gates');
  badge.classList.toggle('hidden', !gates);
  badge.textContent = String(gates);
  badge.title = t('app.approvals_waiting_click_to_review', { count: gates });
  const all = navRunsList();
  const byId = new Map(all.map((v) => [v.run.id, v]));
  // grouped over every run the window knows (a finished latest attempt still folds the run it
  // replaced), then only the groups whose latest attempt is listed are shown
  const known = [...state.runs.values()].filter((v) => v.run);
  const groups = typeof RunAttempts === 'object'
    ? RunAttempts.group(known.map((v) => ({ ...v.run, waiting: v.approvals.size > 0 }))).filter((g) => byId.has(g.run.id)).map((g) => ({ v: byId.get(g.run.id), attempt: g.attempt, earlier: g.earlier }))
    : all.map((v) => ({ v, attempt: 1, earlier: [] }));
  const list = groups.map((g) => g.v);
  askPrStates(list.map((v) => v.run));
  const sum = navRunState(list);
  const item = $('#nav-run');
  item.className = `nav-item nav-run st-${sum.status}${state.view === 'run' ? ' active' : ''}${state.run || list.length ? '' : ' hidden'}`;
  item.title = sum.title;
  const count = $('#nav-run-count');
  count.classList.toggle('hidden', list.length < 2);
  count.textContent = String(list.length);
  count.title = t('app.length_runs_listed_below', { length: list.length });
  // #622 the bar's foot: the live runs' button shows with the Run item, on top of the foot, with their count
  const rail = document.getElementById?.('rail-runs');
  if (rail) {
    rail.classList.toggle('hidden', item.classList.contains('hidden'));
    rail.title = sum.title;
    const railCount = document.getElementById('rail-runs-count');
    if (railCount) { railCount.textContent = list.length ? String(list.length) : ''; railCount.classList.toggle('hidden', !list.length); }
  }
  const box = $('#nav-runs');
  box.classList.toggle('hidden', !list.length);
  if (!list.length) { box.innerHTML = ''; box.dataset.html = ''; return; }
  const html = groups.map(({ v: { run: r, approvals, steps }, attempt, earlier }) => {
    const gate = [...approvals.values()][0];
    const heading = runTitle(r);
    const shown = new Set(heading.match(/(?:#|\bL-)\d+\b/g));
    const refs = issueRefs(r).split(', ').filter(ref => !shown.has(ref)).join(', ');
    const step = [...steps].filter(([, s]) => s.status === 'running').map(([id]) => id).join(', ');
    // #444: no step running: a pr_monitor step waiting reads "waiting for merge", another waiting step its id
    const waits = [...steps].filter(([, s]) => s.status === 'waiting');
    const waiting = waits.some(([, s]) => s.type === 'pr_monitor') ? t('app.run_waiting_for_merge') : waits.map(([id]) => id).join(', ');
    const at = gate ? t('app.waiting_for_you_at', { step: gate.step_id }) : r.status === 'running' ? step || waiting || t('app.run_starting') : statusLabel(r); // #83
    const title = gate ? t('app.waiting_for_you_at_title', { run: runLabel(r), step: gate.step_id }) :`${runLabel(r)} — ${statusLabel(r)}${step && r.status === 'running' ? ` at ${step}` : ''}`;
    const chip = attempt > 1 ? `<span class="nav-run-attempt-chip" data-testid="nav-run-attempt">${esc(t('backlog_roadmap.attempt_n', { n: attempt }))}</span>` : '';
    const card = `<button type="button" class="nav-run-item st-${gate ? 'waiting' : runSessionStatus(r.status)}${r.id === state.runId ? ' selected' : ''}" data-run="${esc(r.id)}"${gate ? ' data-gate="1"' : ''} title="${esc(refs ? `${title} · ${refs}` : title)}">
      <span class="status-dot"></span>
      <span class="nav-run-text"><span class="nav-run-title">${esc(heading)}</span>
        ${refs ? `<span class="nav-run-sub"><span class="nav-run-issues">${esc(refs)}</span></span>` : ''}
        <span class="nav-run-sub">${r.workflow ? `<span class="nav-run-wf">${esc(r.workflow.replace(/\.ya?ml$/i, ''))}</span>` : ''}<span class="nav-run-at">${esc(at)}</span></span>
        ${chip || runPr(r) ? `<span class="nav-run-sub">${chip}${prBadge(r, { compact: true })}</span>` : ''}</span>
      ${approvals.size ? `<span class="nav-gates" title="${t('app.approval_waiting')}">${approvals.size}</span>` : ''}
    </button>`;
    if (!earlier.length) return card;
    // the earlier attempts, outside the card's <button> (a button never holds another), newest first
    const rows = earlier.map((e) => `<button type="button" class="nav-run-attempt st-${runSessionStatus(e.status)}${e.id === state.runId ? ' selected' : ''}" data-testid="nav-run-earlier" data-run="${esc(e.id)}" title="${esc(t('app.open_earlier_attempt', { run: runLabel(e) }))}${e.error ? ` · ${esc(e.error)}` : ''}">
      <span class="status-dot"></span>
      <span class="nav-run-text"><span class="nav-run-sub"><span class="nav-run-at">${esc(statusLabel(e))}</span><span class="nav-run-when">${esc(fmtRelative(new Date(e.finishedAt || e.startedAt).toISOString()))}</span></span>${e.error ? `<span class="nav-run-error">${esc(e.error)}</span>` : ''}</span>
    </button>`).join('');
    // unfolded when the open run is one of its earlier attempts, so the selected row stays visible
    const opened = earlier.some((e) => e.id === state.runId) ? ' open' : '';
    return `<div class="nav-run-group">${card}<details class="nav-run-attempts" data-attempts="${esc(r.id)}"${opened}><summary data-testid="nav-run-attempts">${esc(t('app.earlier_attempts', { count: earlier.length }))}</summary>${rows}</details></div>`;
  }).join('');
  if (box.dataset.html === html) return;
  box.dataset.html = html;
  // an unfolded list stays open when the rows are drawn again (the latest attempt moved on a step)
  const open = new Set([...box.querySelectorAll('.nav-run-attempts[open]')].map((d) => d.dataset.attempts));
  box.innerHTML = html;
  box.querySelectorAll('.nav-run-attempts').forEach((d) => { if (open.has(d.dataset.attempts)) d.open = true; });
  box.querySelectorAll('[data-run]').forEach((b) => (b.onclick = () => (b.dataset.gate ? openGateOf(b.dataset.run) : selectRun(b.dataset.run))));
}

window.runTitle = runTitle;
window.runTitleHtml = runTitleHtml;
window.runPrBadge = prBadge;
window.noteRunMeta = noteRunMeta;
window.askPrStates = askPrStates;
// #245: what the frame (app.js) asks of a run's title, issues and the sidebar's runs, through actions.js
Actions.register('editRunTitle', editRunTitle);
Actions.register('issuesOfRun', issuesOfRun);
Actions.register('noteRunMeta', noteRunMeta);
Actions.register('renderNavRuns', renderNavRuns);
Actions.register('runLabel', runLabel);
