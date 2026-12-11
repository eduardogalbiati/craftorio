// #591, the approved design of the question component (craftorio-docs assets/issues/project-import:
// question-component.html, layout.md): never a coloured border on one side only (the owner's first rule),
// the measures layout.md fixes, the recommended option already marked when the caller says so (with the
// caller's mark), what the Oracle said / what the person said / what may be clicked told apart, the parts
// inside a card (the pick in the line, the warning, the optional field), the person's own answer, and
// every fixed text in both catalogs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDom } = require('../mini-dom');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox');

const KIT = path.join(__dirname, '..', '..');
const ROOT = path.join(KIT, '..', '..');
const tick = () => new Promise((r) => setTimeout(r, 0));
const css = () => fs.readFileSync(path.join(KIT, 'question.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// the declarations of the rule whose selector list holds exactly `sel`
const rule = (sel) => {
  for (const m of css().matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].split(',').map((s) => s.trim()).includes(sel)) return m[2];
  return '';
};

const spec = (over = {}) => ({
  title: 'Do you work alone or in a team?',
  options: [
    { id: 'alone', icon: 'user', label: 'Alone', line: 'Only I touch the code.', oracleSays: 'Every change goes straight into `main`.' },
    { id: 'team', icon: 'users', label: 'In a team', line: 'Each change becomes a pull request.' },
  ],
  recommended: { id: 'team', reason: 'I saw 4 people.', mark: 'What I read', selected: true },
  readyQuestions: [{ question: 'What is a pull request?', answer: 'A request for the change to come in.' }],
  mainButton: { label: 'That’s right', labelOther: 'Continue' },
  ...over,
});

function load() {
  const sandbox = { console, setTimeout, clearTimeout, Promise };
  const dom = createDom({ window: sandbox });
  Object.assign(sandbox, { window: sandbox, document: dom.document }, dom.classes);
  withI18n(sandbox);
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(KIT, 'question.js'), 'utf8'), sandbox, { filename: 'question.js' });
  const doc = dom.document;
  doc.body.innerHTML = '<div id="host"><div id="a"></div></div>';
  const { KeyboardEvent, MouseEvent, Event } = dom.classes;
  const one = (sel, root = doc) => root.querySelector(`[data-testid="${sel}"]`);
  const all = (sel, root = doc) => [...root.querySelectorAll(`[data-testid="${sel}"]`)];
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  const key = (el, k) => { el.focus?.(); el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };
  const type = (el, text) => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const shown = (el) => { for (let n = el; n && n.getAttribute; n = n.parentNode) if (n.hidden || n.getAttribute('hidden') !== null) return false; return true; };
  const option = (id) => all('question-option').find((o) => o.getAttribute('data-option-id') === String(id));
  const mount = (s) => sandbox.Question.mount(doc.getElementById('a'), s);
  return { sandbox, doc, one, all, click, key, type, shown, option, mount };
}

test('#591 never a coloured border on one side only: question.css draws no one-sided border', () => {
  const found = [];
  for (const m of css().matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const d of m[2].split(';').map((x) => x.trim()).filter(Boolean)) {
      const [prop, ...rest] = d.split(':');
      const p = prop.trim().toLowerCase();
      const v = rest.join(':').trim();
      if (/^border-(left|right|top|bottom|inline|block)(-start|-end)?(-(color|width|style))?$/.test(p)) found.push(`${m[1].trim()} { ${d} }`);
      if (p === 'border-width' || p === 'border-color') {
        // four sides with exactly one of them different: a side of its own
        const parts = v.split(/\s+(?![^(]*\))/);
        if (parts.length === 4 && parts.filter((x) => x !== parts.find((y, i) => parts.indexOf(y) !== i)).length === 1) found.push(`${m[1].trim()} { ${d} }`);
      }
    }
  }
  assert.deepEqual(found, [], 'a border on one side only (border-left: 3px … was the guessed look)');
});

