// @ts-check
/* global api, $, esc, errMsg, t */
// #652 Documents screen (views/docs/docs.js): the same `##` section of a document changed here and on the remote
// (docs:conflicts, packages/engine/engine/docs-publish.js). show() draws, over the open document (#docs-conflict-box),
// one section at a time ("1 of N"): "Your version" and "<name>'s version, published <n> min ago" side by side, why it
// reaches the person (a product decision two people answered in different ways) and three answers, delegated from
// #docs-conflict: Keep mine, Keep theirs, Join both (one text with both ideas, shown for approval first, then
// docs:resolve-conflict with `join` and the text). Nothing is overwritten or forced: leaving the screen keeps both
// versions until it is answered. Browser: window.DocsConflict.
(() => {
  const g = /** @type {Record<string, any>} */ (/** @type {unknown} */ (globalThis)); // the page's window
  /** @typedef {{ item: string, doc: string, section: string, mine?: { text?: string }, theirs?: { text?: string, author?: string, at?: string } }} Conflict */
  // list: the conflicts of the open document; at: the one shown; joining: the joined text waiting for approval
  /** @type {{ projectId: string, item: string, doc: string, list: Conflict[], at: number, joining: string | null, busy: boolean, error: string, done: () => any }} */
  const conflict = { projectId: '', item: '', doc: '', list: [], at: 0, joining: null, busy: false, error: '', done: () => {} };

  const minutesAgo = (at) => Math.max(0, Math.floor((Date.now() - Date.parse(at || '')) / 60e3) || 0);
  // a section's text without its `##` heading line (the join keeps one heading)
  const body = (text) => String(text || '').replace(/^##[^\n]*\n+/, '').trim();
  const joined = (c) => `${String(c.mine?.text || '').trim()}\n\n${body(c.theirs?.text)}\n`;

  const versionHtml = (version, label, text) => `
    <div class="docs-conflict-version" data-testid="docs-conflict-version" data-version="${version}">
      <h4 class="docs-conflict-label">${esc(label)}</h4>
      <pre class="docs-conflict-text">${esc(text || '')}</pre>
    </div>`;

  const button = (choice, label, primary = false) => `<button type="button" class="btn sm${primary ? ' primary' : ''}" data-testid="docs-conflict-${choice}" data-docs-conflict="${choice}"${conflict.busy ? ' disabled' : ''}>${esc(label)}</button>`;

  function html() {
    const c = conflict.list[conflict.at];
    if (!c) return '';
    const answers = conflict.joining == null
      ? `<div class="docs-conflict-versions">
          ${versionHtml('mine', t('docs.conflict_yours'), c.mine?.text)}
          ${versionHtml('theirs', t('docs.conflict_theirs', { name: c.theirs?.author || '', n: minutesAgo(c.theirs?.at) }), c.theirs?.text)}
        </div>
        <div class="row docs-conflict-actions">${button('mine', t('docs.conflict_keep_mine'))}${button('theirs', t('docs.conflict_keep_theirs'))}${button('join', t('docs.conflict_join'), true)}</div>`
      : `<label class="docs-conflict-join"><span class="muted small">${esc(t('docs.conflict_join_help'))}</span>
          <textarea id="docs-conflict-join-text" data-testid="docs-conflict-join-text" rows="10">${esc(conflict.joining)}</textarea></label>
        <div class="row docs-conflict-actions">${button('back', t('common.cancel'))}${button('approve-join', t('docs.conflict_approve_join'), true)}</div>`;
    return `
      <section id="docs-conflict" class="docs-conflict" data-testid="docs-conflict" data-section="${esc(c.section)}" aria-label="${esc(t('docs.conflict_title', { section: c.section }))}">
        <div class="docs-conflict-head">
          <b>${esc(t('docs.conflict_title', { section: c.section }))}</b>
          <span class="badge muted" data-testid="docs-conflict-count">${esc(t('docs.conflict_count', { n: conflict.at + 1, total: conflict.list.length }))}</span>
        </div>
        <p class="muted small" data-testid="docs-conflict-why">${esc(t('docs.conflict_why'))}</p>
        ${answers}
        ${conflict.error ? `<p class="error small" role="alert">${esc(conflict.error)}</p>` : ''}
      </section>`;
  }

  function render() {
    const box = $('#docs-conflict-box');
    if (!box) return;
    box.innerHTML = html();
    box.hidden = !conflict.list.length;
    const section = $('#docs-conflict');
    if (section && conflict.list.length) section.onclick = onClick;
  }

  // one answer: the remote's copy gets it, the next conflict shows (none left: done(), the document read again)
  async function answer(choice, text) {
    const c = conflict.list[conflict.at];
    if (!c || conflict.busy) return;
    conflict.busy = true; conflict.error = '';
    render();
    try {
      await api.resolveDocConflict(conflict.projectId, c.item, c.doc, c.section, choice, ...(text == null ? [] : [text]));
      conflict.list.splice(conflict.at, 1);
      conflict.at = Math.min(conflict.at, Math.max(0, conflict.list.length - 1));
      conflict.joining = null;
    } catch (e) { conflict.error = errMsg(e); }
    conflict.busy = false;
    render();
    if (!conflict.list.length) await conflict.done();
  }

  function onClick(e) {
    const b = e.target.closest?.('[data-docs-conflict]');
    const choice = b?.dataset?.docsConflict;
    if (!choice || b.disabled || conflict.busy) return undefined;
    e.stopPropagation?.();
    const c = conflict.list[conflict.at];
    if (choice === 'join') { conflict.joining = joined(c); render(); return undefined; }
    if (choice === 'back') { conflict.joining = null; render(); return undefined; }
    if (choice === 'approve-join') return answer('join', $('#docs-conflict-join-text')?.value || conflict.joining);
    return answer(choice);
  }

  // the open document's conflicts drawn (or the box emptied) → how many wait; `done` once every one is answered
  async function show(projectId, item, doc, { done = () => {} } = {}) {
    const list = await Promise.resolve(api.listDocConflicts?.(projectId)).catch(() => []);
    Object.assign(conflict, { projectId, item, doc, list: (list || []).filter((c) => c.item === item && c.doc === doc), at: 0, joining: null, busy: false, error: '', done });
    render();
    return conflict.list.length;
  }

  // the document left: the box emptied (both versions stay on disk until answered)
  function clear() { conflict.list = []; conflict.joining = null; render(); }

  g.DocsConflict = {
    clear,
    show,
  };
})();
