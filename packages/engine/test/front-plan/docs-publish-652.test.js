// #652 Documents live on the remote: every act is published at once, and the team sees it. Acceptance tests written
// before the code, on real git: one bare remote and two copies of it, Ana's and Bruno's, each with its own git
// identity and its own workspace (docs-remote-fixture-652.js). Any git remote: a local bare repository here (task 9).
//
// The contract these tests assume (packages/engine/fronts/plan/channels/docs.js, domains/docs.js, engine/docs-push.js):
// - An act of the Documents channels — docs:apply-request (a note applied), docs:accept (an approval), and the others
//   that commit for the person (docs:create, docs:apply-draft, docs:undo) — made WITHOUT a runId, in a project whose
//   location has push true, is ONE commit (the person's own git identity: the copy's user.name / user.email) and ONE
//   push to the documents branch (the location's default branch, `main` here). The commit's message names the act and
//   the document (today's messages: `docs(<item>): sign off the spec`, `docs(<item>): <request>`). The channel's
//   result keeps its fields and gains
//     publish: { status: 'pushed' | 'not_published' | 'conflict' | 'off', reason?: string,
//                arrived?: [{ author, item, doc, title }] }
//   'pushed': on the remote. A refused push (the remote moved) is solved by itself when it can: the act goes on top of
//   what arrived and is pushed again, never forced, no question, when the other change touched another document or
//   another section of the same document; `arrived` then says what came in (author: the commit's author name;
//   title: the item's title as docs:list gives it). 'not_published': the remote did not answer (no network): the
//   commit is kept locally, `reason` says why. 'conflict': see docs-conflict-652.test.js. 'off': push is off.
// - docs:sync { projectId } (method syncDocs, new) → { arrived: [{ author, item, doc, title }], published: [{ item, doc }],
//   error?: string }, never throws: fetches the documents branch and moves the copy forward (fast-forward, or the
//   local acts rebased on top), then publishes the acts kept as not published. The screen calls it when Documents
//   opens, when a document opens and every few minutes. One fetch at a time per repository: a call made while one runs
//   gets that one's answer (so two calls at once say the same `arrived`). No agent.
// - Not published, on the document and on the list: docs:list's item.docs[] entry of that document and docs:read's
//   result carry `unpublished: { reason }` while its act waits; nothing once it is published.
// - The documents folder of the product's own repository (docs { mode: 'project', push: true }): only the documents
//   folder's commits are published, never product code (a local product commit stays off the remote).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { team, request } = require('./docs-remote-fixture-652');

const ANA_R1 = '**R1. List.** Ana: the screen lists the last runs.';
const BRUNO_PROBLEM = 'Bruno: people cannot share a run.';

test('#652 an approval is one commit and one push, with the person\'s identity and a message naming the act and the document', async (t) => {
  const tm = team(t);
  const { ana } = tm.people;
  const before = tm.originHead();
  const out = await ana.call('docs:accept', { projectId: 'app', item: tm.ITEM, doc: 'spec', runId: null });
  assert.equal(out.publish?.status, 'pushed', JSON.stringify(out.publish));
  assert.deepEqual(
    [tm.originHead(), tm.atOrigin(['rev-list', '--count', `${before}..main`]), tm.originLog('%an|%ae')[0]],
    [ana.git('rev-parse', 'HEAD'), '1', 'Ana|ana@example.com'],
  );
  assert.match(tm.originLog('%s')[0], new RegExp(`${tm.ITEM}.*sign off the spec`));
});

test('#652 a note applied is published at once', async (t) => {
  const tm = team(t);
  const { ana } = tm.people;
  const out = await ana.call('docs:apply-request', request(tm, tm.LINES.r1, ANA_R1, 'msg-1'));
  assert.equal(out.publish?.status, 'pushed', JSON.stringify(out.publish));
  assert.deepEqual([tm.originShow(tm.specFile).includes(ANA_R1), tm.originLog('%an')[0]], [true, 'Ana']);
});

test('#652 two copies: Ana publishes, Bruno opens Documents and sees it, told who published what', async (t) => {
  const tm = team(t);
  const { ana, bruno } = tm.people;
  await ana.call('docs:accept', { projectId: 'app', item: tm.ITEM, doc: 'spec', runId: null });
  const synced = await bruno.call('docs:sync', { projectId: 'app' });
  const arrived = (synced.arrived || []).map((a) => `${a.author}|${a.item}|${a.doc}|${a.title}`);
  assert.deepEqual(arrived, [`Ana|${tm.ITEM}|spec|Export runs`]);
  const listed = (await bruno.call('docs:list', { projectId: 'app' })).find((it) => it.item === tm.ITEM);
  assert.equal(listed.docs.find((d) => d.doc === 'spec')?.status, 'signed off');
});

test('#652 one fetch at a time: two syncs at once get the same answer', async (t) => {
  const tm = team(t);
  const { ana, bruno } = tm.people;
  await ana.call('docs:apply-request', request(tm, tm.LINES.r1, ANA_R1, 'msg-1'));
  const [a, b] = await Promise.all([bruno.call('docs:sync', { projectId: 'app' }), bruno.call('docs:sync', { projectId: 'app' })]);
  const authors = (s) => (s.arrived || []).map((x) => `${x.author}|${x.doc}`);
  assert.deepEqual([authors(a), authors(b), bruno.git('rev-parse', 'HEAD')], [['Ana|spec'], ['Ana|spec'], tm.originHead()]);
});