test('#591 the measures of layout.md: the columns, the cards, the icon, the end of the line, the main button', () => {
  assert.match(rule('.question-body'), /grid-template-columns:\s*minmax\(0,\s*624px\)\s+320px/, 'options 624 + Oracle 320');
  assert.match(rule('.question-body'), /column-gap:\s*32px/, '32 between the columns');
  assert.match(rule('.question-options'), /gap:\s*12px/, '12 between the cards');
  const card = rule('.question-option');
  assert.match(card, /padding:\s*15px/, '16 inside the card (15 + the 1 px border)');
  assert.match(card, /border:\s*1px solid var\(--border\)/);
  assert.match(card, /grid-template-columns:\s*24px minmax\(0,\s*1fr\) auto/, 'the icon box of 24, the text, the end of the line');
  assert.match(card, /font-size:\s*16px;\s*line-height:\s*24px/, 'the label in 16/24: 16 + 24 + 4 + 20 + 16 = 80');
  assert.match(card, /row-gap:\s*4px/);
  assert.match(card, /align-items:\s*baseline/, 'one baseline for the icon, the label and the end of the line');
  assert.match(rule('.question-option-icon > svg'), /width:\s*20px;\s*height:\s*20px/, 'the icon drawn at 20');
  assert.match(rule('.question-option-icon > svg'), /vertical-align:\s*calc\(\(1cap \+ 1ex\) \/ 4 - 10px\)/, 'on the optical centre of the first line');
  assert.match(rule('.question-option-end'), /font-size:\s*12px;\s*line-height:\s*16px/);
  assert.match(rule('.question-option-end'), /gap:\s*12px/);
  assert.match(rule('.question-foot'), /margin-top:\s*24px/, 'the main button 24 under the cards');
  assert.match(rule('.question-main'), /height:\s*48px/);
  assert.match(rule('.question-main'), /font-size:\s*16px;\s*line-height:\s*24px/);
  assert.match(rule('.question-balloon'), /padding:\s*7px 11px/, 'a balloon: 8 above and below, 12 at the sides, with its border');
  assert.match(rule('.question-oracle'), /width:\s*64px;\s*height:\s*64px/, 'the face of 64 when wide');
  assert.match(css(), /@container question \(max-width: 975px\)[\s\S]*\.question-oracle \{ width: 28px; height: 28px;/, 'the face of 28 when narrow');
  assert.match(rule('.question-title'), /font-size:\s*28px;\s*line-height:\s*36px/);
});

test('#591 the colours are the kit tokens: no new colour in question.css', () => {
  const colours = css().match(/#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\((?!0,\s*0,\s*0,)[^)]*\)/gi) || [];
  assert.deepEqual(colours, [], 'only var(--…) tokens and mixes of them (a black shadow is no colour)');
});

test('#591 the recommended option comes already marked when the caller says so, with the caller\'s mark', () => {
  const p = load();
  const chosen = [];
  const q = p.mount(spec({ onChoose: (id) => chosen.push(id) }));
  assert.equal(p.option('team').getAttribute('aria-checked'), 'true');
  assert.equal(p.option('team').getAttribute('tabindex'), '0');
  assert.equal(q.choice(), 'team');
  assert.equal(p.one('question-recommended').textContent, 'What I read');
  assert.equal(p.one('question-main').disabled, false, 'one click when the person agrees');
  p.click(p.one('question-main'));
  assert.deepEqual(chosen, ['team']);
  assert.match(require('../../question.js').markup(spec()), /aria-checked="true"/, 'the markup is drawn marked too');
});

test('#591 a caller may still ask for nothing marked; the default mark is the catalog\'s', () => {
  const p = load();
  const q = p.mount(spec({ recommended: { id: 'team', reason: 'I saw 4 people.' } }));
  assert.deepEqual(p.all('question-option').map((o) => o.getAttribute('aria-checked')), ['false', 'false']);
  assert.equal(q.choice(), null);
  assert.equal(p.one('question-main').disabled, true);
  assert.equal(p.one('question-recommended').textContent, p.sandbox.I18n.t('question.recommended'));
});

test('#591 another option marked: the Oracle says what changes and the main button stops saying the recommended label', () => {
  const p = load();
  p.mount(spec());
  const reason = () => p.all('question-balloon').find((b) => b.getAttribute('data-kind') === 'reason');
  assert.equal(reason().textContent, 'I saw 4 people.');
  p.click(p.option('alone'));
  assert.equal(reason().textContent, 'Every change goes straight into main.');
  assert.match(reason().innerHTML, /<code>main<\/code>/, 'a `code` piece is drawn as code');
  assert.equal(p.one('question-main').textContent.trim(), 'Continue');
  p.click(p.option('team'));
  assert.equal(reason().textContent, 'I saw 4 people.');
  assert.equal(p.one('question-main').textContent.trim(), 'That’s right');
});

test('#591 what was said, what the person said and what may be clicked are told apart', () => {
  const p = load();
  p.mount(spec({ ask: async () => 'ok' }));
  const open = p.one('question-open');
  assert.equal(open.tagName.toLowerCase(), 'button');
  assert.equal(open.textContent, p.sandbox.I18n.t('question.ask_open'));
  assert.equal(p.shown(p.one('question-ready')), false, 'at rest only "Ask the Oracle" shows');
  p.click(open);
  assert.equal(p.shown(p.one('question-ready')), true, 'opened: the ready questions');
  assert.equal(p.shown(p.one('question-ask-input')), true, 'and the line to write in');
  assert.match(p.one('question-ready').getAttribute('class'), /\bquestion-pill\b/, 'what may be clicked is a pill');
  p.click(p.one('question-ready'));
  const kinds = p.all('question-balloon').filter(p.shown).map((b) => [b.getAttribute('data-kind'), b.getAttribute('class')]);
  assert.deepEqual(kinds.map(([k]) => k), ['reason', 'asked', 'answer']);
  assert.match(kinds[1][1], /question-balloon-asked/, "the person's balloon has its own class");
  assert.match(rule('.question-balloon-asked'), /border-radius:\s*12px 12px 4px 12px/, 'closing to the right');
  assert.match(rule('.question-balloon-asked'), /background:\s*var\(--question-person\)/, 'in its own colour');
  assert.match(rule('.question-pill'), /background:\s*none/, 'the pills are hollow');
  assert.equal(p.one('question-open').textContent, p.sandbox.I18n.t('question.ask_another'), 'then "Another question"');
});

test('#591 the pick in an option\'s line: a quiet control that opens the list with its filter and the suggested one', () => {
  const p = load();
  const picked = [];
  const items = ['stage', 'main', 'homolog'].map((value) => ({ value, meta: `${value} meta` }));
  p.mount(spec({
    options: [
      { id: 'yes', icon: 'server', label: 'Yes', line: 'It updates from {pick}.', pick: { label: 'Branch', value: 'stage', suggested: 'stage', items, onPick: (v) => picked.push(v) } },
      { id: 'no', icon: 'minus', label: 'No', line: 'Straight to the customers.' },
    ],
    recommended: { id: 'yes', reason: 'Saw a deploy.', selected: true },
  }));
  const seen = [];
  p.doc.getElementById('host').addEventListener('keydown', (e) => seen.push(e.key));
  const btn = p.one('question-pick');
  assert.equal(btn.getAttribute('aria-haspopup'), 'listbox');
  assert.match(p.option('yes').textContent, /It updates from stage/);
  p.click(btn);
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  assert.equal(p.shown(p.one('question-pick-pop')), true);
  assert.match(p.all('question-pick-item')[0].textContent, new RegExp(p.sandbox.I18n.t('question.pick_suggested')), 'the suggested one is marked');
  const filter = p.one('question-pick-filter');
  p.type(filter, 'hom');
  assert.deepEqual(p.all('question-pick-item').filter(p.shown).map((x) => x.getAttribute('data-value')), ['homolog']);
  p.key(filter, 'Enter');
  assert.deepEqual(picked, ['homolog']);
  assert.equal(p.shown(p.one('question-pick-pop')), false);
  assert.equal(btn.textContent, 'homolog');
  assert.equal(p.option('yes').getAttribute('aria-checked'), 'true', 'the pick never changes the marked option');
  p.click(btn);
  p.key(p.one('question-pick-filter'), 'Escape');
  assert.equal(p.shown(p.one('question-pick-pop')), false, 'Esc closes the list');
  assert.deepEqual(seen, [], 'its keys stop at the component');
});

test('#591 the pick answers only in the marked card: a click on it in another card marks that card', () => {
  const p = load();
  p.mount(spec({
    options: [
      { id: 'yes', label: 'Yes', line: 'From {pick}.', pick: { value: 'stage', items: [{ value: 'stage' }] } },
      { id: 'no', label: 'No', line: 'Nothing.' },
    ],
    recommended: { id: 'no', reason: 'r', selected: true },
  }));
  assert.equal(p.one('question-pick').getAttribute('tabindex'), '-1');
  p.click(p.one('question-pick'));
  assert.equal(p.option('yes').getAttribute('aria-checked'), 'true');
  assert.equal(p.shown(p.one('question-pick-pop')), false);
  assert.equal(p.one('question-pick').getAttribute('tabindex'), '0');
});

test('#591 the warning and the optional field live in the marked card; the field opens in place and saves', () => {
  const p = load();
  const saved = [];
  p.mount(spec({
    options: [
      { id: 'yes', label: 'Yes', line: 'An environment.', warning: '`homolog` got nothing for 7 months.', field: { add: 'Add the address', label: 'Address', placeholder: 'https://', onSave: (v) => saved.push(v) } },
      { id: 'no', label: 'No', line: 'None.' },
    ],
    recommended: { id: 'yes', reason: 'r', selected: true },
  }));
  assert.match(css(), /\.question-option:not\(\[aria-checked="true"\]\) > :is\(\.question-warning,\.question-field\) \{ display: none; \}/);
  assert.equal(p.one('question-warning').getAttribute('role'), 'status');
  assert.match(p.one('question-warning').innerHTML, /<code>homolog<\/code>/);
  p.click(p.one('question-field-add'));
  const input = p.one('question-field-input');
  assert.equal(p.shown(input), true);
  p.type(input, 'https://stage.example.com');
  p.key(input, 'Enter');
  assert.deepEqual(saved, ['https://stage.example.com']);
  assert.equal(p.one('question-field-value').textContent, 'https://stage.example.com');
  assert.equal(p.one('question-field-add').textContent, p.sandbox.I18n.t('question.field_change'));
  assert.equal(p.option('yes').getAttribute('aria-checked'), 'true');
});

test('#591 the person\'s own answer: a quiet action beside the main button opens a field in its place', () => {
  const p = load();
  const answers = [];
  p.mount(spec({ ownAnswer: { label: 'Another answer', placeholder: 'Write how the tests run', button: 'Continue', onAnswer: (x) => answers.push(x) } }));
  const own = p.one('question-own');
  assert.equal(own.textContent, 'Another answer');
  p.click(own);
  assert.equal(p.shown(p.one('question-main')), false, 'the field takes the main button\'s place');
  assert.deepEqual(p.all('question-option').map((o) => o.getAttribute('aria-checked')), ['false', 'false'], 'while writing, no option is the answer');
  const input = p.one('question-own-input');
  p.click(p.one('question-own-send'));
  assert.deepEqual(answers, [], 'nothing written, nothing sent');
  p.type(input, 'make check');
  p.click(p.one('question-own-send'));
  assert.deepEqual(answers, ['make check']);
  p.key(input, 'Escape');
  assert.equal(p.shown(p.one('question-main')), true, 'Esc brings the main button back');
  assert.equal(p.option('team').getAttribute('aria-checked'), 'true', 'and the option marked before');
  p.click(p.one('question-own'));
  p.click(p.one('question-own-cancel'));
  assert.equal(p.option('team').getAttribute('aria-checked'), 'true', 'Cancel does the same');
});

test('#591 thinking: a balloon says so while the answer is pending, then the last question and its answer', async () => {
  const p = load();
  let answer;
  p.mount(spec({ ask: () => new Promise((r) => { answer = r; }) }));
  p.click(p.one('question-open'));
  p.type(p.one('question-ask-input'), 'How much?');
  p.click(p.one('question-ask-send'));
  assert.equal(p.one('question-thinking').textContent, p.sandbox.I18n.t('question.thinking'));
  assert.equal(p.shown(p.one('question-open')), false);
  answer('Little.');
  await tick(); await tick();
  assert.equal(p.one('question-thinking'), null);
  assert.deepEqual(p.all('question-balloon').filter(p.shown).map((b) => b.getAttribute('data-kind')), ['reason', 'asked', 'answer']);
  p.click(p.one('question-open'));
  p.click(p.one('question-ready'));
  assert.deepEqual(p.all('question-balloon').filter(p.shown).map((b) => b.textContent), ['I saw 4 people.', 'What is a pull request?', 'A request for the change to come in.'], 'only the last question and its answer show');
});

test('#591 no AI connected: opening the conversation says only the ready questions answer', () => {
  const p = load();
  p.mount(spec());
  p.click(p.one('question-open'));
  assert.equal(p.one('question-no-ai').textContent, p.sandbox.I18n.t('question.no_ai'));
  assert.equal(p.one('question-ask-input'), null);
});

test('#591 every fixed text of the component is in both catalogs, and Portuguese says "merge", never "juntar"', () => {
  const src = fs.readFileSync(path.join(KIT, 'question.js'), 'utf8');
  const keys = [...new Set([...src.matchAll(/t\('(question\.[\w.]+)'/g)].map((m) => m[1]))].sort();
  assert.ok(keys.length >= 10);
  // #602: the Oracle's plain sentences beside the component (no AI, a failed turn, beyond this choice, the limit)
  // live in the same namespace, named by packages/shared/oracle-ready-answers.js
  const oracleSrc = fs.readFileSync(path.join(ROOT, 'packages', 'shared', 'oracle-ready-answers.js'), 'utf8');
  const oracleKeys = [...new Set([...oracleSrc.matchAll(/'(question\.[\w.]+)'/g)].map((m) => m[1]))];
  for (const lang of ['en', 'pt-BR']) {
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'shared', 'i18n', `${lang}.json`), 'utf8'));
    assert.deepEqual(oracleKeys.filter((k) => !cat[k]), [], `${lang} has every key of the Oracle's plain sentences`);
  }
  for (const lang of ['en', 'pt-BR']) {
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'shared', 'i18n', `${lang}.json`), 'utf8'));
    assert.deepEqual(keys.filter((k) => !cat[k]), [], `${lang} has every key`);
    const ours = Object.keys(cat).filter((k) => k.startsWith('question.'));
    assert.deepEqual(ours.filter((k) => !keys.includes(k) && !oracleKeys.includes(k)), [], `${lang} keeps no unused question.* key`);
    if (lang === 'pt-BR') assert.deepEqual(ours.filter((k) => /juntar/i.test(cat[k])), []);
  }
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), />[A-Z][a-z]+ [a-z]+[^<]*</, 'no English sentence written in the markup');
});
