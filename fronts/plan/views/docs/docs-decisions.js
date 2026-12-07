// @ts-check
// Documents screen (#327, views/docs/docs.js): the open decisions of a document as option cards in the section pane,
// recorded in ONE writer pass (design C2, on the sections layout of #325 and the change review of #326).
// Pure part (Node and page): parse(markdown) → the OPEN decisions ({ id, question, section, line, options: [{ text,
// recommended }] }), each `**D<n>. question**` row (DocModel.isDecisionRow's rule) under an "Open questions" /
// "Decisões em aberto" / "Perguntas em aberto" / "Questões em aberto" `##` section (DocsSections.split's id and lines), outside fenced code;
// its options as written (the **Recommended:** / **Recomendado:** answer, then each alternative), one with a
// **Chosen:** / **Escolhido:** line left out. answers: { [id]: { option: n } | { other: text } }. nextOpen(list,
// answers, after) → the next decision without a valid answer (the focus after an answer); acceptAll → every decision
// on its recommended option (new object); recordState → { count, disabled, why } for "Record N decisions" (why: an
// i18n key, whyParams its parameters); batch → [{ id, question, choice, other }] what the writer's ONE turn gets
// (run:request-edit's decisions); subject → the request's one line, "Record the chosen option for D1: …" (its commit
// is a chosen option, DocsChanges.kindOf, and enters reviewed); openBySection(markdown) → { [section id]: n }.
// Page part: cardsHtml({ decisions, answers, focus }) → the cards (one option per button, aria-pressed, the
// recommended one badged, "Other" with its free text, the focused card aria-current) and Accept all recommendations;
// create(ctx) → the editor's cards in #docs-decision-box (the chosen section's; read in PT, the translation's texts of
// the same id), their clicks, "Other"'s typing, and the ONE writer turn (run:request-edit with the batch, then one
// docs:apply-request: the source from the first decision to its section's end, the translation from its aligned
// block to the end of the section of the same index), a run started first when none (forgotten when none starts).
// #374 frame C2: parse gives an option's title (a bold phrase opening it) and label(option) its short label (the title,
// else its first clause, capitalised, ≤ 60 characters; labels(options): two equal ones get their whole text, cut);
// subject is cut at a word boundary (≤ 119, the engine keeps 120), the writer's prompt keeps the whole request; decided(markdown) → the recorded decisions ({ id, section }, "Decided · N");
// keepDecisions(text, rows, start, decisions, sent) → the writer's text with each decision it dropped back (an answered
// one with its **Chosen:** line), applied by the one writer turn;
// recordState records a PARTIAL set (off only with no answer or a blank "Other"); cardsHtml draws ONE card (the focus,
// else the first unanswered), "next" to the following decision, the record button "Record N decisions" (N answered;
// "Recording… · usually takes ~1 min" while the writer works) and "N decisions recorded in a single pass" after;
// create's acceptRecommendation answers the shown decision with its recommendation (the next step, DocsPrimary), a
// row of the section list (data-docs-decision-row, DocsPanels.sectionList) or "next" shows that decision's card.
// Uses app.js globals ($, esc, t, api, errMsg) in the page. Browser: window.DocsDecisions; Node: module.exports.
(function (root) {
  'use strict';

  /** @type {Record<string, any>} */
  const g = /** @type {Record<string, any>} */ (/** @type {unknown} */ (root)); // the page's window or Node's globalThis
  const sections = () => (typeof module === 'object' && module.exports ? require('./docs-sections.js') : g.DocsSections);

  const FENCE = /^\s*(```|~~~)/; // DocModel's FENCE
  const DECISION = /^\*\*(D\d+)\.\s*(.*?)\*\*(.*)$/; // DocModel's isDecisionRow (`**D<n>.`), with its question
  const OPEN_SECTION = /^(open-questions|open-decisions|(decisoes|perguntas|questoes)-em-aberto)(-\d+)?$/; // DocsSections.split's ids (demo 2026-12-07: the writer's pt-BR "Questões em aberto" too)
  const RECOMMENDED = /\*\*(Recommended|Recomendado):\*\*\s*(.*)$/; // DocModel's RECOMMENDED
  const CHOSEN = /\*\*(Chosen|Escolhido):\*\*/; // DocModel's CHOSEN (isChosenLine)
  const ALTERNATIVE = /^\s*-\s*(Alternative|Alternativa):\s*(.+)$/;
  const ALTERNATIVES = /^\s*-\s*(Alternatives|Alternativas):\s*$/;
  const ALTERNATIVES_LINE = /^\s*-\s*(Alternatives|Alternativas):\s*(.+)$/;
  const ITEM = /^\s+-\s+(.+)$/;
  const TITLE = /^\s*\*\*([^*]+)\*\*\s*(.*)$/; // #374 a bold phrase opening an option: the writer-given title
  const CLAUSE = /, |; |: | — | \(|\. /; // #374 where an option's first clause ends
  const LABEL_MAX = 60; // #374 an option's short label, at most (then cut at a word boundary, with "…")

  // an option's or a question's plain text: no bold, italics or backticks, a trailing period dropped
  /** @param {string} s */
  const plain = (s) => String(s || '').replace(/\*\*|\*|`/g, '').trim().replace(/\.$/, '').trim();

  /**
   * @typedef {{ text: string, recommended: boolean, title?: string }} Option
   * @typedef {{ id: string, question: string, section: string, line: number, options: Option[] }} Decision
   * @typedef {Record<string, { option?: number, other?: string } | undefined>} Answers
   */

  // an option as written: its whole plain text; #374 a bold phrase opening it (with more text after) its title
  /** @param {string} raw @param {boolean} recommended @returns {Option} */
  function optionOf(raw, recommended) {
    /** @type {Option} */
    const o = { text: plain(raw), recommended };
    const m = TITLE.exec(raw);
    if (m && plain(m[1]) && plain(m[2])) o.title = plain(m[1]);
    return o;
  }

  // #374 an option's short label: its title, else its first clause; capitalised, no trailing period, at most
  // LABEL_MAX characters (cut at a word boundary, ending with "…")
  /** @param {string} text @param {number} max */
  function cutAt(text, max) {
    let s = String(text || '').trim().replace(/[.\s]+$/, '');
    if (s.length > max) {
      const cut = s.slice(0, max + 1).lastIndexOf(' ');
      s = `${s.slice(0, cut > 0 ? cut : max).replace(/[,;:\s]+$/, '')}…`;
    }
    return s;
  }
  /** @param {string} s */
  const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  /** @param {Partial<Option> | null | undefined} option */
  function label(option) {
    const text = String(option?.text || '');
    const at = text.search(CLAUSE);
    return capital(cutAt(String(option?.title || (at > 0 ? text.slice(0, at) : text)), LABEL_MAX));
  }

  // #374 the labels of a decision's options: two options with the same short label get their whole text (cut at
  // LABEL_MAX) instead, so they read apart
  /** @param {Array<Partial<Option>>} options */
  function labels(options) {
    const out = (options || []).map(label);
    return out.map((s, i) => (out.indexOf(s) !== out.lastIndexOf(s) ? capital(cutAt(String(options[i]?.text || ''), LABEL_MAX)) : s));
  }

  // the decisions of the open-questions sections: the open ones and (#374) the recorded ones ({ id, section })
  /** @param {string | undefined | null} markdown @returns {{ open: Decision[], decided: Array<{ id: string, section: string }> }} */
  function scan(markdown) {
    const rows = String(markdown || '').split('\n').map((r) => r.replace(/\r$/, ''));
    /** @type {Decision[]} */
    const out = [];
    /** @type {Array<{ id: string, section: string }>} */
    const decided = [];
    for (const s of sections().split(markdown || '')) {
      if (!OPEN_SECTION.test(s.id)) continue;
      let fenced = false;
      /** @type {(Decision & { chosen?: boolean }) | null} */
      let cur = null;
      let inAlts = false;
      const close = () => {
        if (cur?.chosen) decided.push({ id: cur.id, section: cur.section });
        else if (cur) { delete cur.chosen; out.push(cur); }
        cur = null;
      };
      for (let n = s.start; n <= s.end; n += 1) {
        const row = rows[n - 1] ?? '';
        const fence = FENCE.test(row);
        if (fence) fenced = !fenced;
        if (fence || fenced) continue;
        const d = DECISION.exec(row);
        if (d) {
          close();
          cur = { id: d[1], question: plain(d[2]), section: s.id, line: n, options: [] };
          inAlts = false;
          const rec = RECOMMENDED.exec(d[3]);
          if (rec && plain(rec[2])) cur.options.push(optionOf(rec[2], true));
          if (CHOSEN.test(d[3])) cur.chosen = true;
          continue;
        }
        if (!cur) continue;
        if (CHOSEN.test(row)) { cur.chosen = true; continue; }
        const rec = RECOMMENDED.exec(row);
        if (rec) { inAlts = false; if (plain(rec[2])) cur.options.push(optionOf(rec[2], true)); continue; }
        const alt = ALTERNATIVE.exec(row);
        if (alt) { inAlts = false; cur.options.push(optionOf(alt[2], false)); continue; }
        if (ALTERNATIVES.test(row)) { inAlts = true; continue; }
        const alts = ALTERNATIVES_LINE.exec(row); // the one-line form (#333, write-doc's draft prompt): `; ` between options
        if (alts) { inAlts = false; alts[2].split(';').map(plain).filter(Boolean).forEach((text) => cur?.options.push({ text, recommended: false })); continue; }
        const item = inAlts ? ITEM.exec(row) : null;
        if (item) { cur.options.push(optionOf(item[1], false)); continue; }
        if (row.trim()) inAlts = false;
      }
      close();
    }
    return { open: out, decided };
  }

  /** @param {string | undefined | null} markdown @returns {Decision[]} */
  const parse = (markdown) => scan(markdown).open;

  // #374 the decisions already recorded (a **Chosen:** / **Escolhido:** answer), { id, section }: "Decided · N"
  /** @param {string | undefined | null} markdown */
  const decided = (markdown) => scan(markdown).decided;

  // { [section id]: n } the open decisions each section holds (the section list's 'decisions' state)
  /** @param {string | undefined | null} markdown */
  function openBySection(markdown) {
    /** @type {Record<string, number>} */
    const out = {};
    for (const d of parse(markdown)) out[d.section] = (out[d.section] || 0) + 1;
    return out;
  }

  // a valid answer: an option of the decision, or an "Other" text that is not blank
  /** @param {Decision} d @param {Answers} answers */
  function valid(d, answers) {
    const a = answers?.[d.id];
    if (!a) return false;
    if (Number.isInteger(a.option)) return Number(a.option) >= 0 && Number(a.option) < d.options.length;
    return typeof a.other === 'string' && !!a.other.trim();
  }

  /** @param {Decision[]} decisions @param {Answers} answers @param {string | null} [after] */
  function nextOpen(decisions, answers, after = null) {
    const list = decisions || [];
    const at = after ? list.findIndex((d) => d.id === after) : -1;
    const order = [...list.slice(at + 1), ...list.slice(0, at + 1)];
    return order.find((d) => !valid(d, answers))?.id || null;
  }

  /** @param {Decision[]} decisions @param {Answers} answers @returns {Answers} */
  function acceptAll(decisions, answers) {
    /** @type {Answers} */
    const out = { ...(answers || {}) };
    for (const d of decisions || []) {
      if (valid(d, out)) continue; // an answer the person already gave (an option or a typed "Other") is kept
      const i = d.options.findIndex((o) => o.recommended);
      if (i >= 0) out[d.id] = { option: i };
    }
    return out;
  }

  // the decision whose "Other" has no text, if any
  /** @param {Decision[]} decisions @param {Answers} answers */
  const otherEmpty = (decisions, answers) => (decisions || []).find((d) => {
    const a = answers?.[d.id];
    return !!a && !Number.isInteger(a.option) && typeof a.other === 'string' && !a.other.trim();
  }) || null;

  /** @param {Decision[]} decisions @param {Answers} answers */
  function recordState(decisions, answers) {
    const list = decisions || [];
    const count = list.filter((d) => valid(d, answers)).length;
    // #374 a partial set is recorded (the rest stays open): off only with no answer or an "Other" without its text
    const why = otherEmpty(list, answers) ? 'docs.decisions_why_other_empty' : count === 0 ? 'docs.decisions_why_unanswered' : '';
    return { count, disabled: !!why, why };
  }

  // #374 the decision "Accept the recommendation" answers: the focused one while it has no answer, else the next one
  // without an answer (null: every decision answered)
  /** @param {Decision[]} decisions @param {Answers} answers @param {string | null} [focus] */
  function target(decisions, answers, focus = null) {
    const d = (decisions || []).find((x) => x.id === focus);
    return d && !valid(d, answers) ? d.id : nextOpen(decisions, answers, focus);
  }

  // the parameters of recordState's reason: the decision whose "Other" has no text, how many have no answer
  /** @param {Decision[]} decisions @param {Answers} answers */
  function whyParams(decisions, answers) {
    const list = decisions || [];
    return { id: otherEmpty(list, answers)?.id || '', count: list.filter((d) => !valid(d, answers)).length };
  }

  /** @param {Decision[]} decisions @param {Answers} answers */
  function batch(decisions, answers) {
    return (decisions || []).filter((d) => valid(d, answers)).map((d) => {
      const a = answers[d.id] || {};
      const other = !Number.isInteger(a.option);
      return { id: d.id, question: d.question, choice: other ? String(a.other).trim() : d.options[Number(a.option)].text, other };
    });
  }

  // the request naming every chosen option, whole (the writer's prompt)
  /** @param {Decision[]} decisions @param {Answers} answers */
  function request(decisions, answers) {
    const parts = batch(decisions, answers).map((b) => `${b.id}: ${b.choice.replace(/\s+/g, ' ')}`);
    return `Record the chosen option for ${parts.join('; ')}`;
  }

  // the commit's subject: the request, #374 at most SUBJECT_MAX characters cut at a word boundary with "…" (the
  // engine keeps 120, docs:apply-request: the v-change card never ends mid-word)
  const SUBJECT_MAX = 119;
  /** @param {Decision[]} decisions @param {Answers} answers */
  function subject(decisions, answers) {
    const s = request(decisions, answers);
    return s.length > SUBJECT_MAX ? cutAt(s, SUBJECT_MAX) : s;
  }

  // #374 the writer's replacement of `rows` (the source lines from line `start`) with no decision lost: a decision of
  // those lines (`decisions`, the open ones) whose `**D<n>.` row the text no longer holds comes back after the text as
  // written, an answered one (`sent`, batch's entries) with its **Chosen:** / **Escolhido:** line, so a partial record
  // keeps the rest open and the recorded ones read decided whatever the writer gave back
  /** @param {string} text @param {string[]} rows @param {number} start @param {Decision[]} decisions @param {Array<{ id: string, choice: string }>} sent */
  function keepDecisions(text, rows, start, decisions, sent) {
    const clean = rows.map((r) => String(r).replace(/\r$/, ''));
    const end = start + clean.length - 1;
    const has = new Set(String(text || '').split('\n').map((r) => DECISION.exec(r.replace(/\r$/, ''))?.[1]).filter(Boolean));
    const inRows = (decisions || []).filter((d) => d.line >= start && d.line <= end).sort((a, b) => a.line - b.line);
    const blocks = [];
    for (const [i, d] of inRows.entries()) {
      if (has.has(d.id)) continue;
      const stop = i + 1 < inRows.length ? inRows[i + 1].line - 1 : end;
      const block = clean.slice(d.line - start, stop - start + 1);
      while (block.length && !block[block.length - 1].trim()) block.pop();
      const answer = (sent || []).find((x) => x.id === d.id);
      if (answer) block.push(`**${block.some((r) => /\*\*Recomendado:\*\*/.test(r)) ? 'Escolhido' : 'Chosen'}:** ${answer.choice.replace(/\s+/g, ' ')}`);
      blocks.push(block.join('\n'));
    }
    if (!blocks.length) return text;
    const tail = clean.length && !clean[clean.length - 1].trim() ? '\n' : '';
    return `${String(text || '').replace(/\s+$/, '')}\n\n${blocks.join('\n\n')}${tail}`;
  }

  // the pure part: Node's exports, and the page's DocsDecisions with it (below)
  const pure = { acceptAll, batch, decided, keepDecisions, label, labels, nextOpen, openBySection, parse, recordState, subject, target, valid, whyParams };
  if (typeof module === 'object' && module.exports) {
    module.exports = pure;
    return;
  }

  // ---- the page ---------------------------------------------------------------------------------------
  // #374 "Recording… · usually takes ~1 min" (DocsRun's "<moment> · usually takes ~X"), while the writer records
  const RECORD_USUAL_MS = 60000;
  const recordingText = () => `${t('docs.decisions_recording')} · ${t('docs.run_usual', { duration: g.DocsRun?.duration ? g.DocsRun.duration(RECORD_USUAL_MS) : '1 min' })}`; // i18n-ignore

  /** @param {Decision} d @param {Answers} answers @param {string | null} focus @param {number} count */
  function cardHtml(d, answers, focus, count) {
    const a = answers?.[d.id];
    const chosen = a && Number.isInteger(a.option) ? Number(a.option) : null;
    const isOther = !!a && chosen === null && typeof a.other === 'string';
    const id = esc(d.id);
    const qid = `docs-decision-q-${id}`;
    // #374 each option by its short label, the whole text on demand (its tooltip)
    const names = labels(d.options);
    const option = (/** @type {Option} */ o, /** @type {number} */ i) => `
        <button type="button" class="docs-decision-option" data-testid="docs-decision-option" data-docs-decision="${id}" data-docs-option="${i}"${o.recommended ? ' data-recommended="true"' : ''} aria-pressed="${chosen === i}" title="${esc(o.text)}"><span class="docs-decision-radio" aria-hidden="true"></span><span class="docs-decision-text" data-testid="docs-decision-option-label">${esc(names[i])}</span>${o.recommended ? `<span class="badge docs-decision-rec">${t('docs.decision_recommended')}</span>` : ''}</button>`;
    const other = `
        <button type="button" class="docs-decision-option" data-testid="docs-decision-other" data-docs-decision="${id}" data-docs-option="other" aria-pressed="${isOther}"><span class="docs-decision-radio" aria-hidden="true"></span><span class="docs-decision-text">${t('docs.decision_other')}</span></button>`;
    const field = isOther ? `
        <label class="docs-decision-other-field"><span class="muted small">${t('docs.decision_other_label')}</span>
          <textarea rows="2" class="docs-decision-other-text" data-testid="docs-decision-other-text" data-docs-decision="${id}" placeholder="${esc(t('docs.decision_other_placeholder'))}">${esc(a?.other || '')}</textarea></label>` : '';
    const answered = valid(d, answers);
    // the frame's decided note: an answer is kept here until "Record N decisions" (#374 N: the answered ones) sends it
    const status = answered ? `
        <p class="docs-decision-status" data-testid="docs-decision-status"><span class="docs-decision-dot" aria-hidden="true"></span>${esc(t('docs.decision_staged', { label: t('docs.decisions_record', { count }) }))}</p>` : '';
    return `
      <article class="docs-decision-card" data-testid="docs-decision-card" data-docs-decision="${id}"${answered ? ' data-answered="true"' : ''}${focus === d.id ? ' aria-current="true"' : ''} aria-labelledby="${qid}">
        <p id="${qid}" class="docs-decision-question"><span class="mono docs-decision-id">${id}</span> ${esc(d.question)}</p>
        <div class="docs-decision-options" role="group" aria-labelledby="${qid}">${d.options.map(option).join('')}${other}${field}
        </div>${status}
      </article>`;
  }

  // #374 the decisions' record button: "Record N decisions" (N answered, a partial set), shown once one is answered;
  // "Recording… · usually takes ~1 min" while the writer records
  // busy: another request or the writer starting (its reason in busyWhy), off like the next step
  /** @param {{ count: number, disabled?: boolean, why?: string, recording?: boolean, busy?: boolean, busyWhy?: string } | null | undefined} record */
  /** @param {string} [kind] 'primary': the card's filled step */
  function recordHtml(record, kind = '') {
    if (!record || (!record.recording && !(record.count > 0))) return '';
    const text = record.recording ? recordingText() : t('docs.decisions_record', { count: record.count });
    const why = record.recording ? text : record.busy ? record.busyWhy || '' : record.why || '';
    const off = record.recording || record.busy || record.disabled ? ` disabled title="${esc(why)}"` : '';
    return `<button type="button" class="btn sm${kind ? ` ${kind}` : ''} docs-decisions-record" data-testid="docs-decisions-record" data-docs-decisions-record${off}>${esc(text)}</button>`; // i18n-ignore
  }

  // #374 frame C2: ONE card, the focused decision's (no focus or an unknown one: the first without an answer, else the
  // first), "next" to the following one (the first after the last), the record button and, once recorded, how many
  // went in the writer's single pass. record: { count, disabled, why, recording }; recorded: n decisions just recorded
  // the card's footer (owner, 2026-12-07): ONE filled step, on the right. Another decision of the section still open:
  // "Next: D3" (that one), off with a hint ("Choose an option", "Write your answer" while "Other" has no text) until the
  // shown decision has a valid answer; on the last open one the record button "Record N decisions" (N answered; off with
  // the hint while none is). The record button beside it, secondary, once an answer is kept and it is not the filled one. No
  // "Accept the recommendation" here (an option's click answers; "Accept all recommendations" stays at the top)
  /** @param {Decision[]} decisions @param {Answers} answers @param {Decision} shown @param {any} record */
  function footHtml(decisions, answers, shown, record) {
    const answered = valid(shown, answers);
    const a = answers?.[shown.id];
    const hint = answered ? '' : a && !Number.isInteger(a.option) && typeof a.other === 'string' ? t('docs.decision_write_answer') : t('docs.decision_choose_option');
    const i = decisions.indexOf(shown);
    const order = [...decisions.slice(i + 1), ...decisions.slice(0, Math.max(i, 0))];
    const open = order.find((d) => !valid(d, answers))?.id || null;
    const off = hint ? ` disabled title="${esc(hint)}"` : ''; // i18n-ignore
    if (open) {
      const next = `<button type="button" class="btn sm primary docs-decision-next" data-testid="docs-decision-next" data-docs-decision-next="${esc(open)}"${off}>${esc(t('docs.decision_next', { id: open }))}</button>`; // i18n-ignore
      return `<span class="spacer"></span>${recordHtml(record)}${next}`; // i18n-ignore
    }
    // the last open decision: the record button, filled (a partial set once one answer is kept)
    if (answered || record?.recording || Number(record?.count) > 0) return `<span class="spacer"></span>${recordHtml(record, 'primary')}`; // i18n-ignore
    // nothing answered yet: the record button it leads to, off with the hint
    const count = 1;
    return `<span class="spacer"></span><button type="button" class="btn sm primary docs-decisions-record" data-testid="docs-decisions-record" data-docs-decisions-record${off}>${esc(t('docs.decisions_record', { count }))}</button>`; // i18n-ignore
  }

  /** @param {{ decisions: Decision[], answers: Answers, focus: string | null, record?: any, recorded?: number }} args */
  function cardsHtml({ decisions, answers, focus, record = null, recorded = 0 }) {
    const done = recorded > 0 ? `<p class="small docs-decisions-recorded" data-testid="docs-decisions-recorded" role="status">${esc(t('docs.decisions_recorded', { count: recorded }))}</p>` : '';
    if (!decisions?.length) return done ? `<section class="docs-decisions" data-testid="docs-decisions">${done}</section>` : ''; // i18n-ignore
    const open = nextOpen(decisions, answers);
    const shown = decisions.find((d) => d.id === focus) || decisions.find((d) => d.id === open) || decisions[0];
    const i = decisions.indexOf(shown);
    // the card's note names the record button's N (every answered decision of the document, record.count)
    const count = Number.isInteger(record?.count) ? record.count : decisions.filter((d) => valid(d, answers)).length;
    return `
      <section class="docs-decisions" data-testid="docs-decisions" aria-labelledby="docs-decisions-title">
        <div class="docs-decisions-head">
          <b id="docs-decisions-title" class="docs-decisions-title">${t('docs.decisions_title')}</b>
          <span class="muted small mono docs-decisions-counter">${esc(t('docs.change_counter', { n: i + 1, total: decisions.length }))}</span>
          <button type="button" class="btn sm ghost" data-testid="docs-decisions-accept-all" data-docs-decisions-accept-all title="${esc(t('docs.decisions_accept_all_help'))}">${t('docs.decisions_accept_all')}</button>
        </div>
        ${cardHtml(shown, answers, shown.id, count)}
        <div class="docs-decisions-foot">${footHtml(decisions, answers, shown, record)}</div>
        ${done}
      </section>`; // i18n-ignore
  }

  // the editor's part (docs.js): create(ctx) → { render, click, record, flush }. ctx: { docs (docs.js' state),
  // sectionsOf(o), sectionAt(o, list), renderGate, reload, startWriter, editorError }. The open document's o.answers
  // (the answers given, kept until recorded), o.decisionFocus (the current card), o.pendingDecisions (answers recorded
  // with no run: sent once its writer waits at the edit gate)
  /** @param {any} ctx */
  function create(ctx) {
    const { docs } = ctx;
    /** @param {any} o @returns {Decision[]} */
    const all = (o) => parse(o?.data?.source?.markdown);

    // the chosen section's open decisions (in PT the source's section of the same index); none outside the Edit tab
    // nor on the original, read-only (#332)
    /** @param {any} o */
    function shown(o) {
      if (!o || o.tab !== 'edit' || o.source || o.original) return [];
      const list = all(o);
      if (!list.length) return [];
      const id = sections().split(o.data.source.markdown)[ctx.sectionAt(o, ctx.sectionsOf(o))]?.id;
      return list.filter((d) => d.section === id);
    }

    // the cards' texts in the language read: in PT the translation's decision of the same id (when it has as many
    // options); the batch sent to the writer keeps the source's
    /** @param {any} o @param {Decision[]} list @returns {Decision[]} */
    function readable(o, list) {
      if (o.lang !== 'pt' || !o.data?.translation) return list;
      const pt = new Map(parse(o.data.translation.markdown).map((d) => [d.id, d]));
      return list.map((d) => {
        const tr = pt.get(d.id);
        if (!tr) return d;
        // the translated question always; its options only when it has as many (else the source's)
        return tr.options.length === d.options.length ? { ...d, question: tr.question || d.question, options: tr.options } : { ...d, question: tr.question || d.question };
      });
    }

    // the translation's lines that match the source's `lines` (the first decision to the end of its section): from
    // the block aligned with the first decision to the end of the translation's section of the same index
    /** @param {any} o @param {{ start: number, end: number }} lines */
    function translationLines(o, lines) {
      const md = o.data.source.markdown;
      const tr = o.data.translation?.markdown;
      if (typeof tr !== 'string') return null;
      const first = g.DocModel.alignedLines(md, tr, lines);
      const src = sections().split(md);
      const at = src.findIndex((/** @type {any} */ s) => s.start <= lines.end && lines.end <= s.end);
      const end = sections().split(tr)[at]?.end;
      return first && end && end >= first.start ? { start: first.start, end } : null;
    }

    // "Other"'s text typed: kept, the card marked answered and the next step bar drawn again (not the cards: the
    // field keeps its focus)
    /** @param {Event} e */
    function onInput(e) {
      const o = docs.open;
      const el = /** @type {HTMLTextAreaElement | null} */ (e.target);
      const id = el?.dataset?.docsDecision;
      if (!o || !el || !id || el.tagName !== 'TEXTAREA') return;
      o.answers = { ...(o.answers || {}), [id]: { other: String(el.value || '') } };
      const card = el.closest?.('[data-testid="docs-decision-card"]');
      if (String(el.value || '').trim()) card?.setAttribute('data-answered', 'true'); else card?.removeAttribute('data-answered');
      // the card's footer again ("Next: D3" filled once the text makes it an answer), the field keeping its focus
      const list = shown(o);
      const d = list.find((x) => x.id === id);
      const foot = card?.parentNode?.querySelector?.('.docs-decisions-foot');
      if (d && foot) foot.innerHTML = footHtml(list, o.answers, d, recordFor(o));
      ctx.renderGate();
    }

    // #374 a decision's card shown (a row of the section list, "next", or the next step on a decision not in view): the
    // Edit tab (the cards live there, as reviewNext in docs.js), its section chosen, the focus on the card
    /** @param {any} o @param {Decision} d */
    function reveal(o, d) {
      o.decisionFocus = d.id;
      o.moveDecisionFocus = 'card';
      o.decisionsRecorded = 0;
      o.source = false;
      if (o.tab !== 'edit') ctx.showTab?.('edit');
      if (!shown(o).some((x) => x.id === d.id)) ctx.chooseSection?.(d.section);
      render();
      ctx.renderGate();
    }

    // the record button's state: { count, disabled, why, recording, busy, busyWhy }
    /** @param {any} o */
    function recordFor(o) {
      const answers = o.answers || {};
      const st = recordState(all(o), answers);
      // #374 off, with the next step's reason, while another request runs or the writer starts for these answers
      const busy = !!o.requesting || !!o.answering || !!o.pendingDecisions;
      const busyWhy = o.requesting || o.answering ? t('docs.primary_wait_request') : t('docs.the_writer_is_working');
      return { ...st, why: st.why ? t(st.why, whyParams(all(o), answers)) : '', recording: !!o.recordingDecisions, busy, busyWhy };
    }

    /** @type {string | null} */
    let shownFocus = null; // the focus and the answered decisions the section list last marked
    function render() {
      const o = docs.open;
      const box = $('#docs-decision-box');
      if (!o || !box) return;
      const list = shown(o);
      o.decisionsShown = list.length > 0; // the next step bar's "Record N decisions" (DocsPrimary)
      const answers = o.answers || {};
      const focus = list.some((d) => d.id === o.decisionFocus) ? o.decisionFocus : nextOpen(list, answers) || list[0]?.id || null;
      o.decisionFocus = focus; // #374 the one card shown: the next step's "Accept the recommendation" (DocsPrimary)
      box.innerHTML = cardsHtml({ decisions: readable(o, list), answers, focus, record: recordFor(o), recorded: o.decisionsRecorded || 0 });
      box.oninput = onInput;
      // #374 the section list marks the card's row and moves an answered decision to its "Decided · N" group
      const marks = `${focus}|${all(o).filter((d) => valid(d, answers)).map((d) => d.id).join(',')}`;
      if (marks !== shownFocus) { shownFocus = marks; ctx.renderSections?.(); }
      const move = o.moveDecisionFocus;
      o.moveDecisionFocus = null;
      if (move === 'other') box.querySelector?.(`textarea[data-docs-decision="${focus}"]`)?.focus?.();
      else if (move) box.querySelector?.('[data-testid="docs-decision-card"][aria-current="true"] button')?.focus?.();
    }

    // a click in the editor (`el`: closest(selector) of the click's target): an option, "Other" or Accept all
    // recommendations; true when it was one of them
    /** @param {(sel: string) => any} el */
    function click(el) {
      const o = docs.open;
      if (!o) return false;
      if (el('[data-docs-decisions-record]')) { record(); return true; } // #374 the answered ones, a partial set
      if (el('[data-docs-decision-accept]')) { acceptRecommendation(); return true; } // the card's own step
      // #374 the card's "next" or a decision's row in the section list: that decision's card (its section chosen first)
      const to = el('[data-docs-decision-next]')?.dataset?.docsDecisionNext || el('[data-docs-decision-row]')?.dataset?.docsDecisionRow;
      if (to) {
        const d = all(o).find((x) => x.id === to);
        if (d) reveal(o, d);
        return true;
      }
      if (el('[data-docs-decisions-accept-all]')) {
        o.answers = acceptAll(all(o), o.answers || {});
        o.decisionFocus = nextOpen(shown(o), o.answers) || o.decisionFocus;
        o.moveDecisionFocus = 'card';
      } else {
        const opt = el('[data-docs-option]');
        const id = opt?.dataset?.docsDecision;
        if (!id) return false;
        const prev = (o.answers || {})[id];
        const other = opt.dataset.docsOption === 'other';
        o.answers = { ...(o.answers || {}), [id]: other ? { other: typeof prev?.other === 'string' ? prev.other : '' } : { option: Number(opt.dataset.docsOption) } };
        // "Other" keeps the card for its text; an option moves on to the next unanswered decision
        o.decisionFocus = other ? id : nextOpen(shown(o), o.answers, id);
        o.moveDecisionFocus = other ? 'other' : 'card';
      }
      render();
      ctx.renderGate();
      return true;
    }

    // the ONE writer turn of `answers`: the lines from the first decision to the end of its section replaced, one
    // commit whose subject is a chosen option (it enters reviewed, #326)
    /** @param {any} o @param {Answers} answers */
    async function send(o, answers) {
      const list = all(o);
      const b = batch(list, answers);
      if (!b.length || !o.gate?.edit || !o.runId) return;
      const md = o.data.source.markdown;
      const ids = new Set(b.map((x) => x.id));
      const chosen = list.filter((d) => ids.has(d.id));
      const ends = sections().split(md).filter((/** @type {any} */ s) => chosen.some((d) => d.section === s.id)).map((/** @type {any} */ s) => s.end);
      const lines = { start: Math.min(...chosen.map((d) => d.line)), end: Math.max(...ends) };
      const commitSubject = subject(list, answers);
      const prompt = [
        request(list, answers),
        `Lines ${lines.start}-${lines.end} of ${o.data.source.file}:`,
        md.split('\n').slice(lines.start - 1, lines.end).join('\n'),
        // #374 a partial set: the decisions not named in the request stay open, as written
        'Record only the decisions named above; leave every other decision of these lines open, exactly as written.',
        'Answer source_text with the lines that replace these lines, translation_text with the same lines in Português (Brasil), reply with one sentence.',
      ].join('\n');
      o.messages = [...o.messages, { role: 'user', text: b.map((x) => `${x.id}: ${x.choice}`).join('\n'), ts: new Date().toISOString() }];
      docs.chat?.setMessages?.(o.messages);
      o.requesting = true;
      o.recordingDecisions = true; // #374 "Recording… · usually takes ~1 min" on the record button and the next step
      o.decisionsRecorded = 0;
      render();
      ctx.renderGate();
      try {
        const turn = await api.requestEdit(o.runId, o.gate.approval_id, prompt, undefined, b);
        const out = turn?.output || {};
        if (typeof out.source_text !== 'string') throw new Error(t('docs.the_writer_gave_no_text'));
        const tr = translationLines(o, lines);
        // #374 a decision the writer's text dropped comes back (the recorded ones with their choice, the rest open)
        const text = keepDecisions(out.source_text, md.split('\n').slice(lines.start - 1, lines.end), lines.start, list, b);
        const done = await api.applyDocRequest(docs.projectId, o.item, o.doc, `req-${Date.now()}`, commitSubject, { lines, text },
          tr && typeof out.translation_text === 'string' ? { lines: tr, text: out.translation_text } : null, o.runId);
        if (docs.open !== o) return;
        o.problems = done?.problems || [];
        o.messages = [...o.messages, { role: 'agent', text: out.reply || turn.text || '', ts: new Date().toISOString() }];
        docs.chat?.setMessages?.(o.messages);
        // only the answers sent leave: one given while the writer recorded stays for the next record
        o.answers = Object.fromEntries(Object.entries(o.answers || {}).filter(([id]) => !ids.has(id)));
        o.decisionFocus = null;
        o.requesting = false;
        o.recordingDecisions = false;
        o.decisionsRecorded = b.length; // #374 "N decisions recorded in a single pass", until the next decision click
        await ctx.reload();
      } catch (e) {
        o.messages = o.messages.slice(0, -1);
        docs.chat?.setMessages?.(o.messages);
        ctx.editorError(errMsg(e));
      } finally {
        if (o.requesting || o.recordingDecisions) { o.requesting = false; o.recordingDecisions = false; render(); ctx.renderGate(); }
      }
    }

    // #374 the next step "Accept the recommendation": the shown decision answered with its recommended option (nothing
    // goes to the writer), the card moving on to the next decision without an answer. A step naming a decision not on
    // screen (the shown one answered, or no card in view) first shows that decision's card, answering nothing
    function acceptRecommendation() {
      const o = docs.open;
      if (!o) return;
      const list = all(o);
      const d = list.find((x) => x.id === target(list, o.answers || {}, o.decisionFocus));
      if (!d || !d.options.some((x) => x.recommended)) return;
      const onScreen = d.id === o.decisionFocus && shown(o).some((x) => x.id === d.id);
      if (!onScreen) { reveal(o, d); return; }
      o.answers = acceptAll([d], o.answers || {});
      const next = list.find((x) => x.id === nextOpen(list, o.answers, d.id));
      if (next) { reveal(o, next); return; }
      o.moveDecisionFocus = 'card';
      o.decisionsRecorded = 0;
      render();
      ctx.renderGate();
    }

    // "Record N decisions": every answer in one pass; a document no run is writing gets its writer first (the
    // answers kept in o.pendingDecisions until its edit gate, flush)
    async function record() {
      const o = docs.open;
      if (!o || o.requesting || o.answering || recordState(all(o), o.answers || {}).disabled) return;
      if (o.gate?.edit && o.runId) { await send(o, o.answers); return; }
      if (o.runId || o.starting || o.gate) return;
      o.pendingDecisions = { answers: o.answers };
      render(); // #374 the record button off, with its reason, while the writer starts
      await ctx.startWriter();
      // no run (no folder, startRun failed, the ended run's work kept): nothing waits for the answers
      if (!o.runId && o.pendingDecisions) { o.pendingDecisions = null; render(); ctx.renderGate(); }
    }

    // the writer waits at the edit gate: the answers recorded with no run are sent now
    async function flush() {
      const o = docs.open;
      if (!o?.pendingDecisions || !o.gate?.edit || !o.runId) return;
      const { answers } = o.pendingDecisions;
      o.pendingDecisions = null;
      await send(o, answers);
    }

    return { acceptRecommendation, click, flush, record, render };
  }

  g.DocsDecisions = { ...pure, cardsHtml, create, recordingText };
})(typeof window !== 'undefined' ? window : globalThis);
