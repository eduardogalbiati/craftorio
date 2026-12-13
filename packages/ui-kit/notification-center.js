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

// Oracle answers use the conversation's read cursor, separate from the notification bell.
// Newest first. Retire alerts only for the same run, keeping the full record in history.
function oracleUpdates(messages) {
  const ended = new Set();
  return messages.filter(m => {
    const text = m.text || '';
    const ids = m.runIds?.length ? m.runIds : text.match(/\b\d{8}-\d{6}-[a-f0-9]{8}\b/gi) || [];
    const run = m.runId || (ids.length === 1 && ids[0]);
    const correction = /alert/i.test(text) && /já não vale|não vale mais|chegou atrasad|no longer applies|arrived late|já terminou|already finished/i.test(text);
    const finished = m.kind === 'notice' && (m.issueKey || /^(success|finished|failed|cancelled|canceled)$/.test(m.status));
    if (run && (correction || finished)) ended.add(run);
    if (correction) return false;
    const alert = m.status === 'interrupted' || m.status === 'stuck' || /\b(alerta|alert|travad[ao]|stuck)\b/i.test(text);
    return finished || !alert || !ended.has(run);
  });
}

function oraclePreview(m, body) {
  const clean = body.replace(/[*\x60]/g, '').trim();
  const legacy = clean.match(/^(?:Execução|Run) \S+ (?:de|for) (#\d+) ([^:\n]+):\s*/i);
  const key = String(m.issueKey || legacy?.[1] || '').replace(/^(\d+)$/, '#$1');
  const name = m.issueTitle || legacy?.[2] || m.action?.title;
  const first = clean.split('\n')[0];
  const title = [key, name].filter(Boolean).join(' – ') || first.replace(/^[# >-]+/, '') || t('nav.oracle_label');
  const result = legacy ? clean.slice(legacy[0].length) : key || name ? clean : clean.slice(first.length);
  return { title, result: result.trim().replace(/\s+/g, ' ') };
}

function mountSidebarOracle() {
  const sidebar = document.querySelector('nav.sidebar');
  if (!sidebar || !window.OracleChat || !window.Robots) return;
  const icon = window.Icons.icon;
  const node = document.createElement('div');
  node.className = 'nav-oracle-hub';
  node.innerHTML = `
    <button class="nav-oracle-trigger" type="button" data-testid="sidebar-oracle" aria-haspopup="dialog" aria-expanded="false" aria-controls="nav-oracle-panel">
      <span class="nav-oracle-avatar" aria-hidden="true">${window.Robots.svg('oracle', 'idle', { visor: true })}</span>
      <span data-i18n="nav.oracle_label">${t('nav.oracle_label')}</span>
      <span class="nav-oracle-total">0</span>${icon('chevron-right')}
    </button>
    <section id="nav-oracle-panel" class="nav-oracle-panel" role="dialog" aria-labelledby="nav-oracle-title" hidden>
      <div class="nav-oracle-titlebar"><strong id="nav-oracle-title" data-i18n="nav.oracle_news">${t('nav.oracle_news')}</strong>
        <button type="button" data-testid="sidebar-oracle-history"></button>
        <button type="button" data-testid="sidebar-oracle-close" aria-label="${t('common.close')}">${icon('close')}</button>
      </div>
      <div class="nav-oracle-feed"></div>
      <button type="button" data-testid="sidebar-oracle-more" data-i18n="nav.oracle_more" hidden>${t('nav.oracle_more')}</button>
      <div class="nav-oracle-actions">
        <button type="button" data-testid="sidebar-oracle-read" data-i18n="shell.mark_all_read">${t('shell.mark_all_read')}</button>
        <button type="button" data-testid="sidebar-oracle-chat"><span data-i18n="nav.oracle_chat">${t('nav.oracle_chat')}</span>${icon('arrow-right')}</button>
      </div>
    </section>`;
  sidebar.appendChild(node);
  const trigger = node.querySelector('.nav-oracle-trigger');
  const panel = node.querySelector('.nav-oracle-panel');
  const count = node.querySelector('.nav-oracle-total');
  const feed = node.querySelector('.nav-oracle-feed');
  const mark = node.querySelector('[data-testid="sidebar-oracle-read"]');
  let newest = null;
  let previous;
  const toggle = node.querySelector('[data-testid="sidebar-oracle-history"]');
  const more = node.querySelector('[data-testid="sidebar-oracle-more"]');
  let history = false;
  let limit = 30;
  let visitKey;
  let lastVisit;
  function switchList(toHistory) {
    history = toHistory;
    limit = 30;
    previous = null;
    feed.scrollTop = 0;
    const title = node.querySelector('#nav-oracle-title');
    title.dataset.i18n = history ? 'nav.oracle_archive' : 'nav.oracle_news';
    title.textContent = t(title.dataset.i18n);
    toggle.dataset.i18n = history ? 'nav.oracle_back' : 'nav.oracle_history';
    toggle.textContent = t(toggle.dataset.i18n);
    paint();
  }
  toggle.onclick = () => switchList(!history);
  more.onclick = () => {
    const start = feed.children.length;
    limit += 30;
    paint();
    feed.children[start]?.querySelector('summary')?.focus({ preventScroll: true });
  };
  function paint(event) {
    const { messages, unread, unavailable } = window.OracleChat.sidebarAnswers(!panel.hidden, event?.detail);
    count.textContent = unread > 99 ? '99+' : String(unread);
    mark.hidden = !unread;
    if (panel.hidden) return;
    const key = [limit, unread, unavailable, messages.length, messages[0]?.id, messages[0]?.ts].join('|');
    if (key === previous) return;
    previous = key;
    newest = messages[0]?.ts;
    const pending = messages.slice(0, unread);
    const boundary = pending.findIndex(m => String(m.id || m.ts) === lastVisit);
    const items = history ? messages : oracleUpdates(boundary < 0 ? pending : pending.slice(0, boundary));
    if (!history && newest && !unavailable) {
      try { localStorage.setItem(visitKey, String(messages[0].id || newest)); } catch { /* Storage disabled. */ }
    }
    more.hidden = !history || items.length <= limit;
    const expanded = feed.querySelector('details[open]')?.dataset.id;
    const focused = feed.contains(document.activeElement) && document.activeElement.closest('details')?.dataset.id;
    const scroll = feed.scrollTop;
    feed.innerHTML = (history ? items.slice(0, limit) : items).map((m, index) => {
      const id = String(m.id || m.ts);
      const body = String(m.text || m.action?.change || '').trim();
      const { title, result } = oraclePreview(m, body);
      const glyph = m.action ? 'flow' : m.wake ? 'circle-check' : 'chat';
      const detail = result && result !== title ? `<small>${esc(result)}</small>` : '';
      const unreadMark = index < unread ? `<i class="nav-oracle-dot" aria-label="${t('nav.oracle_unread')}"></i>` : '';
      return `<details data-id="${esc(id)}"${id === expanded ? ' open' : ''}>
        <summary data-testid="sidebar-oracle-item">${icon(glyph)}
          <span><b>${esc(title)}</b>${detail}<small>${esc(ncAgo(m.ts))}</small></span>${unreadMark}
        </summary><p>${esc(body || title)}</p></details>`;
    }).join('') || `<p class="nav-oracle-empty">${t(unavailable ? 'nav.oracle_unavailable' : history ? 'nav.oracle_empty' : 'nav.oracle_no_news')}</p>`;
    if (focused) [...feed.children].find(el => el.dataset.id === focused)?.querySelector('summary')?.focus({ preventScroll: true });
    feed.scrollTop = scroll;
  }
  function show(open, restore = false) {
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      visitKey = 'craftorio.oracle.visit:' + (state.ws?.projects || location.origin);
      try { lastVisit = localStorage.getItem(visitKey); } catch { lastVisit = null; }
      switchList(false);
      panel.querySelector('[data-testid="sidebar-oracle-close"]').focus({ preventScroll: true });
    } else if (restore) trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => show(panel.hidden);
  node.querySelector('[data-testid="sidebar-oracle-close"]').onclick = () => show(false, true);
  node.querySelector('[data-testid="sidebar-oracle-chat"]').onclick = () => { show(false, true); window.OracleChat.open(); };
  mark.onclick = async () => {
    mark.disabled = true;
    try { await window.OracleChat.markAnswersRead(newest); }
    catch (e) { showToast(t('nav.oracle_label'), e.message); }
    finally { mark.disabled = false; }
  };
  feed.addEventListener('toggle', e => {
    if (!e.target.open) return;
    for (const other of feed.querySelectorAll('details[open]')) if (other !== e.target) other.open = false;
  }, true);
  node.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !panel.hidden) { e.stopPropagation(); show(false, true); }
  });
  const outside = e => { if (!panel.hidden && !node.contains(e.target)) show(false); };
  document.addEventListener('click', outside, true);
  document.addEventListener('focusin', outside);
  window.addEventListener('nav-oracle-refresh', paint);
  paint();
}
document.addEventListener('DOMContentLoaded', mountSidebarOracle, { once: true });
