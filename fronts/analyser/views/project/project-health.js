// A project's Quality tab (#730's Health tab; the project screen's tabs put the findings first and fold the
// git facts below them: the files to refactor lead, each with its problem and proposal open, "Titles only"
// folds them all), written for a human reader (#386, the pure parts in
// packages/shared/architecture-facts-view.js). A lead row answers "how is this project?" (the report's
// verdict in one line, the top 3 risks with their 0-100 score, the Danger Zone count, the languages as
// GitHub's bar and legend). Then the Oracle's report and its findings (below), then the git facts folded
// under "Git numbers" (data-testid="architecture-git-numbers", open on demand or for a City card's file;
// architecture:facts, free, no model; numbers
// from packages/shared/architecture-model.js), titled with an ⓘ that opens what the numbers cannot
// tell: the commit, window, mass changes and shallow clone, the project's own quality gate as one row of
// chips, the exclusions in one line (editable, architecture:setExclude), the complexity in one line
// whose "How to measure" names the code languages not measured and how to install lizard (#385), the
// hotspot table (file, lines, commits, rank, top co-changing file; complexity, worst function and
// quadrant when measured, "—" for a file not measured, never 0), the Danger Zone scatter, its formula
// and the monthly frames on demand. The report is the latest Oracle report (or the one picked): its summary,
// the verdict per area as chips (data-testid="architecture-verdict"), the findings ranked by score, one
// line each (score on a bar coloured by severity, target, one sentence, new / kept) then its Problem (the
// evidence) and Proposal (the refactor), "Read less" / "Read more" folding one, filters by severity and new / kept with their counts, the gone ones
// folded. #257: a finding's header names its first file readably (ArchitectureFactsView.shortPath: the name whole,
// the folders cut from the left, the full path as tooltip, `+n`; architecture-finding-target); it and each
// `path:lines` of the details (architecture-finding-file) open the shared read-only file view (FileView,
// packages/ui-kit/file-view.js; project:readFile at the report's commit), the finding's ranges of that file marked.
// A finding becomes an issue (#730, architecture:createIssue): "Create issue" files a refactor
// issue with the finding's text, files and evidence; "Create issue and prioritize" also adds it to the
// roadmap, enabled (#132); once filed the finding shows its issue's link and its stage instead of
// the buttons. #161: with Settings' Product Owner mode the prioritized issue waits for the Product Owner instead
// (its row says so; po-queue.js's box above the report counts the waiting ones and plans them). "Create issues" files the findings shown (the filters' selection), one after the other,
// not prioritized. A finding's Refactor proposal of before #730 stays readable under it.
// Last, "Run the report again" (architecture:analyze, the Oracle's turn only, the city is the City
// tab's) with its estimate (architecture:estimate, past real analyses).
// #137: the top Refresh runs the report too (architecture:analyze fetches and fast-forwards the default branch
// first), then reads the facts again; it carries the same estimate. When the branch could not be fast-forwarded a
// note says why and which commit was analyzed (architecture-update-note). A filed finding whose issue closed or
// whose PR merged says so (architecture-finding-closed) in place of "new" and its stage; a finding still in the
// next report shows its status again (kept) next to it.
// Controls: the report picker, the From / To range and the mass-change toggle. States: not a git
// repository, no commits in the range, never analysed, a report (with "N runs since this analysis") and
// an error with its message. The city's "Open in Facts" opens this tab with its hotspot row marked
// (focus(id, file)).
// #202: when the facts leave code files unmeasured that lizard reads and the engine's machine has no lizard, a
// prompt (architecture-lizard-prompt) asks to install it: Install (architecture-lizard-install, a data-run-command
// with the engine's command, data-confirmed), Not now (architecture-lizard-later, until the tab opens again), Don't
// ask again (architecture-lizard-never, the askInstallLizard setting, api.setSettings). When that command's terminal
// ends or its tab is closed (onSuggestedCommandExit, command-hint.js), or the tab is shown again after Install,
// the facts are read again with refresh. No one-line command on the engine: its install prose (install_hint_key).
// Drawn into the box project.js gives it (show), its clicks and changes routed from the project page's
// listeners (onClick, onChange). Uses app.js globals at call time: api, esc, errMsg, fmtNum, fmtUsd
// (usage-widget.js), showToast, state (simulationOnly). Browser: window.ProjectHealth.
(() => {
  const TABLE_ROWS = 40;
  const STALE_RUNS = 5;
  const LIMITS = [
    'Churn from a planned migration looks like instability: a file moved to a new API in ten commits is not unstable.',
    'Complexity tools disagree with each other: one metric per chart, from one tool, and never compared across tools.',
    'Code moved between files resets both metrics: the new file starts with no history and the old one disappears.',
    'Churn says nothing about bugs unless it is joined with fix commits: a busy file is not a buggy file.',
  ];
  // the project on screen: { id, box, facts, view, reports, estimate, error, loadError, loading, reportId, since, until, includeMass,
  // editing, seq, filter, expanded, caveats, creating (a Create issue in flight), rerunning, focusFile (a City card's file), updated (#137: the last report's default branch update) }
  let cur = null;
  let pendingFocus = null; // { id, file }: the file the city's "Open in Facts" asked to mark

  const plural = (n, key) => t(key, { count: n });
  const day = (iso) => String(iso || '').slice(0, 10);
  const short = (sha) => String(sha || '').slice(0, 10);

  // ---------- the report and its findings (#386: ArchitectureFactsView) ----------

  const dangerZone = () => cur.facts?.model?.danger_zone || [];
  const ranked = () => ArchitectureFactsView.rankFindings(cur.view?.findings || [], dangerZone());
  const shownFindings = () => ArchitectureFactsView.filterFindings(ranked(), cur.filter);
  const severityClass = (s) => (['high', 'medium', 'low'].includes(s) ? `sev-${s}` : 'sev-low');
  // a finding's first file, readable (#257), and `+n` for the others; the kind when it names no file
  const target = (f) => {
    const files = f.files || [];
    return files.length ? `${ArchitectureFactsView.shortPath(files[0].path)}${files.length > 1 ? ` +${files.length - 1}` : ''}` : f.kind || '';
  };
  // #257: the header's target: the first file's name, its folders cut from the left, its full path as the
  // tooltip, `+n` for the other files; it opens the file view like the details' entries. No file: the kind.
  const targetHtml = (f) => {
    const files = f.files || [];
    if (!files.length) return `<span class="mono arch-target" data-testid="architecture-finding-target">${esc(f.kind || '')}</span>`;
    const first = files[0].path;
    return `<button type="button" class="link-btn mono arch-target" data-testid="architecture-finding-target" data-arch-file="${f.index}" data-arch-gone="${f.status === 'gone' ? 1 : 0}" data-path="${esc(first)}" title="${esc(first)}">${esc(target(f))}</button>`;
  };
  // #257: a finding's `path:lines`, a button that opens the file view
  const fileEntryHtml = (f, x) => `<button type="button" class="link-btn mono arch-file" data-testid="architecture-finding-file" data-arch-file="${f.index}" data-arch-gone="${f.status === 'gone' ? 1 : 0}" data-path="${esc(x.path)}" title="${esc(x.path)}">${esc(x.lines ? `${x.path}:${x.lines}` : x.path)}</button>`;
  const findingSummary = (f) => ArchitectureFactsView.firstSentence(f.title || f.evidence || f.kind);
  // a finding's new / kept / gone in the interface language (#447)
  const statusLabel = (s) => ({ gone: t('project_architecture.status_gone'), kept: t('project_architecture.status_kept'), new: t('project_architecture.status_new') })[s] ?? esc(s || '');
  // where a filed finding is on the roadmap (#435): its stage, '' when not prioritized
  // #161: queued for the Product Owner (Settings' default), no stage yet
  const stageText = (filed) => (filed?.queued ? t('po_queue.waiting') : filed?.stage == null ? '' : t(filed.waiting ? 'common.refactor_where_waiting' : 'common.refactor_where', { issue: filed.issue, stage: filed.stage }));
  // #137: a filed finding whose issue closed or whose PR merged: that state, '' while it is open
  const closedText = (filed) => {
    const closed = filed?.issueState === 'closed';
    const merged = filed?.prState === 'merged';
    if (closed && merged) return t('project_architecture.finding_closed_merged');
    return closed ? t('project_architecture.finding_closed') : merged ? t('project_architecture.finding_pr_merged') : '';
  };

  // Create issue / Create issue and prioritize; once filed, the issue's link and its stage (#730)
  function issueHtml(f) {
    if (!f.filed) {
      const busy = cur.creating ? 'disabled' : '';
      return `<button type="button" class="btn sm" data-testid="architecture-create-issue" data-arch-create="${f.index}" ${busy} title="${esc(t('project_architecture.create_issue_title'))}">${t('project_architecture.create_issue')}</button>`
        + `<button type="button" class="btn sm" data-testid="architecture-create-issue-prioritize" data-arch-create="${f.index}" data-prioritize ${busy} title="${esc(t('project_architecture.create_issue_prioritize_title'))}">${t('project_architecture.create_issue_prioritize')}</button>`;
    }
    const n = `#${f.filed.issue}`;
    const link = f.filed.issueUrl ? `<a class="small arch-sent-where" data-testid="architecture-finding-issue" href="${esc(f.filed.issueUrl)}" target="_blank" rel="noopener">${esc(n)}</a>`
      : `<span class="small arch-sent-where" data-testid="architecture-finding-issue">${esc(n)}</span>`;
    const closed = closedText(f.filed);
    if (closed) return `${link}<span class="badge" data-testid="architecture-finding-closed" title="${esc(t('project_architecture.finding_closed_title'))}">${esc(closed)}</span>`;
    const stage = stageText(f.filed);
    return link + (stage ? `<span class="badge" data-testid="architecture-finding-stage" title="${esc(stage)}">${esc(stage)}</span>` : '');
  }

  // a Refactor proposal made from this finding before #730, readable until migrated
  // (#435: its issue as a link, and its roadmap stage when it has one)
  function proposalHtml(p) {
    if (!p) return '';
    const where = esc(stageText(p.where) || `#${p.issue}`);
    const link = p.issueUrl ? `<a data-testid="architecture-refactor-where" href="${esc(p.issueUrl)}" target="_blank" rel="noopener" title="${where}">${where}</a>` : `<span data-testid="architecture-refactor-where">${where}</span>`;
    const issue = p.issue ? ` <span data-testid="refactor-proposal-where">${link}</span>` : '';
    return `<div class="small muted arch-finding-proposal" data-testid="architecture-finding-proposal">${t('project_architecture.finding_proposal')} <span title="${esc(p.title)}">${esc(p.title)}</span> <span class="badge">${esc(p.status || '')}</span>${issue}</div>`;
  }

  // a finding's details are open unless the owner folded them: one by one ("Read less"), or all with
  // "Titles only" (then "Read more" opens one)
  const isOpen = (key) => (cur.titlesOnly ? cur.expanded.has(key) : !cur.folded.has(key));

  // a finding: one line (its score on a bar coloured by its severity, its target, one sentence,
  // new / kept), then the problem (the evidence) and the proposal (the refactor) side by side
  function findingHtml(f, key) {
    const gone = f.status === 'gone';
    const open = isOpen(key);
    const files = (f.files || []).map((x) => fileEntryHtml(f, x)).join(', ');
    return `<li class="arch-finding arch-row ${severityClass(f.severity)}${gone ? ' arch-gone' : ''}" data-testid="${gone ? 'architecture-finding-gone' : 'architecture-finding'}">
      <span class="arch-score" data-testid="architecture-finding-score" title="${esc(`${f.severity || 'no'} severity. ${ArchitectureFactsView.SCORE_FORMULA}`)}">${f.score}</span>
      <div class="arch-finding-body">
        <div class="arch-finding-line">${targetHtml(f)}
          <span class="arch-finding-summary" data-testid="architecture-finding-summary" title="${esc(f.title || '')}">${esc(findingSummary(f))}</span>
          ${f.status === 'new' && closedText(f.filed) ? '' : `<span class="badge${f.status === 'new' ? ' live' : ''}" data-testid="architecture-finding-status">${statusLabel(f.status)}</span>`}
          <button type="button" class="link-btn" data-testid="architecture-finding-more" data-arch-more="${esc(key)}" aria-expanded="${open}">${open ? t('project_architecture.read_less') : t('project_architecture.read_more')}</button>${gone ? '' : issueHtml(f)}</div>
        ${proposalHtml(f.proposal)}
        <div class="arch-finding-details small${open ? '' : ' hidden'}" data-testid="architecture-finding-details">
          <div class="row"><span class="badge${f.severity === 'high' ? ' warn' : ''}">${esc(ArchitectureFactsView.severityLabel(f.severity))}</span><span class="badge mono">${esc(f.kind)}</span>${files}</div>
          <div class="arch-finding-pair">
            <div class="arch-finding-part arch-problem" data-testid="architecture-finding-problem"><b>${t('project_architecture.problem')}</b><p>${esc(f.evidence)}</p></div>
            <div class="arch-finding-part arch-proposal" data-testid="architecture-finding-refactor"><b>${t('project_architecture.proposal')}</b><p>${esc(f.refactor)}</p></div>
          </div>
        </div>
      </div>
    </li>`;
  }

  // #23: a filter's word in the interface's language (data-arch-filter keeps the raw key)
  // (the severity words come from ArchitectureFactsView.severityLabel, the one map of them)
  const filterLabel = (key) => ({ kept: t('project_architecture.filter_kept'), new: t('project_architecture.filter_new') })[key] ?? esc(ArchitectureFactsView.severityLabel(key));

  // the filters by severity and by new / kept, with their counts, and "Create issues" for the ones shown
  function findingsToolbarHtml(all) {
    const counts = ArchitectureFactsView.findingCounts(all);
    const b = (dim, key, n) => {
      const on = key === 'all' ? !cur.filter.severity && !cur.filter.status : cur.filter[dim] === key;
      return `<button type="button" class="${on ? 'active' : ''}" data-arch-filter="${dim}:${key}" data-testid="architecture-filter-${key}" aria-pressed="${on}">${key === 'all' ? t('project_architecture.all') : filterLabel(key)} <span class="muted">${n}</span></button>`;
    };
    const left = shownFindings().filter((f) => !f.filed).length;
    const title = left ? t('project_architecture.create_issues_title', { count: left }) : t('project_architecture.create_issues_none_left');
    return `<div class="row arch-toolbar">
      <div class="seg" role="group" aria-label="${t('project_architecture.filter_by_severity')}">${b('', 'all', all.length)}${['high', 'medium', 'low'].map((k) => b('severity', k, counts.severity[k])).join('')}</div>
      <div class="seg" role="group" aria-label="${t('project_architecture.filter_by_new_or_kept')}">${['new', 'kept'].map((k) => b('status', k, counts.status[k])).join('')}</div>
      <span class="spacer"></span>
      <button type="button" class="btn sm ghost" data-testid="architecture-titles-only" data-arch-titles aria-pressed="${!!cur.titlesOnly}">${t(cur.titlesOnly ? 'project_architecture.show_problem_and_proposal' : 'project_architecture.titles_only')}</button>
      <button type="button" class="btn sm" data-testid="architecture-create-issues" data-arch-create-all ${left && !cur.creating ? '' : 'disabled'} title="${esc(title)}">${t('project_architecture.create_issues')}</button>
    </div>`;
  }

  function reportMeta(saved, view) {
    const cost = saved.simulated ? `<span class="badge p-mock">${t('project_architecture.simulated')}</span>` : saved.costUsd != null ? `<span class="badge" title="${t('project_architecture.the_real_cost_of_this_analysis')}">${esc(fmtUsd(saved.costUsd))}</span>` : '';
    const tokens = saved.tokens && Object.keys(saved.tokens).length ? `<span class="badge" title="${t('project_architecture.tokens_tokens', { tokens: esc(JSON.stringify(saved.tokens)) })}">${fmtNum(Object.values(saved.tokens).reduce((s, n) => s + (Number(n) || 0), 0))} ${t('project_architecture.tokens')}</span>` : '';
    const since = view.runsSince ? `<span class="badge${STALE_RUNS <= view.runsSince ? ' warn' : ''}" data-testid="architecture-runs-since">${plural(view.runsSince, 'project_architecture.runs_since_this_analysis')}</span>` : '';
    return `<div class="row small muted arch-meta" data-testid="architecture-report-head">${t('project_architecture.analysed_date_at', { date: esc(day(saved.date)) })} ${esc(short(saved.head?.commit))} ${cost}${tokens}${since}</div>`;
  }

  function reportHtml() {
    const view = cur.view;
    const saved = view.report;
    const areas = (saved.report.areas || []).map((a) => `<span class="arch-area-chip" data-testid="architecture-verdict" title="${esc(`${a.area}: ${a.verdict}`)}"><b>${esc(a.area)}</b> ${esc(a.verdict)}</span>`).join('');
    const all = ranked();
    const shown = shownFindings();
    const findings = shown.map((f) => findingHtml(f, `f${f.index}`)).join('') || `<li class="muted">${all.length ? t('project_architecture.no_finding_matches_the_filter') : t('project_architecture.no_finding')}</li>`;
    const goneList = ArchitectureFactsView.rankFindings(view.gone, dangerZone());
    const gone = goneList.length ? `<details class="arch-gone-list"><summary class="small muted">${t('project_architecture.gone_since_the_previous_report_length', { length: goneList.length })}</summary><ul class="arch-findings">${goneList.map((f) => findingHtml(f, `g${f.index}`)).join('')}</ul></details>` : '';
    return `${window.PoQueue?.html(cur.id, 'quality') || ''}<section class="card arch-report" data-testid="architecture-report">
      ${reportMeta(saved, view)}
      <p class="arch-summary" data-testid="architecture-report-summary" title="${esc(saved.report.summary)}">${esc(saved.report.summary)}</p>
      ${areas ? `<div class="row arch-areas small">${areas}</div>` : ''}
      ${findingsToolbarHtml(all)}
      <ul class="arch-findings" data-testid="architecture-findings">${findings}</ul>
      ${gone}
    </section>`;
  }

  function stateHtml() {
    if (cur.view?.report) return reportHtml();
    return `<div class="empty-state" data-testid="architecture-state-never"><b>${t('project_architecture.never_analysed')}</b><p class="muted">${t('project_architecture.the_facts_above_come_from_git')}</p></div>`;
  }

  // the report's estimate (architecture:estimate), on "Run the report again" and on Refresh (#137)
  // #143: in tokens (Show costs in) when the estimate has them, else in US$ as before
  const estimateAmount = (e) => {
    if (window.I18n.costsInTokens(typeof state !== 'undefined' ? state?.settings : null) && e?.tokens != null) return window.I18n.formatTokenCost(e.tokens);
    return e?.usd != null ? `US$ ${Number(e.usd).toFixed(2)}` : null;
  };
  const estimateText = () => (estimateAmount(cur.estimate) ? `≈ ${estimateAmount(cur.estimate)}` : t('project_architecture.no_estimate_yet'));
  const estimateTitle = (fallback = 'project_architecture.rerun_title') => (estimateAmount(cur.estimate) ? t('project_architecture.estimate_oracle', { count: cur.estimate.basis, amount: estimateAmount(cur.estimate) }) : t(fallback));

  // "Run the report again": the Oracle's turn on the saved city, with its estimate (#730)
  function rerunHtml() {
    const estimate = estimateText();
    const title = estimateTitle('project_architecture.rerun_title');
    const error = cur.error ? `<div class="usage-unavailable" role="alert" data-testid="architecture-state-error">${esc(cur.error)}</div>` : '';
    return `<section class="arch-action" data-testid="architecture-rerun">
      <div class="row"><button type="button" class="btn" data-testid="architecture-rerun-report" data-arch-rerun ${cur.rerunning ? 'disabled' : ''} title="${esc(title)}">${t(cur.rerunning ? 'project_architecture.rerunning' : 'project_architecture.rerun_report')} <span class="arch-estimate" data-testid="architecture-rerun-estimate">${esc(estimate)}</span></button></div>
      ${error}
    </section>`;
  }

  // ---------- the lead row (#386): the verdict, the top 3 risks, the Danger Zone count, the languages ----------

  function languagesHtml(languages) {
    const shares = ArchitectureFactsView.languageShares(languages);
    if (!shares.length) return `<p class="small muted">${t('project_architecture.no_code_counted')}</p>`;
    // #23: the "Other" share, the lines and the bar's label in the interface's language
    const name = (s) => (s.others ? t('project_architecture.language_other') : s.language);
    const tip = (s) => `${t('project_architecture.language_lines', { lines: fmtNum(s.lines) })}${s.others?.length ? ` (${s.others.join(', ')})` : ''}`;
    const segments = shares.map((s) => `<span class="arch-lang-seg" data-testid="architecture-language-segment" style="width:${s.percent}%;background-color:${s.color}" title="${esc(`${name(s)} ${s.percent}%`)}"></span>`).join('');
    const legend = shares.map((s) => `<li data-testid="architecture-language-entry" title="${esc(tip(s))}"><span class="arch-lang-dot" style="background-color:${s.color}"></span><span>${esc(name(s))}</span> <span class="muted">${s.percent}%</span></li>`).join('');
    return `<div class="arch-lang-bar" data-testid="architecture-languages-bar" role="img" aria-label="${esc(t('project_architecture.languages_label', { list: shares.map((s) => `${name(s)} ${s.percent}%`).join(', ') }))}">${segments}</div>
      <ul class="arch-lang-legend small" data-testid="architecture-language-legend">${legend}</ul>`;
  }

  function verdictHtml() {
    const summary = cur.view?.report?.report?.summary;
    if (!summary) return `<p class="arch-verdict muted" data-testid="architecture-verdict">${t('project_architecture.not_analysed_yet_run_the_report')}</p>`;
    return `<p class="arch-verdict" data-testid="architecture-verdict" title="${esc(summary)}">${esc(ArchitectureFactsView.firstSentence(summary))}</p>`;
  }

  function overviewHtml(model) {
    const cards = ranked().slice(0, 3).map((f) => `<div class="arch-risk-card ${severityClass(f.severity)}" data-testid="architecture-risk-card" title="${esc(f.title || '')}">
      <span class="arch-score" data-testid="architecture-risk-score" title="${esc(ArchitectureFactsView.SCORE_FORMULA)}">${f.score}</span>
      <div class="arch-risk-text"><span class="arch-risk-title">${esc(findingSummary(f))}</span><span class="mono small muted" title="${esc(f.files?.[0]?.path || '')}">${esc(target(f))}</span></div></div>`).join('');
    const measured = model?.complexity?.status === 'measured';
    const count = measured ? `<b class="arch-ov-num">${fmtNum(model.danger_zone.length)}</b> <span class="small muted">${t('project_architecture.files_in_the_danger_zone')}</span>`
      : `<b class="arch-ov-num">—</b> <span class="small muted">${t('project_architecture.danger_zone_complexity_not_measured')}</span>`;
    return `<section class="arch-overview" data-testid="architecture-overview">
      ${verdictHtml()}
      <div class="arch-ov-row">
        <div class="arch-risks">${cards || `<p class="small muted">${t('project_architecture.no_risk_yet_the_report_s')}</p>`}</div>
        ${model ? `<div class="card arch-ov-tile" data-testid="architecture-danger-count" title="${t('project_architecture.files_both_complex_and_changing_often')}">${count}</div>
        <div class="card arch-ov-tile arch-ov-langs">${languagesHtml(model.languages)}</div>` : ''}
      </div>
    </section>`;
  }

  function controlsHtml() {
    const reports = cur.reports || [];
    const picker = reports.length ? `<label class="an-date small muted">${t('project_architecture.report')} <select data-arch-report data-testid="architecture-report-picker">${reports.map((r) => `<option value="${esc(r.id)}" ${r.id === (cur.view?.report?.id) ? 'selected' : ''}>${esc(day(r.date))} · ${plural(r.findings, 'project_architecture.findings_count')}${r.simulated ? ` (${t('project_architecture.simulated')})` : ''}</option>`).join('')}</select></label>` : '';
    return `<div class="row pcm-controls" data-testid="architecture-controls">
      ${picker}
      ${window.DateRange.fields({ testid: 'architecture-date-range', from: cur.since || '', to: cur.until || '', fromAttrs: 'data-arch-since', toAttrs: 'data-arch-until' })}
      <label class="check small" title="${t('project_architecture.commits_that_touched_more_than_25')}"><input type="checkbox" data-arch-mass ${cur.includeMass ? 'checked' : ''} /><span>${t('project_architecture.count_mass_changes')}</span></label>
      <button type="button" class="btn" data-testid="architecture-refresh" data-arch-refresh ${cur.loading || cur.rerunning ? 'disabled' : ''} title="${esc(cur.estimate ? `${t('project_architecture.refresh_title')}. ${estimateTitle()}` : t('project_architecture.refresh_title'))}">${t('project_architecture.refresh')} <span class="arch-estimate" data-testid="architecture-refresh-estimate">${esc(estimateText())}</span></button>
    </div>${updateNoteHtml()}`;
  }

  // #137: the default branch could not be fast-forwarded before the report: why, and the commit analyzed
  function updateNoteHtml() {
    const u = cur.updated;
    if (!u || u.ok) return '';
    const key = { dirty: 'update_note_dirty', diverged: 'update_note_diverged', 'other-branch': 'update_note_other_branch' }[u.reason] || 'update_note_failed';
    const text = t(`project_architecture.${key}`, { branch: esc(u.branch || 'main'), commit: `<span class="mono">${esc(String(u.commit || '').slice(0, 7))}</span>` });
    return `<div class="small muted arch-update-note" role="status" data-testid="architecture-update-note" title="${esc(u.text || '')}">${text}</div>`;
  }

  // ---------- the git facts ----------

  function complexityCells(r, measured) {
    if (!measured) return '';
    return `<td class="num">${r.complexity ?? '—'}</td><td class="num">${r.worst ?? '—'}</td><td>${r.quadrant ? `<span class="${window.ArchitectureModel.quadrantBadge(r.quadrant)}">${esc(window.ArchitectureModel.quadrantLabel(r.quadrant))}</span>` : '—'}</td>`;
  }

  function hotspotsHtml(model) {
    const measured = model.complexity.status === 'measured';
    // the file a City card opened: marked, and listed even below the top rows
    const top = model.files.slice(0, TABLE_ROWS);
    const focus = cur.focusFile && !top.some((r) => r.file === cur.focusFile) ? model.files.filter((r) => r.file === cur.focusFile) : [];
    const rows = [...top, ...focus].map((r) => `<tr data-arch-file="${esc(r.file)}"${r.file === cur.focusFile ? ' class="arch-focus" data-testid="architecture-focus-row"' : ''}>
      <td class="an-title"><span class="an-file mono" title="${esc(r.file)}">${esc(r.file)}</span> <span class="muted small">${esc(r.language)}</span></td>
      <td class="num">${fmtNum(r.lines)}</td><td class="num">${r.commits}</td><td class="num">${r.rank}</td>
      <td>${r.co_change ? `<span class="an-file arch-cochange" title="${esc(r.co_change.file)}">${esc(r.co_change.file)}</span> <span class="badge">${Math.round(r.co_change.share * 100)}%</span>` : `<span class="muted small">${t('project_architecture.none')}</span>`}</td>
      ${complexityCells(r, measured)}</tr>`).join('');
    const head = `<th>${t('project_architecture.file')}</th><th class="num">${t('project_architecture.lines')}</th><th class="num">${t('project_architecture.commits')}</th><th class="num" title="${t('project_architecture.lines_commits_highest_first')}">${t('project_architecture.hotspot_rank')}</th><th>${t('project_architecture.changes_most_with')}</th>${measured ? `<th class="num">${t('project_architecture.complexity')}</th><th class="num">${t('project_architecture.worst_function')}</th><th>${t('project_architecture.quadrant')}</th>` : ''}`;
    const more = model.files.length > TABLE_ROWS ? `<p class="muted small">${t('project_architecture.the_top_table_rows_of_length', { TABLE_ROWS, length: model.files.length })}</p>` : '';
    return `<h3 class="arch-sub">${t('project_architecture.hotspots')}</h3><div class="card table-wrap"><table class="u-table an-sessions an-files arch-hotspots" data-testid="architecture-hotspots"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>${more}`;
  }

  function scatterHtml(model) {
    const rows = model.files.filter((r) => r.quadrant);
    const maxU = Math.max(0, ...rows.map((r) => Math.log1p(r.complexity)));
    const maxV = Math.max(0, ...rows.map((r) => Math.log1p(r.commits)));
    const x = (r) => 20 + 360 * (maxV ? Math.log1p(r.commits) / maxV : 0);
    const y = (r) => 200 - 180 * (maxU ? Math.log1p(r.complexity) / maxU : 0);
    const dots = rows.map((r) => `<circle cx="${x(r).toFixed(1)}" cy="${y(r).toFixed(1)}" r="4" class="${r.quadrant === 'Danger Zone' ? 'arch-dot-danger' : 'arch-dot'}"><title>${esc(t('project_architecture.file_complexity_complexity_commits_commits_quadr', { file: r.file, complexity: r.complexity, commits: r.commits, quadrant: window.ArchitectureModel.quadrantLabel(r.quadrant) }))}</title></circle>`).join('');
    const frames = (model.frames || []).filter((f) => f.entered.length || f.left.length).map((f) => `<li><b>${esc(f.month)}</b> ${f.entered.length ? `entered: ${f.entered.map((n) => `<span class="mono">${esc(n)}</span>`).join(', ')}` : ''}${f.left.length ? ` left: ${f.left.map((n) => `<span class="mono">${esc(n)}</span>`).join(', ')}` : ''}</li>`).join('');
    return `<h3 class="arch-sub" title="${esc(t('project_architecture.metric_complexity_from_tool', { metric: model.complexity.metric, tool: model.complexity.tool }))}">${t('project_architecture.quadrants')}</h3>
      <svg data-illustration class="arch-scatter" viewBox="0 0 400 220" role="img" aria-label="${t('project_architecture.commits_against_complexity_log1p_axes')}"><line x1="20" y1="200" x2="390" y2="200" class="arch-axis"/><line x1="20" y1="10" x2="20" y2="200" class="arch-axis"/>${dots}<text x="390" y="214" text-anchor="end" class="arch-label">${t('project_architecture.commits_2')}</text><text x="24" y="16" class="arch-label">${t('project_architecture.complexity_2')}</text></svg>
      <details class="small muted"><summary>${t('project_architecture.how_the_quadrants_are_computed')}</summary><p>${t('project_architecture.split_at_the_medians_danger_zone')} <span class="mono">${t('project_architecture.score_u_v')}</span>${t('project_architecture.u_log1p_complexity_its_maximum_v')}</p></details>
      ${frames ? `<details class="small"><summary class="muted">${t('project_architecture.monthly_frames_files_that_entered_or')}</summary><p class="muted">${t('project_architecture.each_frame_uses_the_churn_up')}</p>
      <ul class="small arch-frames" data-testid="architecture-frames">${frames}</ul></details>` : ''}`;
  }

  // the languages measured: those with a file a parser or tool measured
  function complexityText(model) {
    const measured = new Set(model.files.filter((r) => r.complexity != null).map((r) => r.language));
    return ArchitectureFactsView.complexityLine(model.complexity, model.languages.filter((l) => measured.has(l.language)));
  }

  // The complexity note in one line (#386); the code languages no file of which is measured and how
  // to measure them (#385: JavaScript and TypeScript are measured inside the app, the others need
  // lizard, which needs Python) open from "How to measure"
  function complexityHtml(model) {
    const c = model.complexity;
    const line = esc(complexityText(model));
    // #847: the title and the "how to measure" texts from i18n
    const title = esc(c.status === 'measured' ? t('project_architecture.metric_complexity_from_tool', { metric: c.metric, tool: c.tool })
      : t('project_architecture.complexity_not_measured_meanwhile', { reason: c.reason || t('project_architecture.not_measured') }));
    if (!c.unmeasured?.length) return `<p class="small muted" data-testid="architecture-complexity" title="${title}">${line}</p>`;
    const names = c.unmeasured.map((l) => `<span class="badge" data-testid="architecture-unmeasured-language">${esc(l)}</span>`).join(' ');
    const how = c.install
      ? `${t('project_architecture.to_measure_install_lizard')} <span class="mono">${esc(c.install)}</span> ${t('project_architecture.lizard_needs_python')}`
      : t('project_architecture.they_need_tools', { tools: esc((c.needed || []).join(', ') || 'lizard'), reason: c.reason ? ` (${esc(c.reason)})` : '' });
    return `<details class="small muted arch-measure" data-testid="architecture-measure-note"><summary title="${title}"><span data-testid="architecture-complexity">${line}</span> · <span class="link-btn">${t('project_architecture.how_to_measure')}</span></summary>
      <p>${t('project_architecture.complexity_not_measured_for_names_their', { names })} ${how}</p></details>`;
  }

  // #847: the exclusion groups' labels, i18n keys
  const EXCLUDED_LABELS = {
    build: 'project_architecture.excluded_build',
    generated: 'project_architecture.excluded_generated',
    lock: 'project_architecture.excluded_lock',
    project: 'project_architecture.excluded_project',
    tests: 'project_architecture.excluded_tests',
    vendored: 'project_architecture.excluded_vendored',
  };

  function excludeHtml(model) {
    const groups = Object.entries(model.excluded).filter(([, n]) => n).map(([g, n]) => `${esc(EXCLUDED_LABELS[g] ? t(EXCLUDED_LABELS[g]) : g)} ${fmtNum(n)}`).join(' · ') || t('project_architecture.excluded_nothing');
    const list = cur.facts.exclude || [];
    if (cur.editing) {
      return `<div class="card arch-edit" data-testid="architecture-exclude-form"><label class="field">${t('project_architecture.excluded_paths_one_pattern_per_line')}<textarea rows="4" data-arch-exclude-text spellcheck="false">${esc(list.join('\n'))}</textarea></label>
        <p class="hint">${t('project_architecture.gitignore_style_patterns_docs_generated_ts')}</p>
        <div class="row"><button type="button" class="btn primary" data-arch-exclude-save>${t('common.save')}</button><button type="button" class="btn ghost" data-arch-exclude-cancel>${t('common.cancel')}</button></div></div>`;
    }
    return `<p class="small muted arch-excluded">${t('project_architecture.excluded')} ${groups} <button type="button" class="link-btn" data-arch-exclude-edit data-testid="architecture-exclude-edit">${list.length ? t('project_architecture.edit_the_project_s_list_length', { length: list.length }) : t('project_architecture.exclude_more_paths')}</button></p>`;
  }

  // the project's own quality gate as one row of chips (#386): measured ✓ with its value, pending or missing
  function gateHtml(gate) {
    if (!Array.isArray(gate)) return '';
    const chips = ArchitectureFactsView.qualityGateRow(gate).map((c) => `<span class="badge arch-gate-chip gate-${c.state}" data-testid="architecture-gate-chip" title="${esc(c.title)}">${esc(c.label)}</span>`).join('');
    return `<div class="row arch-gate" data-testid="architecture-gate"><span class="small muted">${t('project_architecture.quality_gate')}</span>${chips}</div>`;
  }

  function factsHtml() {
    const f = cur.facts;
    // a partial model (an older facts file) reads as "nothing measured", not as a crash
    const model = { mass_changes: [], window: {}, files: [], complexity: {}, excluded: {}, languages: [], ...f.model };
    const mass = model.mass_changes.length ? plural(model.mass_changes.length, model.include_mass ? 'project_architecture.mass_changes_counted' : 'project_architecture.mass_changes_not_counted') : t('project_architecture.no_mass_change');
    const window = model.window.since || model.window.until ? t('project_architecture.window_range', { since: esc(day(model.window.since) || t('project_architecture.the_start')), until: esc(day(model.window.until) || t('project_architecture.now')) }) : t('project_architecture.the_whole_history');
    return `<div class="arch-facts" data-testid="architecture-facts">
      <p class="small muted">${esc(model.branch)} ${t('project_architecture.at')} <span class="mono">${esc(short(model.head?.commit))}</span> (${esc(day(model.head?.date))}) · ${window} · ${plural(model.commits, 'project_architecture.commits_count')} · ${mass}${model.shallow ? ` · <span class="badge warn">${t('project_architecture.shallow_clone_history_cut')}</span>` : ''}</p>
      ${gateHtml(f.gate)}
      ${excludeHtml(model)}
      ${complexityHtml(model)}
      ${hotspotsHtml(model)}
      ${model.complexity.status === 'measured' ? scatterHtml(model) : ''}
    </div>`;
  }

  // the facts' title with an ⓘ that opens what the numbers can't tell (#386: not printed on the page)
  const factsHeadHtml = () => `<h3 class="arch-sub arch-facts-title">${t('project_architecture.facts')} <button type="button" class="icon-btn arch-info" data-testid="architecture-caveats" data-arch-caveats aria-expanded="${!!cur.caveats}" aria-label="${t('project_architecture.what_the_numbers_can_t_tell_2')}" title="${t('project_architecture.what_the_numbers_can_t_tell')}">${window.Icons.icon('info')}</button></h3>
    <div class="card arch-limits small${cur.caveats ? '' : ' hidden'}" data-testid="architecture-limits"><b>${t('project_architecture.what_the_numbers_can_t_tell')}</b><ul>${LIMITS.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>`;

  function bodyHtml() {
    if (cur.loadError) return `<div class="usage-unavailable" role="alert" data-testid="architecture-state-error">${t('project_architecture.could_not_read_the_facts')} ${esc(cur.loadError)}</div>`;
    if (!cur.facts) return `<p class="muted" role="status">${t('project_architecture.loading')}</p>`;
    if (cur.facts.state === 'not-git') {
      return `<div class="empty-state" data-testid="architecture-state-not-git"><b>${t('project_architecture.not_a_git_repository')}</b><p class="muted">${t('project_architecture.the_project_folder_is_not_a')}</p></div>`;
    }
    const noCommits = cur.facts.state === 'no-commits' ? `<div class="empty-state" data-testid="architecture-state-no-commits"><b>${t('project_architecture.no_commits_in_this_range')}</b><p class="muted">${t('project_architecture.widen_the_from_to_range_churn')}</p></div>` : '';
    const model = cur.facts.model;
    const lead = model || cur.view?.report ? overviewHtml(model) : '';
    return `${controlsHtml()}${lead}${lizardPromptHtml(model)}${unmeasuredListHtml(model)}${noCommits}${stateHtml()}${gitNumbersHtml(model)}${rerunHtml()}`;
  }

  // #202: the facts left code files unmeasured that lizard would measure, and lizard is not on the engine's
  // machine: ask to install it (Install runs the engine's command in the command terminal, no second confirm;
  // Not now hides it until the tab opens again; Don't ask again is the machine's askInstallLizard setting)
  function lizardPromptHtml(model) {
    const uc = model?.complexity?.unmeasured_code;
    if (!uc || !(uc.count > 0) || uc.lizard_installed || !cur.askLizard || cur.lizardLater) return '';
    const command = uc.install;
    const langs = uc.languages || [];
    const names = `${langs.slice(0, 3).join(', ')}${langs.length > 3 ? '…' : ''}`;
    const remote = typeof api !== 'undefined' && api.platform === 'browser' ? ` <span class="muted">${t('project_architecture.lizard_on_engine')}</span>` : '';
    // no one-line command on the engine's machine (no Python and no package manager): its install prose instead
    const install = command
      ? `<button type="button" class="btn sm primary" data-run-command="${esc(command)}" data-confirmed data-testid="architecture-lizard-install">${t('project_architecture.lizard_install')}</button>`
      : (uc.install_hint_key ? `<span class="small muted" data-testid="architecture-lizard-hint">${esc(t(uc.install_hint_key))}</span>` : '');
    return `<div class="card row arch-lizard" role="group" aria-label="${esc(t('project_architecture.lizard_prompt_question'))}" data-testid="architecture-lizard-prompt">
      <span class="small arch-lizard-text">${esc(t('project_architecture.lizard_prompt_files', { count: uc.count, languages: names }))} <b>${t('project_architecture.lizard_prompt_question')}</b>${remote}</span>
      ${install}<button type="button" class="btn sm ghost" data-arch-lizard-later data-testid="architecture-lizard-later">${t('project_architecture.lizard_later')}</button><button type="button" class="btn sm ghost" data-arch-lizard-never data-testid="architecture-lizard-never">${t('project_architecture.lizard_never')}</button>
    </div>`;
  }

  // #202: the code files left without a measure, each with why (lizard missing or silent, or an HTML file's inline
  // scripts that failed to parse), folded under one line; shown whether or not the prompt is
  const UNMEASURED_SHOWN = 50;
  function unmeasuredListHtml(model) {
    const uc = model?.complexity?.unmeasured_code;
    const files = uc?.files || [];
    if (!files.length) return '';
    const label = files.some((f) => f.partial) ? 'project_architecture.unmeasured_files_incomplete' : 'project_architecture.unmeasured_files';
    const why = (f) => f.partial ? t('project_architecture.unmeasured_reason_partial') : t(!f.lizard ? 'project_architecture.unmeasured_reason_inline' : uc.lizard_installed ? 'project_architecture.unmeasured_reason_lizard' : 'project_architecture.unmeasured_reason_no_lizard');
    const rows = files.slice(0, UNMEASURED_SHOWN).map((f) => `<li data-testid="architecture-unmeasured-file"><code class="mono" title="${esc(f.file)}">${esc(f.file)}</code> <span class="small muted">${esc(why(f))}</span></li>`).join('');
    const more = files.length > UNMEASURED_SHOWN ? `<li class="small muted">…</li>` : '';
    return `<details class="card arch-unmeasured" data-testid="architecture-unmeasured">
      <summary><b>${esc(plural(files.length, label))}</b></summary>
      <ul class="small">${rows}${more}</ul>
    </details>`;
  }

  // #202: "Don't ask again", kept in this machine's settings (Settings › Execution turns it back on)
  async function neverAskLizard() {
    const c = cur;
    c.askLizard = false;
    render();
    try {
      const saved = await api.setSettings({ askInstallLizard: false });
      if (typeof state !== 'undefined' && saved) state.settings = saved;
    } catch (e) {
      c.error = errMsg(e);
      if (cur === c) render();
    }
  }

  // the git facts below the findings, folded under one line ("Git numbers" with the commits and files
  // counted); open when the owner opened it or a City card asked for a file's row
  function gitNumbersHtml(model) {
    const open = cur.gitOpen || !!cur.focusFile;
    const line = model ? `${plural(model.commits || 0, 'project_architecture.commits_count')} · ${plural((model.files || []).length, 'project_architecture.git_numbers_files')}` : '';
    return `<details class="card arch-git" data-testid="architecture-git-numbers"${open ? ' open' : ''}>
      <summary data-arch-git><b>${t('project_architecture.git_numbers')}</b> <span class="small muted">${esc(line)}</span></summary>
      ${factsHeadHtml()}${model ? factsHtml() : ''}
    </details>`;
  }

  function render() {
    if (!cur?.box) return;
    cur.box.innerHTML = `<div data-testid="project-health">${bodyHtml()}</div>`;
    if (cur.focusFile) cur.box.querySelector('.arch-focus')?.scrollIntoView?.({ block: 'center' });
  }

  const range = () => ({ since: cur.since ? `${cur.since}T00:00:00Z` : null, until: cur.until ? `${cur.until}T23:59:59Z` : null, includeMass: cur.includeMass });

  async function load(refresh = false) {
    const c = cur;
    if (!c) return;
    const seq = ++c.seq;
    Object.assign(c, { loading: true, loadError: null });
    render();
    const [facts, view, reports, estimate, settings] = await Promise.allSettled([
      api.architectureFacts(c.id, { ...range(), refresh }),
      api.architectureReport(c.id, { reportId: c.reportId }),
      api.listArchitectureReports(c.id),
      api.architectureEstimate(c.id),
      typeof api.getSettings === 'function' ? api.getSettings() : null,
    ]);
    if (cur !== c || seq !== c.seq) return;
    c.loading = false;
    const value = (r) => (r.status === 'fulfilled' ? r.value : null);
    // #202: the lizard prompt follows this machine's setting, read again with the facts
    const machine = value(settings) || (typeof state !== 'undefined' ? state.settings : null);
    c.askLizard = machine?.askInstallLizard !== false;
    c.facts = value(facts);
    if (!c.facts) c.loadError = facts.status === 'rejected' ? errMsg(facts.reason) : 'the service gave no answer';
    c.view = value(view);
    c.reports = value(reports) || [];
    c.estimate = value(estimate)?.estimate || null;
    render();
    window.PoQueue?.load(c.id); // #161: the issues waiting for the Product Owner (po-queue:changed draws again)
    // #202: facts measured again (lizard's install): the Code tab's city and facts follow without a restart
    if (refresh && c.facts) window.ProjectArchitecture?.remeasured?.(c.id);
  }

  // Create issue (and prioritize) for one finding; the finding then shows its issue (#730)
  async function createIssue(index, prioritize) {
    const c = cur;
    const reportId = c?.view?.report?.id;
    if (!reportId || c.creating) return;
    c.creating = true;
    render();
    try {
      const { filed } = await api.createFindingIssue(c.id, reportId, index, { prioritize });
      if (c.view.findings[index]) c.view.findings[index].filed = filed;
      const key = filed.queued ? 'project_architecture.issue_created_queued' : prioritize ? 'project_architecture.issue_created_prioritized' : 'project_architecture.issue_created';
      showToast(t(key, { issue: filed.issue, where: stageText(filed) }));
      if (filed.queued) window.PoQueue?.load(c.id);
    } catch (e) {
      c.error = errMsg(e);
    }
    c.creating = false;
    if (cur === c) render();
  }

  // "Create issues": the findings shown (the filter's) not filed yet, one after the other, not prioritized
  async function createAll() {
    const c = cur;
    const reportId = c?.view?.report?.id;
    if (!reportId || c.creating) return;
    const list = shownFindings().filter((f) => !f.filed);
    c.creating = true;
    render();
    let made = 0;
    for (const f of list) {
      try {
        const { filed } = await api.createFindingIssue(c.id, reportId, f.index, { prioritize: false });
        if (c.view.findings[f.index]) c.view.findings[f.index].filed = filed;
        made++;
      } catch (e) {
        c.error = errMsg(e);
        break;
      }
    }
    c.creating = false;
    showToast(plural(made, 'project_architecture.issues_created'));
    if (cur === c) render();
  }

  // the Oracle's report again (architecture:analyze, #137: the default branch fast-forwarded first), then the tab
  // read again with the facts computed again: "Run the report again" and Refresh alike
  async function rerun() {
    const c = cur;
    if (!c || c.rerunning) return;
    Object.assign(c, { rerunning: true, error: null, updated: null });
    render();
    try {
      const out = await api.analyzeArchitecture(c.id, { mock: !!(typeof state !== 'undefined' && state.simulationOnly) });
      c.updated = out?.updated || null;
      if (out?.refused) c.error = out.refused.text || null;
      c.reportId = null;
    } catch (e) {
      c.error = errMsg(e);
    }
    c.rerunning = false;
    if (cur === c) load(true);
  }

  // a filter button: "all" clears both, another toggles its own
  function setFilter(spec) {
    const [dim, key] = spec.split(':');
    if (key === 'all') cur.filter = { severity: null, status: null };
    else cur.filter[dim] = cur.filter[dim] === key ? null : key;
    render();
  }

  function toggleMore(key) {
    const set = cur.titlesOnly ? cur.expanded : cur.folded;
    if (!set.delete(key)) set.add(key);
    render();
  }

  // "Titles only" folds every finding's problem and proposal; again opens them all
  function toggleTitles() {
    cur.titlesOnly = !cur.titlesOnly;
    cur.expanded.clear();
    cur.folded.clear();
    render();
  }

  async function saveExclude() {
    const c = cur;
    const text = c.box.querySelector('[data-arch-exclude-text]')?.value || '';
    try {
      await api.setArchitectureExclude(c.id, text.split('\n').map((s) => s.trim()).filter(Boolean));
      c.editing = false;
      load(true);
    } catch (e) {
      c.error = errMsg(e);
      render();
    }
  }

  /** Marks `file`'s hotspot row on project `id`'s next show (the city's "Open in Facts"). */
  function focus(id, file) {
    pendingFocus = { id, file };
    if (cur?.id === id) cur.focusFile = file;
  }

  /** Draws the tab of project `id` into `box`: read on the first show of a project, kept until Refresh. */
  function show(id, box) {
    if (cur?.id !== id) {
      cur = { id, box, facts: null, view: null, reports: [], estimate: null, error: null, loadError: null, loading: false, reportId: null, since: '', until: '', includeMass: true, editing: false, seq: 0,
        filter: { severity: null, status: null }, expanded: new Set(), folded: new Set(), titlesOnly: false, gitOpen: false, caveats: false, creating: false, rerunning: false, focusFile: null, updated: null };
    }
    if (pendingFocus?.id === id) { cur.focusFile = pendingFocus.file; pendingFocus = null; }
    cur.box = box;
    cur.lizardLater = false; // #202: "Not now" lasts until the tab opens again
    // #202: back on the tab after Install, its terminal maybe still open: measure again (lizard may be there now)
    if (cur.lizardPending && !cur.loading) { cur.lizardPending = false; load(true); }
    else if (!cur.facts && !cur.loading && !cur.loadError) load();
    else render();
  }

  // #257: a finding's file in the shared file view (packages/ui-kit/file-view.js), read at the report's commit,
  // every range the finding names in that file marked, the finding's title, kind and severity beside the code;
  // a gone finding comes from the previous report: read at that report's commit (reportCommit)
  function openFile(index, gone, file) {
    const f = (gone ? cur.view?.gone : cur.view?.findings)?.[index];
    if (!f || !file) return;
    const ranges = (f.files || []).filter((x) => x.path === file && x.lines).map((x) => String(x.lines));
    FileView.open({
      projectId: cur.id,
      file,
      commit: (gone ? f.reportCommit : cur.view?.report?.head?.commit) || null,
      ranges,
      context: { title: f.title || '', kind: f.kind || '', severity: ArchitectureFactsView.severityLabel(f.severity), severityClass: severityClass(f.severity) },
    });
  }

  // a click → its action, or null
  function clickAction(e) {
    const create = e.target.closest('[data-arch-create]');
    if (create) return () => createIssue(+create.dataset.archCreate, create.dataset.prioritize !== undefined);
    if (e.target.closest('[data-arch-create-all]')) return createAll;
    if (e.target.closest('[data-arch-rerun]')) return rerun;
    const filter = e.target.closest('[data-arch-filter]');
    if (filter) return () => setFilter(filter.dataset.archFilter);
    const more = e.target.closest('[data-arch-more]');
    if (more) return () => toggleMore(more.dataset.archMore);
    const file = e.target.closest('[data-arch-file]');
    if (file) return () => openFile(+file.dataset.archFile, file.dataset.archGone === '1', file.dataset.path);
    if (e.target.closest('[data-arch-titles]')) return toggleTitles;
    // the git numbers' summary: the browser folds it, the next draw keeps the owner's choice
    if (e.target.closest('[data-arch-git]')) {
      return () => {
        cur.gitOpen = !e.target.closest('details')?.open;
        if (!cur.gitOpen) cur.focusFile = null;
      };
    }
    if (e.target.closest('[data-arch-caveats]')) return () => { cur.caveats = !cur.caveats; render(); };
    if (e.target.closest('[data-arch-refresh]')) return rerun; // #137: Refresh runs the report again
    if (e.target.closest('[data-arch-exclude-edit]')) return () => { cur.editing = true; render(); };
    if (e.target.closest('[data-arch-exclude-cancel]')) return () => { cur.editing = false; render(); };
    if (e.target.closest('[data-arch-exclude-save]')) return saveExclude;
    // #202: the lizard prompt (its Install is command-hint.js's data-run-command click)
    if (e.target.closest('[data-arch-lizard-later]')) return () => { cur.lizardLater = true; render(); };
    if (e.target.closest('[data-arch-lizard-never]')) return neverAskLizard;
    return null;
  }

  /** A click inside the tab; true when it was the tab's. */
  function onClick(e) {
    if (!cur?.box?.contains(e.target)) return false;
    const action = clickAction(e);
    if (!action) return false;
    action();
    return true;
  }

  /** A change of the range, the mass toggle or the report picker; true when it was the tab's. */
  function onChange(e) {
    if (!cur?.box?.contains(e.target)) return false;
    const el = e.target;
    if (el.matches('[data-arch-since]')) cur.since = el.value;
    else if (el.matches('[data-arch-until]')) cur.until = el.value;
    else if (el.matches('[data-arch-mass]')) cur.includeMass = el.checked;
    else if (el.matches('[data-arch-report]')) {
      cur.reportId = el.value || null;
      cur.expanded.clear();
      cur.folded.clear();
    }
    else return false;
    load();
    return true;
  }

  // #202: lizard's install terminal ended: the facts are measured again (lizard found without a restart)
  if (typeof onSuggestedCommandExit === 'function') {
    onSuggestedCommandExit(({ command }) => {
      const c = cur?.facts?.model?.complexity;
      if (cur?.box && command && (command === c?.unmeasured_code?.install || command === c?.install)) { cur.lizardPending = false; load(true); }
    });
  }
  // #202: Install was clicked (command-hint.js runs it): the next show of the tab measures again, since the
  // command terminal's shell may stay open long after pip ends
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', (e) => {
      if (!cur || !e.target?.closest?.('[data-testid="architecture-lizard-install"]')) return;
      cur.lizardPending = true;
      window.ProjectArchitecture?.remeasured?.(cur.id, { pending: true }); // the Code tab measures again on its next show too
    }, true);
    // #161: the Product Owner's queue was read again (or is being planned): the box and the rows follow
    document.addEventListener('po-queue:changed', (e) => {
      if (cur?.box && e.detail?.projectId === cur.id && cur.view?.report && !cur.creating) render();
    });
  }

  window.ProjectHealth = {
    estimateAmount, // #161: po-queue.js shows the Product Owner's estimate the same way
    focus,
    languagesHtml, // #781: the wizard's review draws the same bar
    onChange,
    onClick,
    show,
  };
})();
