// #591, the code review's findings on question.js: a late answer after destroy or a new mount keeps away
// from the live question, the keys the component handles stop at it, the Ask button comes back after an
// answer, the option ids keep their type, the face draws the thinking Oracle, and the Oracle may offer
// to mark an option from its answer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDom } = require('../mini-dom');
const { withI18n } = require('@craftorio/shared/test/i18n-sandbox');

const KIT = path.join(__dirname, '..', '..');
const tick = () => new Promise((r) => setTimeout(r, 0));

const spec = (over = {}) => ({
  title: 'Pick one',
  options: [
    { id: 1, label: 'One', line: 'The first.' },
    { id: 2, label: 'Two', line: 'The second.' },
  ],
  recommended: { id: 2, reason: 'Two fits.' },
  mainButton: { label: 'Continue' },
  ...over,
});

function load() {
  const sandbox = { console, setTimeout, clearTimeout, Promise };
  const dom = createDom({ window: sandbox });
  Object.assign(sandbox, { window: sandbox, document: dom.document }, dom.classes);
  withI18n(sandbox);
  sandbox.Robots = { svg: (who, state) => `<svg data-state="${state}"></svg>` };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(KIT, 'question.js'), 'utf8'), sandbox, { filename: 'question.js' });
  const doc = dom.document;
  doc.body.innerHTML = '<div id="host"><div id="a"></div><div id="b"></div></div>';
  const { KeyboardEvent, MouseEvent, Event } = dom.classes;
  const mount = (s, id = 'a') => sandbox.Question.mount(doc.getElementById(id), s);
  const one = (sel, root = doc) => root.querySelector(`[data-testid="${sel}"]`);
  const all = (sel, root = doc) => [...root.querySelectorAll(`[data-testid="${sel}"]`)];
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  const key = (el, k) => { el.focus?.(); el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };
  const type = (el, text) => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const visible = (root) => all('question-balloon', root).filter((b) => !b.parentNode.hidden).map((b) => b.getAttribute('data-kind'));
  return { doc, mount, one, all, click, key, type, visible };
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

test('#591 an answer arriving after destroy leaves the next question its reason balloon', async () => {
  const p = load();
  const d = deferred();
  const first = p.mount(spec({ ask: () => d.promise }));
  p.type(p.one('question-ask-input'), 'why?');
  p.click(p.one('question-ask-send'));
  first.destroy();
  p.mount(spec({ recommended: { id: 1, reason: 'One now.' } }), 'b');
  d.resolve('late');
  await tick();
  assert.deepEqual(p.visible(p.doc.getElementById('b')), ['reason']);
});

test('#591 an answer arriving after another mount replaced the question is dropped', async () => {
  const p = load();
  const d = deferred();
  p.mount(spec({ ask: () => d.promise }));
  p.type(p.one('question-ask-input'), 'why?');
  p.click(p.one('question-ask-send'));
  p.mount(spec(), 'a');
  d.resolve('late');
  await tick();
  assert.deepEqual(p.visible(p.doc.getElementById('a')), ['reason']);
});

test('#591 Esc on an open How it works and Enter in the ask line do not reach the host', () => {
  const p = load();
  p.mount(spec({ options: [{ id: 'x', label: 'X', howItWorks: 'It works.' }], ask: async () => 'ok' }));
  const seen = [];
  p.doc.getElementById('host').addEventListener('keydown', (e) => seen.push(e.key));
  const how = p.one('question-how');
  p.click(how);
  p.key(how, 'Escape');
  const input = p.one('question-ask-input');
  p.type(input, 'hi');
  p.key(input, 'Enter');
  p.key(p.one('question-option'), 'Enter');
  assert.deepEqual(seen, []);
});

test('#591 the Ask button comes back after the answer when a next question was typed meanwhile', async () => {
  const p = load();
  const d = deferred();
  p.mount(spec({ ask: () => d.promise }));
  const input = p.one('question-ask-input');
  p.type(input, 'first');
  p.click(p.one('question-ask-send'));
  p.type(input, 'second');
  assert.equal(p.one('question-ask-send').disabled, true, 'disabled while the Oracle answers');
  d.resolve('ok');
  await tick();
  assert.equal(p.one('question-ask-send').disabled, false);
});

test('#591 choice and onChoose give the option id with its own type', () => {
  const p = load();
  const chosen = [];
  const q = p.mount(spec({ onChoose: (id) => chosen.push(id) }));
  p.click(p.all('question-option')[1]);
  p.click(p.one('question-main'));
  assert.strictEqual(q.choice(), 2);
  assert.deepEqual(chosen, [2]);
});

test('#591 the face draws the thinking Oracle while the answer is pending', async () => {
  const p = load();
  const d = deferred();
  p.mount(spec({ ask: () => d.promise }));
  p.type(p.one('question-ask-input'), 'why?');
  p.click(p.one('question-ask-send'));
  assert.match(p.one('question-oracle').innerHTML, /data-state="thinking"/);
  d.resolve('ok');
  await tick();
  assert.doesNotMatch(p.one('question-oracle').innerHTML, /data-state="thinking"/, 'answered: the face no longer thinks (it speaks)');
});

test('#591 the Oracle may offer to mark an option: a button under its answer selects it, never chooses', async () => {
  const p = load();
  const chosen = [];
  p.mount(spec({
    readyQuestions: [{ question: 'And one?', answer: 'One works too.', offer: 1 }],
    ask: async () => ({ text: 'Take two.', offer: 2 }),
    onChoose: (id) => chosen.push(id),
  }));
  p.click(p.one('question-ready'));
  const offer = p.one('question-offer');
  assert.match(offer.textContent, /One/);
  p.click(offer);
  assert.equal(p.all('question-option')[0].getAttribute('aria-checked'), 'true');
  p.type(p.one('question-ask-input'), 'which?');
  p.click(p.one('question-ask-send'));
  await tick();
  const offers = p.all('question-offer');
  assert.equal(offers.length, 2);
  p.click(offers[1]);
  assert.equal(p.all('question-option')[1].getAttribute('aria-checked'), 'true');
  assert.deepEqual(chosen, [], 'offering marks; the person still chooses');
});
