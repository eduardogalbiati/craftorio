// Documents screen (#325, views/docs/docs.js): the editor's section list and the writer's drawer, split out of
// docs.js. create(ctx) → { sectionsOf, sectionAt, changeRanges, loadDiff, renderSections, chooseSection, drawerOpen, setDrawer }:
// the shown text's `##` sections (DocsSections.split) and the chosen one (o.section, kept by index across languages);
// the lines that changes still to review touched (each unreviewed change's touched sections, DocsDiff.compare of
// docs:read-at, read once per change in o.diffs, found again by key in the current source with DocModel.sections,
// in PT their DocModel.alignedLines); the list with each section's review state (DocsSections.states, DocsPanels.sectionList)
// and the previous / next links (DocsPanels.sectionNav); the drawer closed by default, opened by its button or a selection.
// #326 each section item with how many changes it still has to review (ctx.pendingBySection, DocsChanges), the
// review pane drawn again once a change is read (ctx.renderReview). #329 each section item with its open review notes
// (ctx.notesBySection(o, shown sections) → { [id]: n }).
// ctx: { docs (docs.js' state), shownMarkdown(o), liveChanges(o), kicker(o), renderDiff, renderReader, renderToolbar,
// pendingBySection(o), notesBySection(o, list), renderReview }.
// Uses app.js globals ($, esc, t, api, errMsg). Browser: window.DocsSectionView.
(() => {
  function create(ctx) {
    const { docs } = ctx;
    const sectionsOf = (o) => DocsSections.split(ctx.shownMarkdown(o));
    const sectionAt = (o, list) => (list.length ? Math.min(Math.max(0, o.section), list.length - 1) : -1);

    // the change to review of commit `c`: its touched sections, read once per change (o.diffs), then the section
    // list, the Diff page and the marks of the reader drawn again
    function loadDiff(o, c) {
      o.diffs = o.diffs || {};
      if (o.diffs[c.commit] || !api.readDocAt) return;
      const entry = { loading: true };
      o.diffs[c.commit] = entry;
      // an answer without the two texts is an error too (never a guessed "no section changed")
      api.readDocAt(docs.projectId, o.item, o.doc, c.commit, o.runId)
        // #326 the texts for DocsChanges, #362 with the pt-BR text's (the review in the language shown)
        .then((r) => ({ sections: DocsDiff.compare(r.before, r.after), before: r.before, after: r.after, translation: r.translation || null }))
        .catch((e) => ({ error: errMsg(e) }))
        .then((d) => {
          if (o.diffs[c.commit] !== entry) return; // read again since (another run followed)
          o.diffs[c.commit] = d;
          if (docs.open !== o) return;
          ctx.renderDiff();
          renderSections();
          ctx.renderReview?.();
          if (JSON.stringify(changeRanges(o) || []) !== o.drawnChanges) ctx.renderReader();
        });
    }

    // the lines of the shown text that changes still to review touched ({ start, end }): [] without such a change,
    // undefined while one is being read or could not be read (not known: no state is guessed)
    function changeRanges(o) {
      const pending = window.DocsChanges.toReview(ctx.liveChanges(o), o.unreviewed); // #326 a chosen option enters reviewed
      if (!pending.length) return [];
      if (!api.readDocAt) return undefined;
      pending.forEach((c) => loadDiff(o, c));
      const diffs = pending.map((c) => o.diffs[c.commit]);
      if (diffs.some((d) => !d?.sections)) return undefined;
      const M = window.DocModel;
      const src = o.data?.source?.markdown || '';
      const tr = o.lang === 'pt' ? o.data?.translation?.markdown : null;
      const now = new Map(M.sections(src).map((s) => [s.key, s]));
      const out = [];
      for (const s of diffs.flatMap((d) => d.sections)) {
        const cur = s.touched && !s.removed ? now.get(s.key) : null;
        if (!cur) continue;
        const r = { start: cur.blocks[0].start, end: cur.blocks[cur.blocks.length - 1].end };
        if (!tr) { out.push(r); continue; }
        const [a, b] = [M.alignedLines(src, tr, { start: r.start }), M.alignedLines(src, tr, { start: r.end })];
        if (a && b) out.push({ start: a.start, end: b.end });
      }
      return out;
    }

    // #374 { [section index]: { open: ids, decided: ids } } the source's decisions by the index of their section; an
    // answered one (answers: o.answers, on their way to the writer) is decided, not "to decide"
    function decisionsAt(md, src, list, answers = {}) {
      /** @type {Record<number, { open: string[], decided: string[] }>} */
      const out = {};
      const at = (section) => {
        const k = src.findIndex((s) => s.id === section);
        if (k < 0 || k >= list.length) return null;
        out[k] = out[k] || { open: [], decided: [] };
        return out[k];
      };
      for (const d of DocsDecisions.decided(md)) at(d.section)?.decided.push(d.id);
      for (const d of DocsDecisions.parse(md)) at(d.section)?.[DocsDecisions.valid(d, answers) ? 'decided' : 'open'].push(d.id);
      return out;
    }

    // #374 (frame C2): { [id]: question } the open decisions' questions in the language shown (the source's
    // when the translation has none)
    function questionsOf(o, md) {
      const out = {};
      const shown = o.lang === 'pt' ? o.data?.translation?.markdown : '';
      for (const text of [md, shown]) {
        if (!text) continue;
        try { for (const d of DocsDecisions.parse(text)) if (d.question) out[d.id] = d.question; } catch { /* unparsable: no questions */ }
      }
      return out;
    }

    // the section list on the left (the stage and file kicker, each section with its review state) and the
    // previous / next links under the chosen section
    function renderSections() {
      const o = docs.open;
      const box = $('#docs-section-items');
      if (!o || !box) return;
      const list = sectionsOf(o);
      const i = sectionAt(o, list);
      // #327 'decisions' only for the sections with OPEN decisions (the source's, matched by index in PT)
      const md = o.data?.source?.markdown || '';
      const open = window.DocsDecisions ? DocsDecisions.openBySection(md) : null;
      const src = open ? DocsSections.split(md) : [];
      const marked = open ? list.map((s, k) => ({ ...s, decisions: open[src[k]?.id] || 0 })) : list;
      const states = DocsSections.states(marked, { changes: changeRanges(o), reviewed: o.reviewed });
      const pending = ctx.pendingBySection?.(o) || {}; // #326 the changes each section still has to review
      const notes = ctx.notesBySection?.(o, list) || {}; // #329 the review's open notes pinned to each section
      // #374 frame C2: the open decisions' rows and the "Decided · N" group under their section (matched by index in PT);
      // none over the Markdown source
      const decisions = open && !o.source ? decisionsAt(md, src, list, o.answers || {}) : {};
      box.innerHTML = `<p class="docs-kicker">${esc(ctx.kicker(o))}</p>${DocsPanels.sectionList({ sections: list, states, current: i, pending, notes, decisions, questions: open ? questionsOf(o, md) : {} })}`; // i18n-ignore
      const nav = $('#docs-section-nav');
      if (nav) nav.innerHTML = i < 0 || o.source ? '' : DocsPanels.sectionNav({ prev: list[i - 1] || null, next: list[i + 1] || null });
    }

    // a section chosen in the list or with a previous / next link: shown in the pane (the Markdown source left);
    // #327 an id of the other language's text (the source's or the translation's) picks the section of its index
    function chooseSection(id) {
      const o = docs.open;
      const other = (o.lang === 'pt' ? o.data?.source?.markdown : o.data?.translation?.markdown) || '';
      let at = sectionsOf(o).findIndex((s) => s.id === id);
      if (at < 0 && other) at = DocsSections.split(other).findIndex((s) => s.id === id);
      if (at < 0) return;
      o.section = at;
      o.source = false;
      ctx.renderToolbar();
      renderSections();
      ctx.renderReader();
      ctx.renderReview?.();
    }

    // the writer's drawer at the bottom; its button opens it (#328 the × of the drawer's header closes it)
    const drawerOpen = () => $('#docs-writer-drawer')?.hidden === false;
    function setDrawer(open) {
      const d = $('#docs-writer-drawer');
      if (!d) return;
      d.hidden = !open;
      d.toggleAttribute('hidden', !open);
      const b = $('#docs-writer-toggle');
      if (b) {
        b.setAttribute('aria-expanded', String(open));
        b.textContent = t('docs.writer_open');
      }
      if (open) docs.chat?.refresh?.();
    }

    return { changeRanges, chooseSection, drawerOpen, loadDiff, renderSections, sectionAt, sectionsOf, setDrawer };
  }

  window.DocsSectionView = { create };
})();
