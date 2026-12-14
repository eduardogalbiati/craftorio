// @ts-check
// Backlog › Roadmap: what the check after a merge found (#640), used by backlog-roadmap.js. itemHtml: on a planned
// item's row, the files that moved since its issue was written (`item.fileMap.changes`, the old path and the new
// ones; the issue's own text is never rewritten) and the ones to review (`item.fileMap.review`: split or gone, the
// item does not start beside another until its list is worked out again); #698 an item that names no file
// (`item.fileMap.question`): "No files named" until the Product Owner answers, then the files it named. orderHtml: under the stages, the order
// built again from the map (`roadmap.fileOrder`: who waits for whom and why, what changed since the last time, where
// the order set by hand clashes with a dependency) and the free lane (`roadmap.freeLane`: small or technical-debt
// issues that meet nothing at work, or why the lane stays empty). Each part is drawn only with something to say.
// Uses app.js globals (esc, t). The engine side: domains/roadmap/roadmap-files.js and roadmap-schedule.js.
(() => {
  const code = (p) => `<code>${esc(p)}</code>`;
  const issue = (n) => `#${esc(n)}`;

  function changeHtml(c) {
    const to = (c.to || []).length ? c.to.map(code).join(', ') : `<span class="muted">${esc(t('backlog_roadmap.files.gone'))}</span>`;
    return `<li>${code(c.from)} → ${to}</li>`;
  }

  function itemHtml(x) {
    const detail = refreshHtml(x);
    const map = x?.fileMap;
    if (!map) return detail;
    const changes = (map.changes || []).filter((c) => (c.to || []).length);
    const moved = changes.length ? `<div class="small muted rm-files" data-testid="roadmap-item-files-changed" title="${esc(t('backlog_roadmap.files.changed_hint'))}">
      <span>${esc(t('backlog_roadmap.files.changed'))}</span><ul class="rm-files-list">${changes.map(changeHtml).join('')}</ul></div>` : '';
    const review = (map.review || []).length ? `<div class="small warn-text rm-files" data-testid="roadmap-item-files-review" title="${esc(t('backlog_roadmap.files.review_hint'))}">
      <span class="badge warn">${esc(t('backlog_roadmap.files.review'))}</span> ${map.review.map(code).join(', ')}</div>` : '';
    return detail + moved + review + questionHtml(map.question);
  }

  function refreshHtml(x) {
    const r = x?.issueRefresh;
    const tagged = (x?.issues || [x]).some(i => i?.labels?.some(l => (l.name || l) === 'refine-on-pull'));
    const hint = (key) => `<span class="badge">${esc(t('backlog_roadmap.refresh.' + key))}</span>`;
    if (r?.state === 'refreshing') return hint('busy');
    if (!['failed', 'question'].includes(r?.state)) return tagged ? hint('needed') : '';
    const btn = (action) => `<button type="button" class="btn sm" data-testid="rm-refresh-${action}" data-rm-refresh="${action}" data-item="${esc(x.id)}">${esc(t('backlog_roadmap.refresh.' + action))}</button>`;
    const content = r.state === 'failed'
      ? esc(r.error) + ' ' + btn('retry') + ' ' + btn('as_is')
      : `<b>${esc(r.question)}</b> <p>${esc(t('backlog_roadmap.refresh.suggestion'))} ${esc(r.recommendation)}</p>
        <input data-testid="rm-refresh-choice" aria-label="${esc(r.question)}" maxlength="4000"> ${btn('answer')}`;
    return `<div class="rm-files small" data-rm-refresh-gate>${content}</div>`;
  }

  // #698: an item that names no file: the Product Owner's one question ("Which files will this change?") and its answer
  function questionHtml(q) {
    if (!q) return '';
    const answer = Array.isArray(q.answer) ? q.answer : null;
    const key = !answer ? 'backlog_roadmap.files.no_files' : answer.length ? 'backlog_roadmap.files.answered' : 'backlog_roadmap.files.no_answer';
    return `<div class="small muted rm-files" data-testid="roadmap-item-files-question" title="${esc(t('backlog_roadmap.files.question_hint', { question: q.text || '' }))}">
      <span class="badge">${esc(t(key))}</span> ${(answer || []).map(code).join(', ')}</div>`;
  }

  const waitLine = (w) => `<li data-testid="roadmap-order-wait">${esc(t('backlog_roadmap.order.waits_for', { number: issue(w.number), waitsFor: issue(w.waitsFor) }))} <span class="muted">${esc(w.reason || '')}</span></li>`;
  const changeLine = (c) => `<li data-testid="roadmap-order-change"><span class="badge">${esc(t(c.change === 'removed' ? 'backlog_roadmap.order.no_longer_waits' : 'backlog_roadmap.order.now_waits'))}</span> ${issue(c.number)} → ${issue(c.waitsFor)} <span class="muted">${esc(c.reason || '')}</span></li>`;
  const clashLine = (c) => `<li data-testid="roadmap-order-clash" class="warn-text"><span class="badge warn">${esc(t('backlog_roadmap.order.clash'))}</span> ${issue(c.number)} → ${issue(c.waitsFor)} <span class="muted">${esc(c.reason || '')}</span></li>`;

  function fileOrderHtml(o) {
    const waits = o?.waits || [], changes = o?.changes || [], clashes = o?.clashes || [];
    if (!waits.length && !changes.length && !clashes.length) return '';
    return `<section class="rm-order small" data-testid="roadmap-order" aria-label="${esc(t('backlog_roadmap.order.title'))}">
      <div class="rm-order-title">${esc(t('backlog_roadmap.order.title'))}</div>
      <ul class="rm-files-list">${clashes.map(clashLine).join('')}${changes.map(changeLine).join('')}${waits.map(waitLine).join('')}</ul></section>`;
  }

  function freeLaneHtml(lane) {
    if (!lane) return '';
    const offers = (lane.offers || []).map((o) => `<li data-testid="roadmap-free-lane-offer" title="${esc((o.files || []).join('\n'))}">${issue(o.number)} ${esc(o.title || '')}</li>`).join('');
    const body = offers ? `<ul class="rm-files-list">${offers}</ul>` : `<div class="muted" data-testid="roadmap-free-lane-why">${esc(lane.why || '')}</div>`;
    return `<section class="rm-order small" data-testid="roadmap-free-lane" aria-label="${esc(t('backlog_roadmap.free_lane.title'))}">
      <div class="rm-order-title" title="${esc(t('backlog_roadmap.free_lane.hint'))}">${esc(t('backlog_roadmap.free_lane.title'))}</div>${body}</section>`;
  }

  const orderHtml = (r) => (r ? fileOrderHtml(r.fileOrder) + freeLaneHtml(r.freeLane) : '');

  async function refreshClick({ ctx }, el) {
    const field = el.closest('[data-rm-refresh-gate]')?.querySelector('input');
    if (field && !field.value.trim()) return field.focus({ preventScroll: true });
    const args = field ? [false, false, field.value.trim()] : [];
    ctx.setData(await api.roadmapItem(ctx.projectId, el.dataset.item, 'refresh_' + el.dataset.rmRefresh, ...args));
  }
  window.RoadmapFiles = { itemHtml, orderHtml, refreshClick };
})();