test('#652 both publishing other documents at the same time: both published, nothing forced, no question', async (t) => {
  const tm = team(t);
  const { ana, bruno } = tm.people;
  const [byAna, byBruno] = await Promise.all([
    ana.call('docs:accept', { projectId: 'app', item: tm.ITEM, doc: 'spec', runId: null }),
    bruno.call('docs:accept', { projectId: 'app', item: tm.OTHER, doc: 'intent', runId: null }),
  ]);
  assert.deepEqual([byAna.publish?.status, byBruno.publish?.status], ['pushed', 'pushed']);
  assert.deepEqual(
    [/status: signed off/.test(tm.originShow(tm.specFile)), /status: accepted/.test(tm.originShow(tm.intentFile))],
    [true, true],
  );
  assert.deepEqual(tm.originLog('%an').slice(0, 2).sort(), ['Ana', 'Bruno']);
  // the one refused first went on top of the other's and says what arrived
  const told = [...(byAna.publish.arrived || []), ...(byBruno.publish.arrived || [])].map((a) => a.author).sort();
  assert.equal(told.length >= 1 && told.every((n) => n === 'Ana' || n === 'Bruno'), true, `arrived: ${told}`);
});

test('#652 other sections of one document: the act goes on top of what arrived and is published, saying what arrived', async (t) => {
  const tm = team(t);
  const { ana, bruno } = tm.people;
  const first = await bruno.call('docs:apply-request', request(tm, tm.LINES.problem, BRUNO_PROBLEM, 'msg-b'));
  assert.equal(first.publish?.status, 'pushed');
  const brunoSha = tm.originHead();
  const out = await ana.call('docs:apply-request', request(tm, tm.LINES.r1, ANA_R1, 'msg-a'));
  assert.equal(out.publish?.status, 'pushed', JSON.stringify(out.publish));
  const spec = tm.originShow(tm.specFile);
  assert.deepEqual([spec.includes(BRUNO_PROBLEM), spec.includes(ANA_R1), tm.originAncestor(brunoSha, 'main')], [true, true, true]);
  assert.deepEqual((out.publish.arrived || []).map((a) => `${a.author}|${a.item}|${a.doc}|${a.title}`), [`Bruno|${tm.ITEM}|spec|Export runs`]);
  assert.equal(ana.read(tm.specFile).trim(), spec,'the copy is the remote\'s');
});

test('#652 no network: the act is kept as not published with the reason, on the document and on the list', async (t) => {
  const tm = team(t);
  const { ana } = tm.people;
  const before = tm.originHead();
  ana.git('remote', 'set-url', 'origin', path.join(tm.origin, '..', 'gone.git'));
  const out = await ana.call('docs:apply-request', request(tm, tm.LINES.r1, ANA_R1, 'msg-1'));
  assert.equal(out.publish?.status, 'not_published', JSON.stringify(out.publish));
  assert.equal(typeof out.publish.reason === 'string' && out.publish.reason.length > 0, true);
  assert.deepEqual([tm.originHead(), ana.read(tm.specFile).includes(ANA_R1)], [before, true]);
  const listed = (await ana.call('docs:list', { projectId: 'app' })).find((it) => it.item === tm.ITEM).docs.find((d) => d.doc === 'spec');
  const read = await ana.call('docs:read', { projectId: 'app', item: tm.ITEM, doc: 'spec', runId: null });
  assert.equal(!!listed.unpublished?.reason, true, 'the list says it is not published, and why');
  assert.equal(!!read.unpublished?.reason, true, 'the document says it is not published, and why');
});

test('#652 the remote answers again: the kept act is published and the marks go away', async (t) => {
  const tm = team(t);
  const { ana } = tm.people;
  ana.git('remote', 'set-url', 'origin', path.join(tm.origin, '..', 'gone.git'));
  await ana.call('docs:apply-request', request(tm, tm.LINES.r1, ANA_R1, 'msg-1'));
  ana.git('remote', 'set-url', 'origin', tm.origin);
  const synced = await ana.call('docs:sync', { projectId: 'app' });
  assert.deepEqual((synced.published || []).map((p) => `${p.item}|${p.doc}`), [`${tm.ITEM}|spec`]);
  assert.deepEqual([tm.originShow(tm.specFile).includes(ANA_R1), tm.originLog('%an')[0]], [true, 'Ana']);
  const listed = (await ana.call('docs:list', { projectId: 'app' })).find((it) => it.item === tm.ITEM).docs.find((d) => d.doc === 'spec');
  const read = await ana.call('docs:read', { projectId: 'app', item: tm.ITEM, doc: 'spec', runId: null });
  assert.deepEqual([listed.unpublished ?? null, read.unpublished ?? null], [null, null]);
});

test('#652 no network when syncing: an error said, nothing thrown', async (t) => {
  const tm = team(t);
  const { bruno } = tm.people;
  bruno.git('remote', 'set-url', 'origin', path.join(tm.origin, '..', 'gone.git'));
  const synced = await bruno.call('docs:sync', { projectId: 'app' });
  assert.deepEqual([Array.isArray(synced.arrived) && synced.arrived.length, typeof synced.error === 'string' && synced.error.length > 0], [0, true]);
});

test('#652 the product\'s own repository: the documents folder\'s commit is published, never product code', async (t) => {
  const tm = team(t, { own: true });
  const { ana } = tm.people;
  ana.write('src/app.js', 'module.exports = 2;\n');
  ana.git('commit', '-q', '-am', 'feat: product code not to publish');
  const productSha = ana.git('rev-parse', 'HEAD');
  const out = await ana.call('docs:accept', { projectId: 'app', item: tm.ITEM, doc: 'spec', runId: null });
  assert.equal(out.publish?.status, 'pushed', JSON.stringify(out.publish));
  assert.deepEqual(
    [/status: signed off/.test(tm.originShow(tm.specFile)), tm.originShow('src/app.js'), tm.originHas(productSha), tm.originLog('%an')[0]],
    [true, 'module.exports = 1;', false, 'Ana'],
  );
});
