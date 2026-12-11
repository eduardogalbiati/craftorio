// Documents screen (#329, views/docs/docs.js): the reviewer's verdict and its open notes (craftorio-docs
// assets/issues/editor-redesign/C5a, intent 2026-12-06-documents-screens C5). quality(score) → 'good' (>= 9) |
// 'acceptable' (>= 7) | 'weak' | null without a score: the verdict's colour (green, accent blue, red; never amber,
// which means "waits for you" elsewhere on the screen). group(notes, sections, doc) → { [section id]: [note…],
// general: [note…] } (only the keys with notes, the input order kept): a note's anchor (a leading '#' ignored) pins
// it to the section of DocsSections.split whose id is the anchor or `<doc>-<id>`, that holds a `###` subheading
// whose slug is the anchor or `<doc>-<slug>`, or that holds the requirement
// `r<n>` / `<doc>-r<n>` (a line starting `**R<n>.`) or the decision `d<n>` / `<doc>-d<n>` (`**D<n>.`), or (#569) whose
// title holds the anchor's words or that its rubric criterion names (`intent-outcome`, `intent-reach`); no anchor, or
// one matching no section (an old review's), goes under 'general'. counts(grouped) → { [section id]: n } for the
// section list. open(notes) → the open ones (a queued note is not); openText(n) "N open notes" (browser, t).
// Markup (browser only, app.js globals esc and t): verdictHtml (docs-review-verdict, the score / 10 with its ring and
// the verdict in words, the open notes' chip) and notesHtml (docs-review-notes: the open notes apart, one group per
// section, each note with Apply / Edit / Discard carrying data-docs-note-apply|edit|dismiss = its index in o.notes;
// the clicks are docs.js's). Pure otherwise, no DOM. Browser: window.DocsReview; Node: module.exports.
(function (root) {
  'use strict';

  const GENERAL = 'general';

  // #376 the rule and the verdict's words are DocModel's (scoreQuality, VERDICT_KEYS), shared with the plan's sign-off;
  // the inline rule only serves this file loaded alone (no DocModel: docs-review-329.test.js's empty page)
  const model = () => (typeof module === 'object' && module.exports ? require('@craftorio/shared/doc-model') : root.DocModel);
  function quality(score) {
    if (model()?.scoreQuality) return model().scoreQuality(score);
    if (score === null || score === undefined || score === '') return null;
    const n = Number(score);
    if (!Number.isFinite(n)) return null;
    if (n >= 9) return 'good';
    return n >= 7 ? 'acceptable' : 'weak';
  }

  // a requirement (r<n>) or a decision (d<n>), the page's own labels (DocModel.sections: `[RD]\d+`)
  const LABEL = /^(?:[a-z]+-)?([rd])(\d+)$/i;

  // DocsSections/DocModel.slug, mirrored (the Node tests load this file alone): accents dropped, lowercase, a-z0-9
  // runs joined by '-'
  const slug = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const FENCE = /^\s*(```|~~~)/; // DocModel's FENCE

  // the slugs of the `###`… subheadings in a section's text, fenced code skipped
  function subheadings(text) {
    const out = [];
    let fenced = false;
    for (const line of String(text || '').split('\n')) {
      if (FENCE.test(line)) { fenced = !fenced; continue; }
      if (!fenced && /^#{3,6} /.test(line)) out.push(slug(line.replace(/^#+/, '').trim()));
    }
    return out.filter(Boolean);
  }

  // #569 the reviewer anchors a note by its rubric's criterion too (skills/intent-writing, spec-writing, plan-writing):
  // a criterion whose name is not a word of its section's title, its section's id
  const CRITERIA = {
    intent: { reach: 'affected-users-and-systems' },
    spec: { 'testable-requirements': 'requirements' },
  };
  const singular = (w) => (w.length > 3 ? w.replace(/s$/, '') : w);
  // #569 the section an anchor names by its criterion, or by words of the section's title (`outcome` → "Proposed
  // outcome", `concerns` → "Areas of concern"): the one section holding all of them, null when none or several do
  function byWords(name, list, doc) {
    const alias = CRITERIA[doc]?.[name];
    if (alias && list.some((s) => s.id === alias)) return alias;
    const words = name.split('-').filter(Boolean).map(singular);
    if (!words.length) return null;
    const found = list.filter((s) => s.id !== 'intro' && words.every((w) => String(s.id).split('-').map(singular).includes(w)));
    return found.length === 1 ? found[0].id : null;
  }

  // the id of the section a note's anchor names (its own id, a ### subheading's slug inside it, or a requirement /
  // decision it holds), or null
  function sectionOf(anchor, sections, doc) {
    const a = String(anchor || '').trim().replace(/^#/, '');
    if (!a) return null;
    const list = sections || [];
    const lower = a.toLowerCase();
    const byId = list.find((s) => s.id === lower || `${doc}-${s.id}` === lower);
    if (byId) return byId.id;
    const sub = list.find((s) => subheadings(s.text).some((h) => h === lower || `${doc}-${h}` === lower));
    if (sub) return sub.id;
    const named = byWords(lower.startsWith(`${doc}-`) ? lower.slice(doc.length + 1) : lower, list, doc);
    if (named) return named;
    const label = LABEL.exec(a);
    if (!label || (a.includes('-') && !lower.startsWith(`${doc}-`))) return null;
    const mark = `**${label[1].toUpperCase()}${label[2]}.`;
    const holder = list.find((s) => String(s.text || '').split('\n').some((line) => line.trimStart().startsWith(mark)));
    return holder ? holder.id : null;
  }

  function group(notes, sections, doc) {
    const out = {};
    for (const n of notes || []) {
      const key = sectionOf(n?.anchor, sections, doc) || GENERAL;
      (out[key] = out[key] || []).push(n);
    }
    return out;
  }

  // the open notes: a note applied at the approval gate waits, queued, for the writer and is no longer open
  const open = (notes) => (notes || []).filter((n) => !n?.queued);

  function counts(grouped) {
    const out = {};
    for (const [k, list] of Object.entries(grouped || {})) if (k !== GENERAL && list.length) out[k] = list.length;
    return out;
  }

  // ---- markup (browser) ---------------------------------------------------------------------------------
  // "N open notes" (the verdict's chip, the notes' head, the section list's badge)
  const openText = (n) => t('docs.notes_open', { count: n });

  // the verdict: '' without a score; `open` the open notes' count; #366 `stale`: the text changed after the review,
  // the verdict says "before your changes" (docs-review-stale)
  // #566 `again`: the text changed after the review at the edit gate, "Review again" a quiet link beside the score
  function verdictHtml({ score, open = 0, stale = false, again = false }) {
    const q = quality(score);
    if (!q) return '';
    const ring = 2 * Math.PI * 18;
    const dash = `${(ring * Math.min(Math.max(Number(score), 0), 10) / 10).toFixed(1)} ${ring.toFixed(1)}`;
    const shown = esc(root.I18n.formatNumber(score)); // as the UI language writes it ("9.7", "9,7")
    return `
      <div class="docs-verdict" data-testid="docs-review-verdict" data-quality="${q}" role="status">
        <svg data-illustration class="docs-verdict-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" class="docs-verdict-track"></circle><circle cx="22" cy="22" r="18" class="docs-verdict-arc" stroke-dasharray="${dash}" transform="rotate(-90 22 22)"></circle></svg>
        <div class="docs-verdict-text">
          <span class="docs-verdict-score">${t('docs.review_score', { score: shown })}</span>
          <span class="docs-verdict-words">${t(model().VERDICT_KEYS[q])}</span>
          ${stale ? `<span class="docs-pill editing" data-testid="docs-review-stale">${t('docs.review_before_changes')}</span>` : ''}
          ${stale && again ? `<button type="button" class="btn sm ghost docs-review-again" data-testid="docs-review-again" data-docs-gate="review_again">${t('docs.review_again')}</button>` : ''}
        </div>
        <span class="docs-verdict-chip${open ? '' : ' none'}" data-testid="docs-review-open">${open ? esc(openText(open)) : t('docs.notes_open_none')}</span>
      </div>`; // i18n-ignore
  }

  // the open notes apart, grouped under their section's title (sections: DocsSections.split's, `general` last);
  // `index(n)` the note's index in o.notes; `canApply`: a run to send a note to; `why` a disabled Apply's reason;
  // `shown` the sections as the page shows them (the translation's in PT), matched by index for the group titles;
  // `locked` (#332) why no note can be acted on (the read-only original): Apply, Edit and Discard off, saying it
  // #566 a note answers Apply or "Leave as it is" (was Discard; data-docs-note-dismiss kept); its Edit sits in the
  // note's ⋯ (docs-note-more), shown for `moreOpen` (the note's index in o.notes, null: none open): the shared menu
  // (Menu.menuHtml, bound by docs-notes.js), its entry hidden while closed; `locked` refuses it (aria-disabled)
  function noteMenu(i, open, locked) {
    const hidden = open ? '' : ' hidden';
    const entry = { id: 'edit', label: t('docs.edit'), testid: 'docs-note-edit', disabledReason: locked || '', attrs: `data-docs-note-edit="${i}"${hidden}` };
    return `<div class="docs-note-menu" data-docs-note-menu="${i}"${hidden}>${root.Menu.menuHtml([entry], { label: t('docs.note_more') })}</div>`;
  }
  function notesHtml({ notes, sections, shown = sections, doc, index, canApply = true, why = '', locked = '', moreOpen = null }) {
    if (!notes.length) return '';
    const grouped = group(notes, sections, doc);
    const order = [...(sections || []).map((s) => s.id).filter((id) => grouped[id]), ...(grouped[GENERAL] ? [GENERAL] : [])];
    const titleOf = (id) => {
      if (id === GENERAL) return t('docs.notes_general');
      const k = sections.findIndex((x) => x.id === id);
      return shown?.[k]?.title || sections[k]?.title || t('docs.section_intro');
    };
    const lock = locked ? ` disabled title="${esc(locked)}"` : '';
    const off = lock || (canApply ? '' : ` disabled title="${esc(why)}"`);
    const note = (id, n) => {
      const i = index(n);
      return `
        <li class="docs-review-note${n.severity === 'major' ? ' major' : ''}" data-testid="docs-review-note" data-docs-section="${esc(id)}">
          ${n.quote ? `<blockquote class="docs-note-quote" title="${esc(n.quote)}">“${esc(n.quote)}”</blockquote>` : ''}
          <p class="docs-note-text" data-testid="docs-note-text">${esc(n.text)}</p>
          <div class="row docs-note-actions">
            <button type="button" class="btn sm" data-testid="docs-note-apply" data-docs-note-apply="${i}"${off}>${t('docs.apply')}</button>
            <button type="button" class="btn sm ghost" data-testid="docs-note-discard" data-docs-note-dismiss="${i}"${lock}>${t('docs.leave_as_is')}</button>
            <button type="button" class="btn sm ghost docs-note-more" data-testid="docs-note-more" data-docs-note-more="${i}" aria-haspopup="menu" aria-expanded="${moreOpen === i}" aria-label="${esc(t('docs.note_more'))}" title="${esc(t('docs.note_more'))}">⋯</button>
            ${noteMenu(i, moreOpen === i, locked)}
          </div>
        </li>`;
    };
    return `
      <div class="docs-review-notes" data-testid="docs-review-notes">
        <div class="docs-section-head"><h3>${t('docs.review_notes')}</h3><span class="muted small">${esc(openText(notes.length))}</span></div>
        ${canApply && !locked ? '' : `<p class="muted small" data-testid="doc-note-apply-why">${esc(locked || why)}</p>`}
        ${order.map((id) => `
        <section class="docs-review-group" data-docs-notes-group="${esc(id)}">
          <h4 class="docs-review-group-title" title="${esc(titleOf(id))}">${esc(titleOf(id))}</h4>
          <ul class="docs-review-note-list">${grouped[id].map((n) => note(id, n)).join('')}</ul>
        </section>`).join('')}
      </div>`; // i18n-ignore
  }

  const api = { GENERAL, counts, group, notesHtml, open, openText, quality, sectionOf, verdictHtml };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.DocsReview = api;
})(typeof window !== 'undefined' ? window : globalThis);
