// Home (the start screen; view id `dashboard`, the menu's Home, #254), #255: one overview of the flow
// from Inbox to Release for the header's project, with Analytics as its second tab.
// Tabs: Overview (this file) and Analytics (the analyser front's views/analytics/, a view without a
// menu entry drawn in this section: its `panel` sits next to the overview, showView('analytics')
// opens the tab and paintHomeTabs lights it; without that front the tab is hidden). The Oracle's dock
// (the AI front's views/oracle/) stays on the Overview.
// Home is the shell's, its content the fronts' (phase 3 of docs/reorganisation-study-2026-10.md,
// decision 5): each front registers a card with HomeCards (home-cards.js) as it loads, and Home draws
// what the registered cards give it, so a composition without a front shows none of its parts:
// The Home redesign (2026-11-28, the owner's Claude Design proposal): "What needs you" first (counted chips, who asks as a
// robot, one button per row), the flow as the Roadmap's stations, the cards' `blocks` (Now, Roadmap, Next release, each
// only with content), then the last watch (#dash-nightwatch) beside "Last 24 hours" (#home-last24; it was "Today").
// - the last watch's box: a card's `morning` (the AI front: the last Night watch's summary);
// - the flow strip: the cards' stages in order (the plan front: Inbox, Discovery, Ready; the build
//   front: Backlog To do, Running, Merged locally, Released), each with its count; a count opens its
//   screen on that stage; a stage whose screen is not registered is left out;
// - the head: the tabs and a primary "Start workflow" (the Start drawer, with or without projects, #415);
// - "What needs you": the shell's rows (the gates waiting, with their age and the gate's phone page
//   link while Phone gates is on, #226; the runs paused after their current turn, #368) and the cards'
//   (the discovery cards whose thread ends with a question, the roadmap's runs waiting elsewhere and
//   its failed items), each with one button;
// - "Today": the shell's stats (the real cost of the day, the runs finished and failed, the 24/7
//   occupancy, #188) and the cards' (the cost of the last night, the roadmap's next stage);
// - a new workspace (no project, no run): how to start.
// Registers itself with registerView (view-registry.js); uses viewRegistry and the globals of app.js and
// the shared pieces ($, esc, state, dateOf, pendingGates, openGateOf, showRun, showView, openDrawer,
// issueRefs, displayName, fmtUsd, usageBusy); #566 a write-doc run's row opens its document (DocsActions.openDoc).
// renderDashboard is also called by app.js (init, and renderHeader on run events): it paints from
// what was read last (nothing is redrawn while it reads the same) and reads again at most every
// HOME_REFRESH_MS (at once when Home opens or the header's project changes; every HOME_REFRESH_MS
// while Home stays open).

const HOME_REFRESH_MS = 30e3;
// the newest runs read for "Today" (the day's and the last night's are among them)
const HOME_RUNS = 60;
const HOME_FAILED = ['failed', 'cancelled', 'interrupted'];
// the attributes of the overview's own buttons (onHomeClick); the cards' are their `actions` keys
const HOME_ACTIONS = ['data-home-run', 'data-home-act', 'data-stage'];
// asked: the project of the last read started (undefined: none yet); data: what the last read answered
// html: what the overview shows now
// occupancy: the 24/7 summary (#389: undefined until its first answer, null without figures)
const homeView = { seq: 0, at: 0, asked: undefined, data: null, html: null, occupancy: undefined };

