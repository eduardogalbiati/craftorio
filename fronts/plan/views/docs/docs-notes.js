// @ts-check
// Documents screen (#329, views/docs/docs.js): the reviewer's open notes in the editor. create(ctx) → { applyAll,
// applyEach, bySection, changed, onNote, render, restore }: render draws the verdict (#docs-verdict) and the open notes
// grouped by section with the rubric checks (#docs-notes) from DocsReview's markup (the group titles as the page shows
// them, PT included); bySection(o, list) → { [shown section id]: n } for the section list (grouped on the source,
// matched by index in PT); onNote(action, i): Apply (sent to the writer; at the approval gate, back to editing first:
// the note waits, queued, until the writer answers it; a revise that does not go through opens it again), Edit (its
// text in the writer's drawer, on its section's first block; #566 from the note's ⋯) and Leave as it is (#566, was
// Discard: immediate, with Undo putting it back at its place); applyAll: the bar's "Apply the N recommended" (#566 the
// major notes); applyEach(o, list): the notes sent one by one while `o` is open at its
// edit gate, the rest handed back (listed again, or kept for this document's next opening, restore(o)): a note is
// never lost nor sent to another document. A queued note is no longer open (DocsReview.open).
// ctx: docs, outline, sectionsOf, matchesNote, noteKey, renderSections, renderGate, renderChip, setDrawer,
// sendFromView, answerGate, yesNoGate, editorError, stale(o) (#366 the text changed since the verdict), readOnly(o) (#332
// why nothing writes on the original: the notes' buttons off). Uses app.js globals ($, t, showToast). Browser: window.DocsNotes.
(function (root) {
  'use strict';

  function create(ctx) {
    const { docs } = ctx;
    const openNotes = (o) => root.DocsReview.open(o?.notes);
    const sourceSections = (o) => root.DocsSections.split(o?.data?.source?.markdown || '');
    // the notes a request in flight could not send once their document was left: { 'item/doc': [note…] }
    /** @type {Map<string, any[]>} */
    const left = new Map();
    const keyOf = (o) => `${o.item}/${o.doc}`;

    function bySection(o, list) {
      const src = sourceSections(o);
      const counts = root.DocsReview.counts(root.DocsReview.group(openNotes(o), src, o.doc));
      const out = {};
      list.forEach((s, k) => { if (counts[src[k]?.id]) out[s.id] = counts[src[k].id]; });
      return out;
    }

    function render() {
      const o = docs.open;
      const box = $('#docs-notes');
      const band = $('#docs-verdict');
      if (!o || !box) return;
      const open = openNotes(o);
      if (band) {
        const verdict = root.DocsReview.verdictHtml({ score: o.score, open: open.length, stale: !!ctx.stale?.(o), again: !!o.gate?.edit && !o.answering && !o.requesting }); // #366; #566 Review again beside it
        band.classList.toggle('hidden', !verdict);
        band.innerHTML = verdict;
      }
      const notes = root.DocsReview.notesHtml({ notes: open, sections: sourceSections(o), shown: ctx.sectionsOf(o), doc: o.doc, index: (n) => o.notes.indexOf(n), canApply: !!o.runId, why: t('docs.the_writer_is_not_waiting'), locked: ctx.readOnly?.(o) || '', moreOpen: o.noteMore ?? null }); // #332 locked: the read-only original; #566 the note's ⋯
      const inner = `${notes}${root.DocsPanels.review({ checks: o.checks })}`;
      // #374 frame C2: the frames' section list has no notes block (the shown section's notes float over the text):
      // the whole list stays reachable (General notes too) in a collapsed "Reviewer notes · N", kept open once opened
      const wasOpen = !!box.querySelector('details.docs-notes-fold')?.open;
      const html = inner ? `<details class="docs-notes-fold"${wasOpen ? ' open' : ''}><summary class="docs-notes-fold-title">${esc(t('docs.review_notes'))}${open.length ? ` · ${open.length}` : ''}</summary>${inner}</details>` : ''; // i18n-ignore
      box.classList.toggle('hidden', !html);
      box.innerHTML = html;
      renderFloat(); // binds the note's open ⋯ too
    }

    // #566 the note's open ⋯ (Menu.bindLater: its Edit focused, Esc or a click outside closes it, the focus back on the ⋯);
    // the notes over the reader first (where the ⋯ is seen), else the list's
    /** @type {any} */
    let noteMenu = null;
    function bindNoteMenu(o) {
      noteMenu?.close(); noteMenu = null;
      const i = o.noteMore;
      if (i == null) return;
      const sel = `[data-docs-note-menu="${i}"]:not([hidden]) [role="menu"]`;
      const menu = $('#docs-note-float')?.querySelector?.(sel) || $('#docs-notes')?.querySelector?.(sel);
      if (!menu) return;
      const holder = menu.closest('.docs-note-actions');
      const anchor = () => holder?.querySelector?.('[data-docs-note-more]');
      const opened = root.Menu.bindLater(menu, { anchor, onClose: (why) => {
        if (docs.open !== o || noteMenu !== opened || o.noteMore !== i) return;
        o.noteMore = null;
        changed();
        if (why === 'escape') (holder?.isConnected ? anchor() : $(`[data-docs-note-more="${i}"]`))?.focus?.();
      } }, (/** @type {any} */ h) => noteMenu === h);
      noteMenu = opened;
    }

    // ---- #374: the current section's open notes over the reader, their passages underlined;
    // "Hide notes" / "Show notes" kept for the session (sessionStorage); the left list stays as it is
    const HIDE_KEY = 'craftorio.docs.notesHidden';
    const notesHidden = () => { try { return root.sessionStorage?.getItem(HIDE_KEY) === '1'; } catch { return false; } };
    function toggleHidden() {
      try { root.sessionStorage?.setItem(HIDE_KEY, notesHidden() ? '0' : '1'); } catch { /* no storage: nothing kept */ }
      renderFloat();
    }

    // the open notes pinned to the section shown (matched by index in PT), [] outside "One at a time"
    function sectionNotes(o) {
      if (!o || o.tab !== 'edit' || o.source) return [];
      const shown = ctx.sectionsOf(o);
      if (!shown.length) return [];
      const i = ctx.sectionAt ? ctx.sectionAt(o, shown) : Math.min(Math.max(0, o.section || 0), shown.length - 1);
      const src = sourceSections(o);
      if (!src[i]) return [];
      return root.DocsReview.group(openNotes(o), src, o.doc)[src[i].id] || [];
    }

    function renderFloat() {
      const o = docs.open;
      const box = $('#docs-note-float');
      const frame = $('#docs-reader');
      if (!box) return;
      // drawn again once the reader's page is in (the boxes above it drawn since, the passages to underline)
      if (frame && !frame.dataset.noteFloat) { frame.dataset.noteFloat = '1'; frame.addEventListener('load', () => renderFloat()); }
      const list = sectionNotes(o);
      const visible = !!(o && frame && frame.offsetParent !== null && list.length);
      box.classList.toggle('hidden', !visible);
      if (!visible) { box.innerHTML = ''; markReader(); if (o) bindNoteMenu(o); return; }
      box.style.top = `${(Number(frame.offsetTop) || 0) + 8}px`;
      const hidden = notesHidden();
      box.classList.toggle('collapsed', hidden);
      const label = hidden ? `${t('docs.notes_show')} (${list.length})` : t('docs.notes_hide');
      const toggle = `<button type="button" class="btn sm ghost docs-note-float-toggle" data-testid="docs-notes-toggle" data-docs-notes-toggle aria-pressed="${hidden}">${esc(label)}</button>`;
      const title = hidden ? '' : `<b class="docs-note-float-title">${esc(t('docs.review_notes'))}</b><span class="muted small">${esc(root.DocsReview.openText(list.length))}</span>`;
      const body = hidden ? '' : root.DocsReview.notesHtml({ notes: list, sections: sourceSections(o), shown: ctx.sectionsOf(o), doc: o.doc, index: (n) => o.notes.indexOf(n), canApply: !!o.runId, why: t('docs.the_writer_is_not_waiting'), locked: ctx.readOnly?.(o) || '', moreOpen: o.noteMore ?? null })
        .replace(/data-testid="docs-/g, 'data-testid="docs-float-').replace(/data-testid="doc-/g, 'data-testid="docs-float-'); // the left list keeps the page's test ids
      box.innerHTML = `<div class="docs-note-float-head">${title}${toggle}</div>${body}`; // i18n-ignore
      // a view toggle (the read-only original too): handled here, not by the editor's clicks; the notes' Apply / Edit /
      // Discard go on to the editor's handler like the list's
      box.onclick = (e) => {
        if (!e.target?.closest?.('[data-docs-notes-toggle]')) return;
        e.stopPropagation();
        toggleHidden();
      };
      markReader();
      bindNoteMenu(o);
    }

    // the passages of the shown section's notes underlined in the reader (<mark class="note-ref">): a note's quote when
    // it has one, else the block its anchor names (a requirement, a subheading); nothing while the notes are hidden
    const REF_CSS = 'mark.note-ref{background:rgba(245,158,11,.14);color:inherit;text-decoration:underline wavy #f59e0b;text-decoration-thickness:1.5px;text-underline-offset:3px}'
      + '.note-ref-block{text-decoration:underline wavy #f59e0b;text-decoration-thickness:1.5px;text-underline-offset:3px}'; // i18n-ignore
    function markReader() {
      let doc = null;
      try { doc = $('#docs-reader')?.contentDocument; } catch { return; }
      if (!doc?.body) return;
      if (!doc.getElementById('note-ref-style')) {
        const st = doc.createElement('style');
        st.id = 'note-ref-style';
        st.textContent = REF_CSS;
        (doc.head || doc.body).appendChild(st);
      }
      doc.querySelectorAll('mark.note-ref').forEach((m) => {
        const p = m.parentNode;
        while (m.firstChild) p.insertBefore(m.firstChild, m);
        p.removeChild(m);
        p.normalize();
      });
      doc.querySelectorAll('.note-ref-block').forEach((el) => el.classList.remove('note-ref-block'));
      const o = docs.open;
      if (!o || notesHidden()) return;
      for (const n of sectionNotes(o)) {
        if (n.quote && wrapQuote(doc, String(n.quote).trim())) continue;
        const a = ctx.noteKey(n.anchor).toLowerCase();
        const el = a ? doc.getElementById(a) || doc.getElementById(`${o.doc}-${a}`) : null;
        if (el && el.tagName !== 'H2') el.classList.add('note-ref-block'); // a section's own ## heading: nothing more precise
      }
    }

    // the first block whose text holds `quote` (it may cross inline tags): each text node's part wrapped in a mark
    function wrapQuote(doc, quote) {
      if (!quote) return false;
      for (const block of doc.querySelectorAll('[data-src]')) {
        const nodes = [];
        const walker = doc.createTreeWalker(block, 4); // NodeFilter.SHOW_TEXT
        for (let x = walker.nextNode(); x; x = walker.nextNode()) nodes.push(x);
        const at = nodes.map((x) => x.nodeValue).join('').indexOf(quote);
        if (at < 0) continue;
        const end = at + quote.length;
        let pos = 0;
        for (const x of nodes) {
          const s = pos;
          const e = pos + x.nodeValue.length;
          pos = e;
          if (e <= at || s >= end) continue;
          const r = doc.createRange();
          r.setStart(x, Math.max(at, s) - s);
          r.setEnd(x, Math.min(end, e) - s);
          const m = doc.createElement('mark');
          m.className = 'note-ref';
          r.surroundContents(m);
        }
        return true;
      }
      return false;
    }

    // the selection a review note points to: the first block of its section, its quote when it is there; a note
    // pinned by a requirement's or a decision's section (DocsReview), else (General) the document's first section with text
    function selection(o, n) {
      const md = o?.data?.source?.markdown;
      const list = ctx.outline(md || '', o?.doc);
      const pinned = sourceSections(o).find((s) => s.id === root.DocsReview.sectionOf(n.anchor, sourceSections(o), o?.doc));
      const sec = list.find((s) => ctx.matchesNote(s, o.doc, n.anchor))
        || (pinned && list.find((s) => s.first && s.first.start >= pinned.start && s.first.start <= pinned.end && s.blocks.some((b) => b.heading === null)))
        || list.find((s) => s.blocks.some((b) => b.heading === null));
      if (!sec) return null;
      const b = sec.blocks.find((x) => x.heading === null) || sec.first;
      const text = md.split('\n').slice(b.start - 1, b.end).join('\n');
      return { file: o.data.source.file, src: `${b.start}-${b.end}`, text: n.quote && text.includes(n.quote) ? n.quote : text, title: sec.title || sec.text };
    }

    const request = (n) => `Apply the review note on #${ctx.noteKey(n.anchor)}: ${n.text}`;

    // the list of notes redrawn, the section counts and the next step bar with it
    function changed() {
      render();
      ctx.renderSections();
      if (docs.open?.gate) ctx.renderGate();
    }

    // notes not sent (their document left, or no longer at its edit gate): open again, in the document shown when it
    // is the same one, else kept for its next opening
    function handBack(o, rest) {
      for (const n of rest) n.queued = false;
      const shown = docs.open && keyOf(docs.open) === keyOf(o) ? docs.open : null;
      if (!shown) { left.set(keyOf(o), [...(left.get(keyOf(o)) || []), ...rest]); return; }
      shown.notes = [...shown.notes, ...rest.filter((n) => !shown.notes.includes(n))];
      changed();
    }

    // a document opened again: the notes handed back while it was closed
    function restore(o) {
      const kept = left.get(keyOf(o));
      if (!kept) return;
      left.delete(keyOf(o));
      o.notes = [...kept];
    }

    // queued at the approval gate: sent once the writer waits again (docs.js onRunEvent); a revise that does not go
    // through (it failed, or another answer is on its way) opens them again
    async function queue(o, list) {
      for (const n of list) { n.queued = true; o.pendingNotes.push(n); }
      changed();
      const g = o.gate;
      if (!g || ctx.yesNoGate(g)) return;
      await ctx.answerGate('revise');
      if (o.gate !== g) return;
      for (const n of list) n.queued = false;
      o.pendingNotes = o.pendingNotes.filter((x) => !list.includes(x));
      if (docs.open === o) changed();
    }

    // one by one while `o` is the open document at its edit gate (the writer answers one request at a time)
    async function applyEach(o, list) {
      for (let k = 0; k < list.length; k += 1) {
        if (docs.open !== o || !o.gate?.edit) { handBack(o, list.slice(k)); return; }
        await apply(o, list[k]);
      }
    }

    // #566 "Apply the N recommended": the open `major` notes only (an optional one is applied or left one by one)
    async function applyAll() {
      const o = docs.open;
      const list = root.DocsPrimary.toResolve(o).majors; // the N the button names
      if (!list.length || !o.runId || !o.gate) return undefined;
      if (o.gate.edit) return applyEach(o, list);
      return queue(o, list);
    }

    async function onNote(action, i) {
      const o = docs.open;
      const n = o?.notes[i];
      if (!n || n.queued) return undefined;
      if (action === 'more') { o.noteMore = o.noteMore === i ? null : i; return changed(); } // #566 the note's ⋯ (Edit)
      o.noteMore = null;
      if (action === 'apply') {
        if (o.gate?.edit) return apply(o, n);
        return o.runId ? queue(o, [n]) : undefined;
      }
      const at = o.notes.indexOf(n);
      o.notes = o.notes.filter((x) => x !== n);
      if (action === 'dismiss') {
        // #566 "Leave as it is", Undo puts it back
        showToast(t('docs.note_left_as_is'), n.text, null, null, { action: { label: t('common.undo'), run: () => {
          if (docs.open !== o || o.notes.includes(n)) return;
          o.notes = [...o.notes.slice(0, at), n, ...o.notes.slice(at)];
          changed();
        } } });
      }
      if (action === 'edit') {
        o.selection = selection(o, n);
        ctx.setDrawer(true); // #325 the text box is in the drawer, closed by default
        if (docs.chat?.input) { docs.chat.input.value = n.text; docs.chat.input.focus?.(); }
        ctx.renderChip();
        if (o.gate && !o.gate.edit && !ctx.yesNoGate(o.gate)) await ctx.answerGate('revise');
      }
      return changed();
    }

    // one note as a request on `o`; it leaves the list once the change is in; #569 a change that left the text as it
    // was closes it as already covered, and the person is told
    async function apply(o, n) {
      o.mode = 'now';
      o.selection = selection(o, n);
      ctx.renderChip();
      const res = await ctx.sendFromView(request(n));
      n.queued = false;
      if (res?.ok === false) ctx.editorError(res.error);
      else o.notes = o.notes.filter((x) => x !== n);
      if (res?.covered) showToast(t('docs.note_already_covered'), n.text);
      changed();
    }

    return {
      applyAll,
      applyEach,
      bySection,
      changed,
      markReader,
      onNote,
      render,
      renderFloat,
      restore,
      toggleHidden,
    };
  }

  root.DocsNotes = { create };
})(typeof window !== 'undefined' ? window : globalThis);
