// @ts-check
// The app's one question component (#591): wherever a person decides (an import, a run's gate, a writer's
// doubts, a setting's "How it works"), the screen draws this instead of its own form, so one adjustment
// reaches every screen. It receives data and returns the choice; it knows nothing of who asks.
// - markup(spec, uid?) → the component's HTML, a pure function of `spec` (`uid` makes its ids unique; mount
//   gives one per instance). spec = { title, options: [{ id, icon, label, line, usualName, howItWorks }],
//   recommended: { id, reason }, readyQuestions: [{ question, answer, offer? }], ask: async (text) →
//   answer, mainButton: { label }, onChoose(id) }. An answer is a string, or { text, offer: optionId }:
//   the Oracle offers to mark that option, a "Mark <label>" button under its answer that selects it
//   (never chooses). onChoose and choice() give the option's own id (a number stays a number).
//   Every part may be left out: no title, no recommended mark,
//   no usual name, no "How it works", no Oracle (its column shows only with a reason, ready questions or
//   `ask`), no line to write in (no `ask`: no AI connected), no main button.
// - The options are cards in a role="radiogroup" named by the title: an icon (Icons.icon, an unknown name
//   draws an empty icon), the label, the recommended mark (readable text), one line, the usual name in
//   small letters, and "How it works", a button that opens its explanation in place, inside the card
//   (it never chooses the option; Esc closes it). Each option is named by its label and described by its
//   recommended mark and its line (aria-describedby). Roving tabindex: arrows move between the options,
//   Space selects the focused one, Enter selects it and calls onChoose(id); a click selects; the main
//   button calls onChoose(choice) and stays disabled until something is chosen (nothing is preselected:
//   the recommended one is marked, the person picks).
// - The Oracle beside them: its face (Robots' oracle, decoration, aria-hidden) and its balloons in an
//   aria-live area. What was said (data-kind="reason", the recommendation's why), what was asked
//   ("asked", the person's side), what was answered ("answer") and what failed ("error") are balloons,
//   never buttons; what may still be clicked are the ready questions (buttons, hidden once asked) and the
//   ask line. A ready question answers from the data, with no AI; a typed one goes to `spec.ask`; when it
//   throws, an error balloon says so and the rest keeps working.
// - One Oracle balloon at a time in the whole app: the question whose Oracle spoke last (on mount with a
//   reason, on a ready or typed question) shows its balloons; the others' balloon areas are hidden.
// - mount(container, spec) → { choice(), destroy() }: draws the component in `container` and wires it
//   (listeners on its root only); destroy removes it, its listeners and its turn to speak (an answer
//   arriving after destroy, or after another mount replaced it, is dropped). The keys it handles (Esc
//   on an open "How it works", Enter/Space on an option, Enter in the ask line) do not reach the host.
//   While `ask` runs the face draws the thinking Oracle.
// The look is question.css. Browser: window.Question; Node: module.exports (markup only needs no DOM).
(function (root) {
  const isNode = typeof module === 'object' && module.exports;
  const t = (...a) => (isNode ? require('@craftorio/shared/i18n') : root.I18n)?.t(...a) ?? a[0];
  const icon = (name) => (isNode ? require('./icons.js') : root.Icons)?.icon(name) ?? '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const OPTION = '[data-testid="question-option"]';
  const HOW = '[data-testid="question-how"]';

  const hasOracle = (spec) => !!(spec.recommended?.reason || spec.readyQuestions?.length || typeof spec.ask === 'function');

  // the option a data attribute names, with its original id (a number stays a number)
  const optionOf = (spec, attr) => (spec.options || []).find((o) => String(o.id) === String(attr));

  // offer: an option the Oracle offers to mark from its answer, drawn as a button under the answer
  function balloonHtml(kind, text, offer) {
    const head = kind === 'reason' ? `<span class="question-balloon-head">${esc(t('question.oracle_why'))}</span>` : '';
    const btn = offer
      ? `<button type="button" class="btn sm question-offer" data-testid="question-offer" data-option-id="${esc(offer.id)}">${esc(t('question.offer', { option: offer.label ?? offer.id }))}</button>`
      : '';
    return `<div class="question-balloon question-balloon-${kind}" data-testid="question-balloon" data-kind="${kind}">${head}<p class="question-balloon-text">${esc(text)}</p>${btn}</div>`;
  }

  function optionHtml(o, i, spec, uid) {
    const recommended = spec.recommended?.id != null && spec.recommended.id === o.id;
    const focusId = spec.recommended?.id != null && spec.options.some((x) => x.id === spec.recommended.id) ? spec.recommended.id : spec.options[0]?.id;
    const bodyId = `${uid}-how-${i}`;
    const how = o.howItWorks
      ? `<button type="button" class="link-btn question-how" data-testid="question-how" aria-expanded="false" aria-controls="${bodyId}">${icon('help')}<span>${esc(t('question.how_it_works'))}</span></button>`
        + `<p class="question-how-body" id="${bodyId}" data-testid="question-how-body" hidden>${esc(o.howItWorks)}</p>`
      : '';
    const labelId = `${uid}-label-${i}`;
    const recId = `${uid}-rec-${i}`;
    const lineId = `${uid}-line-${i}`;
    // the radio's name is its label only, not its "How it works" nor the opened explanation; its
    // description is the recommended mark and its one line
    const described = [recommended && recId, o.line && lineId].filter(Boolean).join(' ');
    return `<div class="question-option${recommended ? ' is-recommended' : ''}" role="radio" aria-checked="false" aria-labelledby="${labelId}"`
      + `${described ? ` aria-describedby="${described}"` : ''} tabindex="${o.id === focusId ? 0 : -1}"`
      + ` data-testid="question-option" data-option-id="${esc(o.id)}">`
      + (o.icon ? `<span class="question-option-icon" aria-hidden="true">${icon(o.icon)}</span>` : '<span class="question-option-icon" aria-hidden="true"></span>')
      + '<div class="question-option-text">'
      + `<div class="question-option-head"><span class="question-option-label" id="${labelId}">${esc(o.label)}</span>`
      + (recommended ? `<span class="question-recommended" id="${recId}" data-testid="question-recommended">${icon('circle-check')}<span>${esc(t('question.recommended'))}</span></span>` : '')
      + '</div>'
      + (o.line ? `<p class="question-option-line" id="${lineId}">${esc(o.line)}</p>` : '')
      + (o.usualName ? `<p class="question-usual-name" data-testid="question-usual-name">${esc(o.usualName)}</p>` : '')
      + how
      + '</div></div>';
  }

  function oracleHtml(spec) {
    if (!hasOracle(spec)) return '';
    const face = root.Robots?.svg ? root.Robots.svg('oracle', 'idle', { bubble: false, plaque: '' }) : '';
    const ready = (spec.readyQuestions || []).map((r, i) => `<button type="button" class="btn sm question-ready" data-testid="question-ready" data-ready-index="${i}">${esc(r.question)}</button>`).join('');
    const ask = typeof spec.ask === 'function'
      ? '<div class="question-ask">'
        + `<input type="text" class="question-ask-input" data-testid="question-ask-input" placeholder="${esc(t('question.ask_placeholder'))}" aria-label="${esc(t('question.ask_placeholder'))}" />`
        + `<button type="button" class="btn sm question-ask-send" data-testid="question-ask-send" disabled>${esc(t('question.ask_send'))}</button>`
        + '</div>'
      : '';
    return '<aside class="question-oracle-col">'
      + `<span class="oracle-avatar question-oracle" data-testid="question-oracle" aria-hidden="true">${face}</span>`
      + '<div class="question-oracle-talk">'
      + `<div class="question-balloons" data-testid="question-balloons" aria-live="polite">${spec.recommended?.reason ? balloonHtml('reason', spec.recommended.reason) : ''}</div>`
      + (ready ? `<div class="question-ready-list">${ready}</div>` : '')
      + ask
      + '</div></aside>';
  }

  function markup(spec = {}, uid = 'question') {
    const options = spec.options || [];
    const titleId = `${uid}-title`;
    const title = spec.title ? `<h3 class="question-title" id="${titleId}" data-testid="question-title">${esc(spec.title)}</h3>` : '';
    const main = spec.mainButton
      ? `<div class="question-foot"><button type="button" class="btn primary question-main" data-testid="question-main" disabled>${esc(spec.mainButton.label || t('question.continue'))}</button></div>`
      : '';
    return `<section class="question" data-testid="question">${title}`
      + `<div class="question-body${hasOracle(spec) ? '' : ' no-oracle'}">`
      + `<div class="question-options" role="radiogroup"${title ? ` aria-labelledby="${titleId}"` : ''}>${options.map((o, i) => optionHtml(o, i, { ...spec, options }, uid)).join('')}</div>`
      + oracleHtml(spec)
      + `</div>${main}</section>`;
  }

  // ---- one Oracle balloon at a time --------------------------------------------------------------------
  let speaking = null; // the mounted question whose Oracle spoke last
  function speak(inst) {
    if (speaking && speaking !== inst) speaking.silence();
    speaking = inst;
    inst.unsilence();
  }

  let seq = 0;
  function mount(container, spec = {}) {
    const uid = `question-${++seq}`;
    container.innerHTML = markup(spec, uid);
    const el = container.querySelector('[data-testid="question"]');
    const balloons = el.querySelector('[data-testid="question-balloons"]');
    const input = el.querySelector('[data-testid="question-ask-input"]');
    const send = el.querySelector('[data-testid="question-ask-send"]');
    const main = el.querySelector('[data-testid="question-main"]');
    const face = el.querySelector('[data-testid="question-oracle"]');
    let chosen = null;
    let pending = false;
    let destroyed = false; // an answer arriving after destroy must not take the turn from a live question

    const options = () => [...el.querySelectorAll(OPTION)];
    const inst = {
      silence() { if (balloons) balloons.hidden = true; },
      unsilence() { if (balloons) balloons.hidden = false; },
    };
    // an answer is a string or { text, offer: optionId } (the Oracle offers to mark that option)
    const gone = () => destroyed || el.isConnected === false; // destroyed, or replaced by another mount
    const say = (kind, said) => {
      if (gone()) return;
      const text = said && typeof said === 'object' ? said.text : said;
      const offer = said && typeof said === 'object' && said.offer != null ? optionOf(spec, said.offer) : null;
      balloons.insertAdjacentHTML('beforeend', balloonHtml(kind, String(text ?? ''), offer));
      speak(inst);
    };
    const drawFace = (state) => {
      if (face && root.Robots?.svg) face.innerHTML = root.Robots.svg('oracle', state, { bubble: false, plaque: '' });
    };

    function select(opt) {
      const attr = opt.getAttribute('data-option-id');
      chosen = optionOf(spec, attr)?.id ?? attr;
      for (const o of options()) {
        o.setAttribute('aria-checked', String(o === opt));
        o.setAttribute('tabindex', o === opt ? '0' : '-1');
      }
      if (main) main.disabled = false;
    }
    function moveTo(opt) {
      for (const o of options()) o.setAttribute('tabindex', o === opt ? '0' : '-1');
      opt.focus();
    }
    function toggleHow(btn, open) {
      const body = btn.parentNode.querySelector('[data-testid="question-how-body"]');
      const on = open ?? btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(on));
      if (body) body.hidden = !on;
    }
    async function sendTyped() {
      const text = (input?.value || '').trim();
      if (!text || pending) return;
      input.value = '';
      send.disabled = true;
      say('asked', text);
      pending = true;
      drawFace('thinking');
      balloons.setAttribute('aria-busy', 'true');
      let answer;
      try {
        answer = await spec.ask(text);
      } catch (err) {
        say('error', t('question.ai_failed', { error: err?.message || String(err) }));
        return;
      } finally {
        // only destroy skips this: a question hidden by its screen (off the page) comes back usable
        if (!destroyed) {
          pending = false;
          drawFace('idle');
          balloons.removeAttribute('aria-busy');
          if (send) send.disabled = !input.value.trim();
        }
      }
      say('answer', answer);
    }

    const onClick = (e) => {
      const how = e.target.closest?.(HOW);
      if (how && el.contains(how)) { toggleHow(how); return; }
      const ready = e.target.closest?.('[data-testid="question-ready"]');
      if (ready && el.contains(ready)) {
        const r = spec.readyQuestions?.[Number(ready.getAttribute('data-ready-index'))];
        if (!r) return;
        ready.hidden = true; // asked: it moves into the balloons
        say('asked', r.question);
        say('answer', r.offer != null ? { text: r.answer, offer: r.offer } : r.answer);
        return;
      }
      const offer = e.target.closest?.('[data-testid="question-offer"]');
      if (offer && el.contains(offer)) {
        const opt = options().find((o) => o.getAttribute('data-option-id') === offer.getAttribute('data-option-id'));
        if (opt) { select(opt); opt.focus(); }
        return;
      }
      if (e.target.closest?.('[data-testid="question-ask-send"]')) { sendTyped(); return; }
      if (e.target.closest?.('[data-testid="question-main"]')) { if (chosen != null) spec.onChoose?.(chosen); return; }
      const opt = e.target.closest?.(OPTION);
      if (opt && el.contains(opt)) select(opt);
    };
    const onKey = (e) => {
      const how = e.target.closest?.(HOW);
      if (e.key === 'Escape') {
        const card = e.target.closest?.(OPTION);
        const open = card ? card.querySelector(`${HOW}[aria-expanded="true"]`) : null;
        // handled here: the hosting screen (a wizard, a dialog) must not also close on this Esc
        if (open) { e.preventDefault(); e.stopPropagation(); toggleHow(open, false); open.focus(); }
        return;
      }
      if (e.target === input) {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); sendTyped(); }
        return;
      }
      if (how || !e.target.matches?.(OPTION)) return; // the How it works button keeps its own keys
      const list = options();
      const at = list.indexOf(e.target);
      const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: list.length - 1 }[e.key];
      if (to !== undefined) {
        e.preventDefault();
        moveTo(list[(to + list.length) % list.length]);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation(); // the choice is made here, not also the host's Enter (a wizard's next step)
        select(e.target);
        if (e.key === 'Enter') spec.onChoose?.(chosen);
      }
    };
    const onInput = (e) => { if (e.target === input && send) send.disabled = !input.value.trim() || pending; };

    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);
    el.addEventListener('input', onInput);
    if (spec.recommended?.reason && balloons) speak(inst);
    else inst.silence();

    return {
      choice: () => chosen,
      destroy() {
        destroyed = true;
        el.removeEventListener('click', onClick);
        el.removeEventListener('keydown', onKey);
        el.removeEventListener('input', onInput);
        el.remove();
        if (speaking === inst) speaking = null;
      },
    };
  }

  const api = {
    markup,
    mount,
  };
  if (isNode) module.exports = api;
  else root.Question = api;
})(typeof window !== 'undefined' ? window : globalThis);
