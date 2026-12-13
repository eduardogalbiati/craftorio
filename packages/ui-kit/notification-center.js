/* global api */
// Notification center (#76): the bell in the header (#254, top right) with the unread count, and a panel with the
// history of notifications kept in the workspace index (packages/engine/domains/workspace/store.js; run started/finished/failed,
// gates waiting or interrupted, CLI sessions waiting, push merge conflicts...). A click on one marks
// it read and opens its run, terminal or project Backlog; "Mark all read" clears the count. The count
// follows 'notifications:changed', pushed by the service, and a desktop notification's click marks
// its row read too. openNotificationTarget, where a notification leads, lives here (app.js's desktop click
// calls it too). Uses app.js globals ($, esc, showRun, showView).
// #417: one item per run (the engine updates it with the run's final state); each item shows its issue's key as
// the Backlog does (L-1, notification-issue-key) and where a click leads (notification-destination).
// #776: a notice with its catalog keys (target.text) is said in the interface language (noticeText).

const notificationCenter = { open: false, unread: 0 };

// kept for the screens that call it (Inbox, Discovery): the rule is app.js's fmtRelative
const ncAgo = (iso) => fmtRelative(iso);

function renderNotificationCount(unread) {
  notificationCenter.unread = unread || 0;
  const badge = $('#nav-notifications-count');
  badge.textContent = notificationCenter.unread > 99 ? '99+' : String(notificationCenter.unread);
  badge.classList.toggle('hidden', !notificationCenter.unread);
  $('#nav-notifications').title = notificationCenter.unread ? t('notification_center.unread_notifications', { count: notificationCenter.unread }) : t('notification_center.notifications');
  // #622 the bar's Notices button carries the same count
  const rail = document.getElementById('rail-notices-count');
  if (rail) { rail.textContent = badge.textContent; rail.classList.toggle('hidden', !notificationCenter.unread); }
}

// #776: a notice that carries its catalog keys (target.text, notifications.js) is said in the interface language of now,
// whatever the engine's language was when it was written; another one as it was written
function noticeText(n, part) {
  const k = n?.target?.text?.[part];
  if (!k?.key) return n?.[part] || '';
  const said = t(k.key, k.params || {});
  return said === k.key ? n[part] || '' : said;
}

async function renderNotificationPanel() {
  const list = $('#nc-list');
  try {
    const { items, unread } = await api.listNotifications(100);
    renderNotificationCount(unread);
    list.innerHTML = items.length ? items.map((n) => `
      <button type="button" class="nc-item${n.readAt ? '' : ' unread'}" data-id="${n.id}" data-testid="notification-item">
        <span class="nc-dot" aria-hidden="true"></span>
        <span class="nc-text">
          <b>${esc(noticeText(n, 'title'))}</b>
          ${n.body ? `<span class="nc-body">${esc(noticeText(n, 'body'))}</span>` : ''}
          <span class="nc-meta muted small">${n.issue ? `<span class="nc-key" data-testid="notification-issue-key">${esc(n.issue)}</span> · ` : ''}${esc(ncAgo(n.createdAt))}${notificationDestination(n.target) ? ` · <span class="nc-dest" data-testid="notification-destination">${esc(notificationDestination(n.target))}</span>` : ''}</span>
        </span>
      </button>`).join('') : `<p class="muted small nc-empty">${t('notification_center.no_notifications_yet')}</p>`;
    const byId = new Map(items.map((n) => [String(n.id), n]));
    list.querySelectorAll('.nc-item').forEach((b) => (b.onclick = () => openNotification(byId.get(b.dataset.id))));
  } catch (e) {
    list.innerHTML = `<p class="error small nc-empty">${esc(e?.message || String(e))}</p>`;
  }
}

// Where a notification leads (desktop click, wired by app.js's initNotifications, or this center): its
// terminal, the project's Backlog (a push conflict; with the Product Owner's drawer open for its answer,
// #149), or its run; an Oracle's action under Night watch (#123) opens the Oracle. Moved from app.js (#443).
function openNotificationTarget(t) {
  if (t.terminalId) { window.SessionsView?.focusTerminal(t.terminalId); return; }
  if (t.openOracle) { window.OracleChat?.open(); return; }
  // a Night watch's morning summary (#172)
  if (t.view === 'nightwatch') { showView('nightwatch'); return; }
  // (a roadmap's notice opens the Roadmap screen, #254)
  if (t.view === 'backlog' || t.view === 'roadmap') {
    window.BacklogActions?.focusProject(t.projectId);
    showView(t.view);
    if (t.openPO) window.BacklogPO?.open();
    return;
  }
  // #741 a document's reminder opens the document on the Documents screen, not its run
  if (t.view === 'docs' && window.DocsActions) return window.DocsActions.openDoc(t.item, t.document, { runId: t.runId, projectId: t.projectId || null });
  if (t.runId) showRun(t.runId, { workflow: t.workflow });
}

// #417: where a notification leads, in words ("Open run", "Open Roadmap"), shown on its item: the same
// rules, in the same order, as openNotificationTarget; '' when it leads nowhere
function notificationDestination(target) {
  const tg = target || {};
  if (tg.terminalId) return t('notification_center.open_session');
  if (tg.openOracle) return t('notification_center.open_oracle');
  if (tg.view === 'nightwatch') return t('notification_center.open_night_watch');
  if (tg.view === 'roadmap') return t('notification_center.open_roadmap');
  if (tg.view === 'backlog') return t(tg.openPO ? 'notification_center.open_product_owner' : 'notification_center.open_backlog');
  if (tg.view === 'docs') return t('notification_center.open_document');
  if (tg.runId) return t('notification_center.open_run');
  return '';
}

async function openNotification(n) {
  if (!n) return;
  toggleNotificationCenter(false);
  if (!n.readAt) api.markNotificationsRead([n.id]).then((r) => renderNotificationCount(r.unread)).catch(() => {});
  openNotificationTarget(n.target || {});
}

function toggleNotificationCenter(open = !notificationCenter.open) {
  notificationCenter.open = open;
  $('#notification-center').classList.toggle('hidden', !open);
  $('#nav-notifications').setAttribute('aria-expanded', String(open));
  if (open) renderNotificationPanel();
}

function initNotificationCenter() {
  $('#nav-notifications').onclick = (e) => { e.stopPropagation(); toggleNotificationCenter(); };
  $('#nc-read-all').onclick = async () => {
    const r = await api.markNotificationsRead([]);
    renderNotificationCount(r.unread);
    if (notificationCenter.open) renderNotificationPanel();
  };
  $('#nc-close').onclick = () => toggleNotificationCenter(false);
  document.addEventListener('click', (e) => {
    if (notificationCenter.open && !e.target.closest('#notification-center')) toggleNotificationCenter(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && notificationCenter.open) toggleNotificationCenter(false); });
  api.onNotificationsChange?.(({ unread }) => {
    renderNotificationCount(unread);
    if (notificationCenter.open) renderNotificationPanel();
  });
  // a desktop notification's click opens its run (app.js) and marks its row read here
  api.onNotificationClick?.((target) => {
    if (target?.notificationId) api.markNotificationsRead([target.notificationId]).then((r) => renderNotificationCount(r.unread)).catch(() => {});
  });
  api.listNotifications(1).then((r) => renderNotificationCount(r.unread)).catch(() => {});
}

initNotificationCenter();
// #389: the shared dialog (dialog.js, a lower layer) closes this panel when a dialog opens
Actions.register('toggleNotificationCenter', toggleNotificationCenter);
