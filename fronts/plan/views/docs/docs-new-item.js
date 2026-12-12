/* global api, $, esc, t, errMsg */
// #319 Documents screen (views/docs/docs.js): the New item composer on top of the list (frozen mockup
// documentos-proposta@2026-12-06), drawn into #docs-new-item (data-moment="idea"): "What is the idea?" with one large
// box, three example chips that fill it, the title suggested from the idea (#363 a few words summing it up, suggest();
// editable) with its dated folder under it (<folder>/<today>-<slug>/, DocModel.localDay/itemName), where to start
// (Intent recommended, Spec, Plan) with one line about the chosen one, "+ Reference screen" (a later phase, disabled)
// and "Several writers" (write-doc's Arena mode, #648: writers "3", 2 to 5 once on), the estimate (time and cost) of the
// chosen start, #364 the "Create another" checkbox and the button that names what it does, disabled without an idea.
// #364 (owner, 2026-12-06) starting a document opens it: the new item's editor at once (hooks.open, the writer working
// there until its draft arrives); with "Create another" checked the person stays on the list and the composer stays
// open and empty (the idea and the title cleared, the start kept) for the next item. The box keeps its choice for the
// app's session (this module's state), so several items in a row keep it checked; the last item started is pinned
// first in the list (pinned()).
// Start goes through docs.js's runWriter (hooks.start), the list is read again (hooks.changed). Uses app.js globals
// ($, esc, t, errMsg), DocModel and I18n. Browser: window.DocsNewItem.
// #333 an intent starts with the interview ("Start with an interview", recommended and preselected) or "Write directly"
// (DocsInterview.HOW, shown only while Intent is chosen, kept between items); the interview goes to write-doc as
// req.interview, and ideaOf(item) gives the interview the idea an item was started from.
// #568 (proposal documents-simple-flow) a new idea starts directly: "Write directly" is the default, the interview's
// choice waits under the quiet "More options" toggle (docs-new-more, aria-expanded), no "Recommended" badge.
(() => {
  const STARTS = ['intent', 'spec', 'plan'];
  // #648 Several writers: write-doc's Arena mode, two to five writers (three by default, as the old side panel)
  const WRITER_COUNTS = ['2', '3', '4', '5'];
  const SEVERAL_WRITERS = '3';
  // a first draft's time (minutes) and cost (US$) per start (spec.md, Points of attention › Cost)
  const ESTIMATES = { intent: [2, 3, 0.3, 1], spec: [4, 6, 1, 3], plan: [3, 5, 0.5, 2] };
  // #366 the reviewer runs right after the draft (the draft comes out reviewed): its time and cost join the estimate
  const REVIEW_ESTIMATE = [1, 2, 0.2, 0.5];
  const CHIPS = [1, 2, 3];
  // the composer's state: the idea and title typed, the start chosen, #364 another (Create another), busy while the
  // run starts with the run's first events kept in early (the editor replays them), pinned the last item started
  // #333 how the interview or writing directly (an intent), ideas the idea each item was started from
  const HOW = window.DocsInterview.HOW;
  // #568 a new idea writes directly (HOW[1]); the interview waits under "More options" (moreOpen)
  const c = { idea: '', title: '', titleEdited: false, start: 'intent', how: HOW[1], moreOpen: false, writers: false, writerCount: SEVERAL_WRITERS, another: false, busy: false, error: '', early: [], pinned: null, ideas: {} };
  let hooks = { start: async () => null, changed: async () => {}, open: async () => {}, folder: () => 'docs/work', items: () => [] };

  const root = () => $('#docs-new-item');
  const model = () => window.DocModel;
  const word = (doc) => t(`docs.start_${doc}`);

  // #363 the title suggested from the idea sums it up: its first clause without the "I want to…" / "Quero…" opening,
  // six words at most, cut at a word boundary and never ending in a preposition, an article or a conjunction
  // (English and Portuguese, the languages the owner writes ideas in), capitalised
  const TITLE_WORDS = 6;
  const OPENING = /^(?:(?:eu|n[oó]s|i|we)\s+)?(?:quero|queria|queremos|gostaria\s+de|gostar[ií]amos\s+de|preciso|precisamos|vamos|want\s+to|would\s+like\s+to|need\s+to)\s+|^(?:i'd|we'd)\s+like\s+to\s+|^let'?s\s+/i;
  const LEADING = new Set('de que that to'.split(' '));
  const DANGLING = new Set(('a à ao aos as às até cada com como da das de do dos e em entre essa esse esta este isso meu meus minha minhas na nas no nos '
    + 'nossa nosso num numa o onde os ou para pela pelas pelo pelos por pra pro que se sem seu seus sobre sua suas um uma '
    + 'about all an and as at but by each every for from how if in into its my of on onto or our over so some than that the '
    + 'their these this those to when where which with your').split(' '));
  const key = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  function suggest(idea) {
    const clause = String(idea || '').trim().split(/[.,;:!?\n]/)[0].trim();
    let words = clause.replace(OPENING, '').split(/\s+/).filter(Boolean);
    while (words.length > 1 && LEADING.has(key(words[0]))) words.shift();
    words = words.slice(0, TITLE_WORDS);
    while (words.length > 1 && DANGLING.has(key(words.at(-1)))) words.pop();
    const title = (words.length ? words : clause.split(/\s+/).slice(0, TITLE_WORDS)).join(' ');
    return title ? title[0].toUpperCase() + title.slice(1) : '';
  }
  const title = () => (c.titleEdited ? c.title : suggest(c.idea)).trim();
  const folder = () => `${String(hooks.folder() || 'docs/work').replace(/\/+$/, '')}/${model().localDay()}-${model().itemName(title())}/`;
  const cost = (usd) => window.I18n?.formatCost ? window.I18n.formatCost(usd) : usd.toFixed(2);
  function estimate(doc) {
    const [min, max, low, high] = (ESTIMATES[doc] || ESTIMATES.intent).map((n, i) => n + REVIEW_ESTIMATE[i]);
    return t('docs.new_estimate', { time: t('docs.new_minutes', { min, max }), cost: `${cost(low)}–${cost(high)}` });
  }
  const howShown = () => c.start === 'intent' && c.moreOpen; // #568 under "More options"
  const writersLabel = () => t(c.writers ? 'docs.new_writers_on' : 'docs.new_writers_off');

  function ideaHtml() {
    const start = (doc) => `
            <button type="button" role="radio" class="docs-new-start-choice${c.start === doc ? ' active' : ''}" aria-checked="${c.start === doc}" data-testid="docs-new-start-${doc}" data-docs-start="${doc}">${word(doc)}<small>${t(`docs.start_${doc}_note`)}</small></button>`;
    const how = (id) => `
            <button type="button" role="radio" class="docs-new-start-choice${c.how === id ? ' active' : ''}" aria-checked="${c.how === id}" data-testid="docs-new-how-${id}" data-docs-how="${id}">${t(`docs.interview_how_${id}`)}<small>${t(`docs.interview_how_${id}_desc`)}</small></button>`;
    return `
        <div class="docs-new-head">
          <h2 id="docs-new-heading">${t('docs.new_what_is_the_idea')}</h2>
          <span class="muted small docs-new-hint">${t('docs.new_idea_help')}</span>
        </div>
        <label class="sr-only" for="docs-new-idea">${t('docs.new_the_idea')}</label>
        <textarea id="docs-new-idea" data-testid="docs-new-idea" rows="3" maxlength="2000" placeholder="${esc(t('docs.new_idea_placeholder'))}">${esc(c.idea)}</textarea>
        <div class="docs-new-chips">${CHIPS.map((n) => `<button type="button" class="docs-new-chip" data-testid="docs-new-chip" data-idea="${esc(t(`docs.new_chip_${n}`))}">${esc(t(`docs.new_chip_${n}`))}</button>`).join('')}</div>
        <div class="docs-new-grid">
          <div class="docs-new-field">
            <label class="docs-new-label" for="docs-new-title">${t('docs.new_title')} <span class="muted">· ${t('docs.new_suggested')}</span></label>
            <input type="text" id="docs-new-title" data-testid="docs-new-title" maxlength="200" autocomplete="off" value="${esc(title())}" />
            <span id="docs-new-folder" class="mono muted small docs-new-folder" data-testid="docs-new-folder">${esc(folder())}</span>
          </div>
          <div class="docs-new-field">
            <span class="docs-new-label" id="docs-new-where">${t('docs.new_where_to_start')}</span>
            <div class="docs-new-starts" role="radiogroup" aria-labelledby="docs-new-where">${STARTS.map(start).join('')}</div>
            <span id="docs-new-start-help" class="muted small" data-testid="docs-new-start-help">${t(`docs.start_${c.start}_help`)}</span>
          </div>
        </div>
        <div class="docs-new-field docs-new-how" id="docs-new-how"${howShown() ? '' : ' hidden'}>
          <span class="docs-new-label" id="docs-new-how-title">${t('docs.interview_how_title')}</span>
          <div class="docs-new-starts" role="radiogroup" aria-labelledby="docs-new-how-title">${HOW.map(how).join('')}</div>
        </div>
        <p id="docs-new-error" class="error small" role="alert">${esc(c.error)}</p>
        <div class="docs-new-foot">
          <div class="docs-new-extras">
            <button type="button" id="docs-new-more" class="btn ghost" data-testid="docs-new-more" aria-controls="docs-new-how" aria-expanded="${c.moreOpen}"${c.start === 'intent' ? '' : ' hidden'}>${t('docs.more_options')}</button>
            <button type="button" id="docs-new-screen-add" class="btn" data-testid="docs-new-screen-add" disabled title="${esc(t('docs.later_phase'))}">${t('docs.new_reference_screen')}</button>
            <button type="button" id="docs-new-writers" class="btn" data-testid="docs-new-writers" aria-pressed="${c.writers}" title="${esc(t('docs.several_writers_help'))}">${writersLabel()}</button>
            ${c.writers ? `<div class="seg sm" role="radiogroup" aria-label="${esc(t('docs.new_writers_count'))}" data-testid="docs-new-writer-count">${WRITER_COUNTS.map((n) => `<button type="button" role="radio" class="${c.writerCount === n ? 'active' : ''}" aria-checked="${c.writerCount === n}" data-writer-count="${n}">${n}</button>`).join('')}</div>` : ''}
          </div>
          <div class="docs-new-go">
            <span id="docs-new-estimate" class="docs-new-estimate" data-testid="docs-new-estimate">${esc(estimate(c.start))}</span>
            <label class="docs-new-another" title="${esc(t('docs.new_create_another_help'))}"><input type="checkbox" id="docs-new-another" data-testid="docs-new-another"${c.another ? ' checked' : ''} />${t('docs.new_create_another')}</label>
            <button type="button" id="docs-new-start" class="btn primary docs-new-big" data-testid="docs-new-start"${c.idea.trim() && !c.busy ? '' : ' disabled'}>${t(`docs.new_write_${c.start}`)}</button>
          </div>
        </div>`;
  }

  // the composer drawn again (the screen shown, the language, an item started, a toggle)
  function render() {
    const el = root();
    if (!el) return;
    el.dataset.moment = 'idea';
    el.setAttribute('data-moment', 'idea');
    el.innerHTML = ideaHtml();
    sync();
  }

  // the composer's live parts, kept in step with what is typed (the boxes are never drawn again while typing)
  function sync() {
    const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
    const idea = $('#docs-new-idea');
    if (idea && idea.value !== c.idea) idea.value = c.idea;
    const box = $('#docs-new-title');
    if (box && !c.titleEdited && box.value !== title()) box.value = title(); // what the owner types stays as typed
    set('#docs-new-folder', folder());
    set('#docs-new-start-help', t(`docs.start_${c.start}_help`));
    set('#docs-new-estimate', estimate(c.start));
    set('#docs-new-error', c.error);
    const go = $('#docs-new-start');
    if (go) { go.textContent = t(`docs.new_write_${c.start}`); go.disabled = !c.idea.trim() || c.busy; }
    for (const doc of STARTS) {
      const b = document.querySelector(`#docs-new-item [data-docs-start="${doc}"]`);
      if (b && b.setAttribute) { b.setAttribute('aria-checked', String(c.start === doc)); b.classList?.toggle('active', c.start === doc); }
    }
    const howBox = $('#docs-new-how'); // #333 an intent's way to start
    if (howBox) howBox.hidden = !howShown();
    const more = $('#docs-new-more'); // #568
    if (more && more.setAttribute) { more.hidden = c.start !== 'intent'; more.setAttribute('aria-expanded', String(c.moreOpen)); }
    for (const id of HOW) {
      const b = document.querySelector(`#docs-new-item [data-docs-how="${id}"]`);
      if (b && b.setAttribute) { b.setAttribute('aria-checked', String(c.how === id)); b.classList?.toggle('active', c.how === id); }
    }
    const w = $('#docs-new-writers');
    if (w) { w.setAttribute('aria-pressed', String(c.writers)); w.textContent = writersLabel(); }
  }

  function onInput(e) {
    const id = e.target?.id || e.target?.dataset?.testid;
    if (id === 'docs-new-idea') { c.idea = String(e.target.value || ''); c.error = ''; sync(); }
    if (id === 'docs-new-title') {
      c.title = String(e.target.value || '');
      c.titleEdited = !!c.title.trim(); // emptied: the suggestion again
      sync();
    }
  }

  async function start() {
    const name = model().itemName(title());
    if (!c.idea.trim() || c.busy) return;
    if (!name) { c.error = t('docs.give_the_item_a_title'); sync(); return; }
    // #182 the folder is today's date and the name; an item of the same name, whatever its date, exists already
    if ((hooks.items() || []).some((it) => model().itemLabel(it.item) === name)) { c.error = t('docs.an_item_with_this_name_exists', { item: name }); sync(); return; }
    const req = { item: model().datedItem(name), doc: c.start, title: title(), prompt: c.idea.trim(), writers: c.writers ? c.writerCount : null, interview: c.start === 'intent' && c.how === 'interview' };
    c.ideas[req.item] = req.prompt; // #333 the interview shows the idea
    c.busy = true;
    c.error = '';
    c.early = [];
    sync();
    let out = null;
    try {
      out = await hooks.start(req);
    } catch (e) { c.error = errMsg(e); }
    c.busy = false;
    const events = c.early.splice(0).filter((x) => x.run_id === out?.runId);
    if (!out?.runId) { sync(); return; } // refused, or the owner kept an ended run's work
    // #364 the composer empty again for the next item, the start and "Create another" kept
    Object.assign(c, { idea: '', title: '', titleEdited: false, pinned: req.item });
    render();
    if (!c.another) { await hooks.open(req.item, req.doc, out.runId, { creating: true, title: req.title, events }); return; }
    await hooks.changed();
    $('#docs-new-idea')?.focus?.();
  }

  // the run's first events, sent before startRun answers: kept for the editor that opens on it
  function onRunEvent(ev) {
    if (ev && c.busy) c.early.push(ev);
  }

  async function onClick(e) {
    const at = (sel) => e.target?.closest?.(sel) || null;
    const choice = at('[data-docs-start]');
    if (choice) { c.start = STARTS.includes(choice.dataset.docsStart) ? choice.dataset.docsStart : 'intent'; return sync(); }
    const how = at('[data-docs-how]'); // #333
    if (how) { c.how = HOW.includes(how.dataset.docsHow) ? how.dataset.docsHow : HOW[1]; return sync(); }
    if (at('#docs-new-more')) { c.moreOpen = !c.moreOpen; return sync(); } // #568 the interview's choice shown or hidden
    const chip = at('[data-idea]');
    if (chip) {
      c.idea = chip.dataset.idea || '';
      c.error = '';
      sync();
      return $('#docs-new-idea')?.focus?.();
    }
    // render() replaces the composer's markup: the keyboard focus goes back to the control just used
    if (at('#docs-new-writers')) { c.writers = !c.writers; render(); return $('#docs-new-writers')?.focus?.(); }
    const count = at('[data-writer-count]');
    if (count) {
      c.writerCount = WRITER_COUNTS.includes(count.dataset.writerCount) ? count.dataset.writerCount : SEVERAL_WRITERS;
      render();
      return $(`[data-writer-count="${c.writerCount}"]`)?.focus?.();
    }
    // #364 the box's own state after the click (a click on its label reaches the box too)
    const another = at('#docs-new-another');
    if (another) { c.another = !!another.checked; return undefined; }
    if (at('#docs-new-start')) return start();
    return undefined;
  }

  // wires the composer once (docs.js's mount); `h` { start(req) → { runId }, changed(), open(item, doc, runId,
  // { creating, title, events }) the new item's editor, folder() the documents folder, items() the listed items }
  function mount(h) {
    hooks = { ...hooks, ...h };
    const el = root();
    if (!el) return;
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    api.onEvent?.((ev) => { onRunEvent(ev); });
    render();
  }

  window.DocsNewItem = {
    ideaOf: (item) => c.ideas[item] || '',
    mount,
    onRunEvent,
    pinned: () => c.pinned,
    render,
    setIdea: (item, idea) => { c.ideas[item] = String(idea || ''); }, // #333 an item's idea (the screenshot demo's)
  };
})();
