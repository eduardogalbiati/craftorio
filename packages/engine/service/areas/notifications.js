// Service area: desktop notifications and the notification center (packages/engine/domains/workspace/notifications.js). Every
// notice is a row of the index's notification center (whatever the settings say about showing it
// on the desktop) and is emitted on 'notify' when the settings and what the window shows
// (uiContext: { focused, runId, terminalId, poProjectId, docRunId }, reported by the UI) let it through.
// #741: leaving a document (docRunId) whose interview waits for answers sends one nudge that opens the document.
// #417: the center keeps one item per run: its lifecycle notices (started, waiting, succeeded, failed,
// cancelled, interrupted) update that item in place; the other run notices (memory, fallback, stray, a
// chain's) stay rows of their own. The desktop notices are unchanged: each one is still shown.

const workspace = require('../../domains/workspace/workspace');
const notifier = require('../../domains/workspace/notifications');

module.exports = (ctx) => {
  let uiContext = notifier.normalizeContext(null);

  // `extra`: { projectId, issue } of its run. The desktop notice carries the row's id in its
  // target, so a click on it marks it read.
  function notify(notice, extra = {}) {
    if (!notice) return;
    let settings = {};
    try { if (ctx.ws) settings = workspace.readSettings(ctx.ws); } catch { /* defaults */ }
    let shown = notice;
    const { store } = ctx;
    if (store) {
      try {
        // #417: a run's lifecycle notice (started, waiting, its end) updates the run's one item in place
        const row = store.putRunNotification({
          type: `${notice.kind}.${notice.event}`, kind: notice.kind, runId: notice.target?.runId || null,
          projectId: extra.projectId || null, issue: extra.issue || null, title: notice.title, body: notice.body, target: notice.target || null,
        }, notifier.isRunLifecycle(notice) ? notifier.RUN_LIFECYCLE_TYPES : []);
        store.pruneNotifications(settings.notificationRetentionDays ?? workspace.DEFAULT_SETTINGS.notificationRetentionDays);
        shown = { ...notice, target: { ...notice.target, notificationId: row.id } };
        ctx.events.emit('notifications:changed', { unread: store.unreadCount(), latest: row });
      } catch (e) { console.error('notification center:', e.message); }
    }
    if (notifier.shouldNotify(notice, { settings, context: uiContext })) ctx.events.emit('notify', shown);
  }

  // #741: the interview gates already nudged ("<runId>:<approval_id>"): one nudge per open interview
  const nudged = new Set();
  // #741: the person left the document of a write-doc run (docRunId gone) while its interview waits for answers:
  // one notice that opens the document. The runs area is composed after this one: read at the call, never at load.
  function leftDocument(prev, next) {
    if (!prev.docRunId || prev.docRunId === next.docRunId) return;
    const run = ctx.active?.get(prev.docRunId);
    nudgeAnswers(run, run?.pendingGates?.()?.find((g) => g.step_id === 'interview_answers'));
  }
  // the one nudge of an open interview gate, in its run's project
  function nudgeAnswers(run, gate) {
    if (!gate || nudged.has(`${run.runId}:${gate.approval_id}`)) return;
    nudged.add(`${run.runId}:${gate.approval_id}`);
    const { item, document, title } = run.inputs || {};
    notify(notifier.docAnswersNotice({ runId: run.runId, projectId: run.projectId, item, document, title }), { projectId: run.projectId || null });
  }

  return {
    // #741: a document run's interview gate opened (in place of the run's 'waiting' notice): the nudge now when its
    // document is not on screen (another one, or the window without focus: minimized, behind), else when the person
    // leaves it (leftDocument)
    documentWaits: (run, gate) => { if (!uiContext.focused || uiContext.docRunId !== run?.runId) nudgeAnswers(run, gate); },
    notify,
    setUiContext: (c) => {
      const prev = uiContext;
      uiContext = notifier.normalizeContext(c);
      try { leftDocument(prev, uiContext); } catch (e) { console.error('document nudge:', e.message); }
    },
  };
};