const homeProject = () => window.CurrentProject?.get() || null;
const homeList = (v) => (Array.isArray(v) ? v : []);
const homeCards = () => (window.HomeCards ? window.HomeCards.list() : []);
// "40 min", "1 h 30 min", "2 d 3 h": by the minute, so a waiting gate does not redraw the list every second
function homeAge(iso) {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (min < 60) return min ? `${min} min` : '<1 min';
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ${String(min % 60).padStart(2, '0')} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

// Reads what the overview shows of the header's project: the shell's runs, then each card's own
// data. Every source may be missing (no project, a backlog never synced, an app before the channel):
// its stage then counts 0.
async function loadHome() {
  const projectId = homeProject();
  const seq = ++homeView.seq;
  homeView.at = Date.now();
  homeView.asked = projectId;
  const read = async (fn) => { try { return await fn(); } catch { return null; } };
  // #389: the slow reads never hold the overview back: the 24/7 occupancy paints when it answers
  // (busy until its first answer), "Cost today" when the top bar's usage does (usage-widget.js)
  read(() => api.getOccupancy({ summary: true })).then((o) => {
    if (seq !== homeView.seq) return;
    homeView.occupancy = o || null;
    paintHome();
  });
  const ctx = { projectId, api, state, list: homeList, read };
  const cards = homeCards();
  const [active, runs, ...own] = await Promise.all([
    read(() => api.listActiveRuns()),
    // simulated runs count only where nothing else can run (simulation-only mode)
    read(() => api.listRuns({ limit: HOME_RUNS, showSim: !!state.simulationOnly })),
    ...cards.map((card) => (card.read ? read(() => card.read(ctx)) : Promise.resolve(null))),
  ]);
  if (seq !== homeView.seq) return; // a newer read (the project changed) answers instead
  const previous = homeView.data?.cards || {};
  homeView.data = {
    projectId, active: homeList(active), runs: homeList(runs?.runs || runs),
    // a card's banner (own.morning) outlives its reads: the banner refreshes on its own clock
    cards: Object.fromEntries(cards.map((card, i) => [card.id, { ...(own[i] || {}), morning: previous[card.id]?.morning ?? null }])),
  };
  paintHome();
}

// A card's own data (an empty object until its first read, so a card's functions never see undefined).
const ownOf = (d, card) => d.cards?.[card.id] || {};

// The flow strip's stages: every card's, those whose screen is registered.
const homeStages = () => (window.HomeCards ? window.HomeCards.stages() : []).filter((s) => viewAvailable(s.view)); // #215: not a lab screen hidden by Developer mode

// What waits for the owner: the shell's rows (the gates of this app's runs, whatever their project;
// the runs paused after their turn) and the cards', by order.
function homeNeeds(d) {
  const name = (id, names) => (typeof displayName === 'function' ? displayName(id, names) : id);
  const gates = pendingGates().map((g) => {
    const r = state.runs.get(g.run_id)?.run;
    return {
      kind: 'gate', order: 10, since: g.requested_at || g.ts || null, phoneUrl: g.phoneUrl || null,
      title: [r?.workflow ? name(r.workflow) : 'workflow', r?.project, issueRefs(r)].filter(Boolean).join(' · '),
      detail: g.message || `step ${name(g.step_id, r?.stepNames)}`,
      button: { label: t('dashboard.open_run'), attr: 'data-home-run', value: g.run_id, primary: true },
    };
  });
  // #368: the runs paused after their current turn wait for the owner's Resume (nothing else resumes them)
  const paused = d.runs.filter((r) => r.status === 'paused').map((r) => ({
    kind: 'paused-run', order: 40, since: r.finishedAt || null,
    title: r.title || (r.workflow ? name(r.workflow) : r.runId), detail: t('dashboard.paused_after_its_current_turn_resume'),
    button: { label: t('dashboard.open_run'), attr: 'data-home-run', value: r.runId, primary: true },
  }));
  // the cards' rows know the gates this app shows (a roadmap run waiting here is not listed twice)
  const shell = { gates: gates.map((g) => g.button.value) };
  const fromCards = homeCards().flatMap((card) => (card.needs ? homeList(card.needs(ownOf(d, card), d, shell)) : []));
  // a card's row that stands for a gate (replacesGate: its run id, e.g. a document waiting, #566) takes the gate's place
  const replaced = new Set(fromCards.map((n) => n.replacesGate).filter(Boolean));
  const byRun = new Map(gates.map((g) => [g.button.value, g]));
  for (const n of fromCards) if (n.replacesGate && byRun.has(n.replacesGate)) Object.assign(n, { since: n.since || byRun.get(n.replacesGate).since, phoneUrl: n.phoneUrl || byRun.get(n.replacesGate).phoneUrl });
  return [...gates.filter((g) => !replaced.has(g.button.value)), ...paused, ...fromCards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

// the badge of a row's kind; an unknown kind gets a warn badge with the kind as its text. The Home redesign
// (2026-11-28): what waits for an answer reads "Waiting for you" (the Run screen's and the Roadmap's words), the
// rows the menu's screens add are a PR, a new error and the usage
const homeBadge = (kind) => ({
  gate: `<span class="badge warn">${t('dashboard.badge_waiting_for_you')}</span>`,
  card: `<span class="badge warn">${t('dashboard.question')}</span>`,
  pr: `<span class="badge info">${t('dashboard.badge_pr')}</span>`,
  'failed-item': `<span class="pill pill-failed">${t('dashboard.failed')}</span>`,
  error: `<span class="pill pill-failed">${t('dashboard.badge_new_error')}</span>`,
  usage: `<span class="badge warn">${t('dashboard.badge_usage')}</span>`,
  'paused-run': StatusPill.statusPill('paused'),
}[kind] || `<span class="badge warn">${esc(kind)}</span>`);
// who asks, as the robots of the chat draw them (decoration: the badge and the text say it)
const HOME_ROBOT = { card: 'product-owner', 'failed-item': 'supervisor', error: 'supervisor', usage: 'oracle' };
const homeRobot = (kind) => (window.Robots ? `<span class="home-need-robot" aria-hidden="true">${Robots.svg(HOME_ROBOT[kind] || 'vanilla', 'idle', { bubble: false, brand: false })}</span>` : '');
// the counted chips of the section's head (the Roadmap stage head's): what waits, what failed
const HOME_WAITS = new Set(['gate', 'card', 'pr', 'paused-run']);
const HOME_FAILS = new Set(['failed-item', 'error']);
// the one button of a "What needs you" row
const homeNeedButton = (b) => `<button type="button" class="btn sm${b.primary ? ' primary' : ''}" ${esc(b.attr)}="${esc(b.value)}">${esc(b.label)}</button>`;

// The flow as the Roadmap's stations (the Home redesign): each stage a count over its whole name (two lines when it
// must, never cut), joined by a track; #415: each stage is one link card (a button: count, name and where it goes,
// "Open Backlog →"); a stage at work (Running) in blue, one waiting for the owner (Merged locally:
// to push) in amber, an empty one dashed. Wide enough or it scrolls sideways (a narrow window, a phone).
const HOME_STAGE_STATE = { running: 'running', merged: 'attention' };
function homeStripHtml(d) {
  const project = state.projects.find((p) => p.id === d.projectId);
  const stages = homeStages().map((s) => ({ ...s, label: t(`dashboard.stage_${s.id}`), hint: t(`dashboard.stage_${s.id}_hint`), count: Number(s.count?.(ownOf(d, s.card), d)) || 0 }))
    .map((s) => `<div class="home-stage" data-testid="home-flow-stage" data-stage="${s.id}" data-state="${s.count ? HOME_STAGE_STATE[s.id] || 'count' : 'empty'}" title="${esc(`${s.label}: ${s.hint}`)}">
      <button type="button" class="home-stage-card" data-testid="home-stage-card" data-stage="${s.id}">
        <span class="home-count" data-testid="home-flow-count" data-stage="${s.id}">${s.count}</span>
        <span class="home-stage-label">${esc(s.label)}</span>
        <span class="home-stage-dest">${t(`dashboard.stage_${s.id}_open`)} <span aria-hidden="true">→</span></span>
      </button>
    </div>`);
  if (!stages.length) return '';
  return `<section class="home-block" aria-label="${t('dashboard.flow')}">
    <h2 class="home-title">${project ? esc(t('dashboard.flow_of', { project: project.name })) : t('dashboard.flow')}<span class="muted small home-title-hint">${t('dashboard.flow_hint')}</span></h2>
    <div class="card home-strip" data-testid="home-flow-strip" role="group" aria-label="${t('dashboard.flow_from_inbox_to_release')}">${stages.join('')}</div>
  </section>`;
}

function homeNeedsHtml(d) {
  const needs = homeNeeds(d);
  const waits = needs.filter((n) => HOME_WAITS.has(n.kind)).length;
  const fails = needs.filter((n) => HOME_FAILS.has(n.kind)).length;
  const rows = needs.map((n) => {
    const age = n.since && Date.parse(n.since) ? `<span class="muted small home-need-age" title="${t('dashboard.asked_since', { since: esc(dateOf(n.since)) })}">${t('dashboard.waiting')} ${esc(homeAge(n.since))}</span>` : '';
    const phone = n.phoneUrl ? `<a class="small home-need-phone" href="${esc(n.phoneUrl)}" target="_blank" rel="noopener" title="${t('dashboard.this_gate_s_page_for_a')}">${t('dashboard.phone_link')}</a>` : '';
    return `<div class="home-need" data-testid="home-needs-item" data-kind="${esc(n.kind)}">
      ${homeRobot(n.kind)}
      <span class="home-need-text"><span class="home-need-line">${homeBadge(n.kind)}<b title="${esc(n.title)}">${esc(n.title)}</b></span><span class="muted small" title="${esc(n.detail)}">${esc(n.detail)}</span></span>
      <span class="home-need-end">${age}${phone}${n.button ? homeNeedButton(n.button) : ''}</span>
    </div>`;
  });
  const chips = `${waits ? ` <span class="home-chip warn" data-testid="home-needs-waiting">${esc(t('dashboard.n_waiting_for_you', { count: waits }))}</span>` : ''}${fails ? ` <span class="home-chip failed" data-testid="home-needs-failed">${esc(t('dashboard.n_failed', { count: fails }))}</span>` : ''}`;
  return `<section class="home-block" data-testid="home-needs-you" aria-label="${t('dashboard.what_needs_you')}">
    <h2 class="home-title home-title-lead">${t('dashboard.what_needs_you')}${chips}</h2>
    <div class="card home-needs">${rows.join('') || `<p class="muted small home-none">${t('dashboard.nothing_waits_for_you')}</p>`}</div>
  </section>`;
}

// The blocks the cards add between the flow and the bottom row (the Home redesign: Now, Roadmap, Next release), each
// only while it has something to show (the card answers none otherwise), side by side when there is room.
function homeBlocksHtml(d) {
  const blocks = homeCards().flatMap((card) => (card.blocks ? homeList(card.blocks(ownOf(d, card), d)) : [])).filter((b) => b?.html)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return blocks.length ? `<div class="home-row" data-testid="home-blocks">${blocks.map((b) => `<section class="card home-card" data-testid="home-block" data-block="${esc(b.id)}">${b.html}</section>`).join('')}</div>` : '';
}

// "Last 24 hours" (the owner's choice over "Today"): the shell's stats and the cards', by order (the cost first).
// The cost is the real runs started in the last 24 h (the runs list's own costs), the daily budget under it.
const HOME_DAY_MS = 24 * 3600e3;
function homeLast24Html(d) {
  const since = Date.now() - HOME_DAY_MS;
  const inDay = (iso) => Date.parse(iso) >= since;
  const finished = d.runs.filter((r) => r.status === 'success' && inDay(r.finishedAt)).length;
  const failed = d.runs.filter((r) => HOME_FAILED.includes(r.status) && inDay(r.finishedAt || r.startedAt)).length;
  const real = d.runs.filter((r) => !r.mock && inDay(r.startedAt));
  // #143: in tokens by default (input + output, the cache left out), the daily budget in its unit
  const tokens = costInTokens();
  const tokenTotal = real.reduce((a, r) => a + SessionCost.tokenFigure(r.tokens).total, 0);
  const cost = tokens ? fmtTokCost(tokenTotal) : fmtUsd(real.reduce((a, r) => a + (Number(r.costUsd) || 0), 0), real.some((r) => r.costApprox));
  // #516: in tokens the unit ("tokens") reads small beside the figure, so "291,3k tokens" fits a 130px tile
  const figure = tokens ? window.I18n.formatTokens(tokenTotal) : '';
  const at = figure ? cost.indexOf(figure) : -1;
  const costHtml = at < 0 ? esc(cost) : `${esc(cost.slice(0, at + figure.length))}<span class="home-well-unit">${esc(cost.slice(at + figure.length))}</span>`;
  const day = state.usage?.spending?.day;
  const limit = tokens ? day?.limitTokens : day?.limitUsd;
  // undefined: not answered yet (#389: shown as loading), null: no figures
  const o = homeView.occupancy;
  const occupancyBusy = o === undefined;
  const occupancy = occupancyBusy ? '…' : o && !o.empty ? `${Math.round((Number(o.occupancy) || 0) * 100)}%` : '—';
  const occupancyTitle = occupancyBusy ? t('occupancy_chip.reading_the_last_24_h') : o && !o.empty ? window.OccupancyChip?.chipModel(o).tooltip || '' : t('occupancy_chip.no_runs_yet_start_one_to');
  const busy = (on) => (on ? ' aria-busy="true"' : '');
  const shell = [
    { order: 10, label: t('dashboard.cost'), value: costHtml, sub: limit ? t('dashboard.daily_budget_value', { value: tokens ? fmtTokCost(limit) : fmtUsd(limit) }) : '', title: t('dashboard.cost_of_the_real_runs_started_in'), attrs: ' data-testid="home-cost-24h"' },
    { order: 30, label: t('dashboard.runs_finished'), value: finished, title: t('dashboard.runs_that_succeeded_in_the_last'), cls: 'ok' },
    { order: 40, label: t('dashboard.runs_failed'), value: failed, title: t('dashboard.runs_that_failed_in_the_last'), cls: failed ? 'bad' : '' },
    { order: 50, label: t('dashboard.n24_7_occupancy'), value: occupancy, title: occupancyTitle, attrs: ` data-testid="home-occupancy"${busy(occupancyBusy)}` },
  ];
  const fromCards = homeCards().flatMap((card) => (card.today ? homeList(card.today(ownOf(d, card), d)) : []));
  // `attrs`: a test id and, while its figure loads, aria-busy
  const stat = (s) => `<div class="home-well${s.cls ? ` ${s.cls}` : ''}" title="${esc(s.title)}"${s.attrs || ''}><label>${esc(s.label)}</label><b>${s.value}</b>${s.sub ? `<span>${esc(s.sub)}</span>` : ''}</div>`;
  return `<section class="card home-card" data-testid="home-today" aria-label="${t('dashboard.last_24_hours')}">
    <div class="home-card-head"><h2 class="home-card-title">${t('dashboard.last_24_hours')}</h2><span class="spacer"></span>${viewRegistry.has('analytics') ? `<button type="button" class="link-btn small" data-home-tab="analytics">${t('dashboard.open_analytics')}</button>` : ''}</div>
    <div class="home-wells home-wells-24h">
      ${[...shell, ...fromCards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(stat).join('\n      ')}
    </div>
  </section>`;
}

// A new workspace: the idea step only where the Inbox is shipped.
const homeEmptyHtml = (inbox = viewAvailable('inbox')) => `<div class="empty-state home-empty" data-testid="home-empty">
    <b>${t(inbox ? 'dashboard.welcome_three_steps_to_your_first' : 'dashboard.welcome_two_steps')}</b>
    <p class="muted">${t('dashboard.home_shows_the_flow_from_an')}</p>
    <div class="home-steps">
      <div class="home-step"><b>${t('dashboard.n1_create_a_project')}</b><span class="muted small">${t('dashboard.the_repository_or_folder_the_agents')}</span>
        <button type="button" class="btn primary" data-testid="home-empty-create-project" data-home-act="project">${t('dashboard.create_a_project')}</button></div>
      ${inbox ? `<div class="home-step"><b>${t('dashboard.n2_capture_a_first_idea')}</b><span class="muted small">${t('dashboard.a_line_in_the_inbox_is')}</span>
        <button type="button" class="btn" data-testid="home-empty-capture-idea" data-home-act="idea">${t('dashboard.capture_an_idea')}</button></div>` : ''}
      <div class="home-step"><b>${t(inbox ? 'dashboard.n3_run_a_workflow' : 'dashboard.n2_run_a_workflow')}</b><span class="muted small">${t('dashboard.pick_a_workflow_and_a_task')}</span>
        <button type="button" class="btn" data-testid="home-empty-run-workflow" data-home-act="run">${t('dashboard.run_a_workflow')}</button></div>
    </div>
  </div>`;

// the attributes a button of the overview may carry: the shell's and every card's actions
const homeActionAttrs = () => [...HOME_ACTIONS, ...homeCards().flatMap((card) => Object.keys(card.actions || {}))];

// The overview from what was read last (the gates are the window's own: always current).
function paintHome() {
  const d = homeView.data;
  const body = $('#home-body');
  const fresh = d && !state.projects.length && !state.runs.size && !d.runs.length;
  // the Home redesign (2026-11-28): what needs you first, the flow, the cards' blocks, then the last watch (its own
  // box, #dash-nightwatch, drawn by its card) beside the last 24 hours
  const html = !d ? `<p class="muted small home-none">${t('dashboard.loading')}</p>` : fresh ? homeEmptyHtml() : homeNeedsHtml(d) + homeStripHtml(d) + homeBlocksHtml(d);
  const last24 = d && !fresh ? homeLast24Html(d) : '';
  $('#home-bottom').classList.toggle('hidden', !d || fresh);
  if (last24 !== homeView.last24) { homeView.last24 = last24; $('#home-last24').innerHTML = last24; }
  if (html === homeView.html) return;
  homeView.html = html;
  // the button in focus keeps it across the redraw
  const at = document.activeElement?.closest?.('#home-body') ? document.activeElement : null;
  const mark = at && homeActionAttrs().map((a) => [a, at.getAttribute(a)]).find(([, v]) => v != null);
  body.innerHTML = html;
  if (mark) [...body.querySelectorAll(`button[${mark[0]}]`)].find((b) => b.getAttribute(mark[0]) === mark[1])?.focus({ preventScroll: true });
}

// reload: read again even when the last read is recent (a setting changed what the cards read, #215)
function renderDashboard({ reload = false } = {}) {
  paintHome();
  if (reload || homeView.asked !== homeProject() || Date.now() - homeView.at > HOME_REFRESH_MS) loadHome().catch((e) => console.error('home:', e));
  // the cards' banners (#172, the Night watch's morning summary: its window dates "Cost last night");
  // one box, so one card of a composition draws a banner (home-cards.js's contract)
  for (const card of homeCards()) {
    if (!card.morning) continue;
    card.morning($('#dash-nightwatch'))?.then((m) => {
      const own = homeView.data && ownOf(homeView.data, card);
      if (!own || (m || null) === own.morning) return;
      own.morning = m || null;
      paintHome();
    }).catch((e) => console.error('home:', e));
  }
}

// The tab of the open view: Analytics on showView('analytics'), the Overview otherwise; without the
// Analytics screen (the analyser front not shipped) the tab is hidden.
function paintHomeTabs() {
  const analytics = state.view === 'analytics';
  $('#view-dashboard').classList.toggle('home-on-analytics', analytics);
  $('#home-overview').classList.toggle('hidden', analytics);
  $('#view-analytics').classList.toggle('hidden', !analytics);
  document.querySelectorAll('#view-dashboard [data-home-tab]').forEach((b) => {
    const on = (b.dataset.homeTab === 'analytics') === analytics;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  $('#view-dashboard [data-home-tab="analytics"]')?.classList.toggle('hidden', !viewRegistry.has('analytics'));
}

// A stage's count opens its screen on that stage (the card's `open`, else the screen).
function openHomeStage(id) {
  const stage = homeStages().find((s) => s.id === id);
  if (!stage) return;
  if (stage.open) stage.open(ownOf(homeView.data || {}, stage.card), homeView.data || {});
  else showView(stage.view);
}

// #566 one way back: a write-doc run's row opens its document in the Documents editor (the same names and rules), not
// the run screen; any other run its gate, or the run
function openHomeRun(runId) {
  const r = state.runs.get(runId)?.run;
  const inputs = r?.inputs || {};
  if (window.DocModel?.isWriteDocRun(r) && inputs.item && inputs.document && window.DocsActions) {
    return window.DocsActions.openDoc(inputs.item, inputs.document, { runId, projectId: r.projectId || null });
  }
  return state.runs.has(runId) ? openGateOf(runId) : showRun(runId);
}

function onHomeClick(e) {
  const tab = e.target.closest('[data-home-tab]');
  if (tab) return showView(tab.dataset.homeTab === 'analytics' ? 'analytics' : 'dashboard');
  const run = e.target.closest('[data-home-run]');
  if (run) return openHomeRun(run.dataset.homeRun);
  const act = e.target.closest('[data-home-act]')?.dataset.homeAct;
  // #644: the onboarding wizard when the build front registered it, the old dialog otherwise
  if (act === 'project') return window.Actions.call('openProjectWizard');
  if (act === 'idea') return viewAvailable('inbox') ? showView('inbox') : undefined;
  if (act === 'run') return openDrawer();
  const stage = e.target.closest('[data-stage]');
  if (stage) return openHomeStage(stage.dataset.stage);
  // a card's button: the first card whose actions name the attribute
  for (const card of homeCards()) {
    for (const [attr, fn] of Object.entries(card.actions || {})) {
      const el = e.target.closest(`[${attr}]`);
      if (el) return fn(el.dataset?.[attr.replace(/^data-/, '').replace(/-([a-z])/g, (m, c) => c.toUpperCase())] ?? el.getAttribute(attr), ownOf(homeView.data || {}, card), homeView.data || {});
    }
  }
  return undefined;
}

registerView({
  id: 'dashboard',
  // #254: the menu's first entry, Home
  nav: { label: 'Home', area: 'home', icon: window.Icons.icon('house') },
  // the only section shown before any showView: no `hidden`
  markup: () => `
      <section id="view-dashboard" class="view">
        <div class="home-main">
          <div class="home-head">
            <div class="tabs page-tabs" role="tablist" aria-label="${t('dashboard.home')}"><button type="button" class="tab active" role="tab" aria-selected="true" data-home-tab="overview" data-testid="home-tab-overview">${t('dashboard.overview')}</button><button type="button" class="tab" role="tab" aria-selected="false" data-home-tab="analytics" data-testid="home-tab-analytics">${t('dashboard.analytics')}</button></div>
            <span class="spacer"></span>
            <button type="button" class="btn primary" data-testid="home-start-workflow" data-home-act="run">${t('dashboard.start_workflow')}</button>
          </div>
          <div id="home-overview" class="home-overview" role="tabpanel">
            <div id="home-body"></div>
            <div id="home-bottom" class="home-row hidden">
              <div id="dash-nightwatch" class="card home-card home-night hidden" data-testid="home-last-watch"></div>
              <div id="home-last24" class="home-last24"></div>
            </div>
          </div>
          ${viewRegistry.get('analytics')?.panel?.() ||'<div id="view-analytics" class="hidden"></div>'}
        </div>
      </section>`,
  mount() {
    $('#view-dashboard').addEventListener('click', onHomeClick);
    // an open Home stays current without run events (a gate waiting in another app, the ages)
    setInterval(() => {
      if (state.view !== 'dashboard' || document.hidden) return;
      homeView.at = 0;
      renderDashboard();
    }, HOME_REFRESH_MS);
    // the start screen's sidebar entry starts highlighted, as showView would
    $('nav.sidebar [data-view="dashboard"]').classList.toggle('active', state.view === 'dashboard');
  },
  show() {
    paintHomeTabs();
    homeView.at = 0; // opened: read again
    renderDashboard();
  },
});
// #245: what the frame (boot, the header, Developer mode), the usage widget and the Analytics tab ask of
// Home, through actions.js: renderHome({ reload }) draws and reads, paintHome redraws what was read,
// paintHomeTabs the Overview / Analytics tabs
Actions.register('renderHome', renderDashboard);
Actions.register('paintHome', paintHome);
Actions.register('paintHomeTabs', paintHomeTabs);
