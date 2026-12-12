// #652 the same section changed on both sides: a conflict, one section at a time, never overwritten, never forced.
// Acceptance tests written before the code, on real git (docs-remote-fixture-652.js: one bare remote, Ana's and
// Bruno's copies, each with its own identity and workspace). Bruno publishes R1 of the spec first; Ana changes the same
// line before she has it.
//
// The contract these tests assume (packages/engine/fronts/plan/channels/docs.js, domains/docs.js, engine/docs-push.js):
// - the act whose push is refused and whose change cannot go on top of what arrived (the same section) answers
//   publish: { status: 'conflict', reason }; nothing is pushed, nothing forced; the person's copy keeps her version
//   (the file still says what she wrote) and the remote keeps the other one.
// - docs:conflicts { projectId } (method listDocConflicts, new) → [{ item, doc, section, mine: { text },
//   theirs: { text, author, at } }]: one entry per conflicting section (`section` its heading's text, e.g.
//   'Requirements'; `text` the section's markdown from its heading to the next one; `author` the name of who published
//   the other version; `at` when it was published, an ISO date). The conflicts are kept (in the copy or the
//   workspace) until answered: leaving and opening the app again lists them again, both versions intact.
// - docs:resolve-conflict { projectId, item, doc, section, choice: 'mine' | 'theirs' | 'join', text? } (method
//   resolveDocConflict, new) → { commit, publish }: 'mine' publishes her version on top of the other one (one commit,
//   her identity, never forced: the other commit stays in the remote's history); 'theirs' drops her change and the
//   copy is the remote's (nothing pushed); 'join' publishes `text`, the section as the writer proposed it and the
//   person approved it (the proposal itself is an agent turn of the screen, not tested here). The conflict leaves
//   docs:conflicts.
const test = require('node:test');
const assert = require('node:assert/strict');
const { team, request } = require('./docs-remote-fixture-652');

const ANA = '**R1. List.** Ana: the screen lists the last runs.';
const BRUNO = '**R1. List.** Bruno: the screen lists every run.';
const JOINED = '## Requirements\n\n**R1. List.** Joined: the screen lists every run, the last ones first.\n\n**R2. Format.** The file is JSON.\n';

// Bruno publishes R1; Ana's own R1 is refused: the conflict
async function conflicted(t) {
  const tm = team(t);
  const { ana, bruno } = tm.people;
  const byBruno = await bruno.call('docs:apply-request', request(tm, tm.LINES.r1, BRUNO, 'msg-b'));
  assert.equal(byBruno.publish?.status, 'pushed');
  const brunoSha = tm.originHead();
  const out = await ana.call('docs:apply-request', request(tm, tm.LINES.r1, ANA, 'msg-a'));
  return { tm, ana, bruno, brunoSha, out };
}
const resolve = (tm, ana, choice, extra = {}) => ana.call('docs:resolve-conflict', { projectId: 'app', item: tm.ITEM, doc: 'spec', section: 'Requirements', choice, ...extra });

test('#652 the same section on both sides: a conflict, nothing overwritten, nothing forced', async (t) => {
  const { tm, ana, brunoSha, out } = await conflicted(t);
  assert.equal(out.publish?.status, 'conflict', JSON.stringify(out.publish));
  assert.deepEqual([tm.originHead(), tm.originShow(tm.specFile).includes(BRUNO), ana.read(tm.specFile).includes(ANA)], [brunoSha, true, true]);
});

test('#652 the conflict lists both versions of the one section, with who published the other and when', async (t) => {
  const { tm, ana } = await conflicted(t);
  const list = await ana.call('docs:conflicts', { projectId: 'app' });
  assert.deepEqual(list.map((c) => `${c.item}|${c.doc}|${c.section}|${c.theirs?.author}`), [`${tm.ITEM}|spec|Requirements|Bruno`]);
  const [c] = list;
  assert.deepEqual([c.mine.text.includes(ANA), c.theirs.text.includes(BRUNO), c.mine.text.includes('## Problem'), Number.isFinite(Date.parse(c.theirs.at))], [true, true, false, true]);
});

test('#652 leaving keeps both versions until answered', async (t) => {
  const { tm, ana } = await conflicted(t);
  ana.reopen(); // the app opened again
  const list = await ana.call('docs:conflicts', { projectId: 'app' });
  assert.deepEqual(list.map((c) => [c.mine.text.includes(ANA), c.theirs.text.includes(BRUNO)]), [[true, true]]);
  assert.equal(ana.read(tm.specFile).includes(ANA), true);
});

test('#652 keep mine: hers is published on top of his, his commit kept in the history', async (t) => {
  const { tm, ana, brunoSha } = await conflicted(t);
  const out = await resolve(tm, ana, 'mine');
  assert.equal(out.publish?.status, 'pushed', JSON.stringify(out.publish));
  const spec = tm.originShow(tm.specFile);
  assert.deepEqual([spec.includes(ANA), spec.includes(BRUNO), tm.originAncestor(brunoSha, 'main'), tm.originLog('%an')[0]], [true, false, true, 'Ana']);
  assert.deepEqual(await ana.call('docs:conflicts', { projectId: 'app' }), []);
});

test('#652 keep theirs: her change is dropped, her copy is the remote\'s, nothing pushed', async (t) => {
  const { tm, ana, brunoSha } = await conflicted(t);
  await resolve(tm, ana, 'theirs');
  assert.deepEqual([tm.originHead(), ana.read(tm.specFile).includes(BRUNO), ana.read(tm.specFile).includes(ANA)], [brunoSha, true, false]);
  assert.deepEqual(await ana.call('docs:conflicts', { projectId: 'app' }), []);
});

test('#652 join both: the section the person approved is published, the rest of the document untouched', async (t) => {
  const { tm, ana, brunoSha } = await conflicted(t);
  const out = await resolve(tm, ana, 'join', { text: JOINED });
  assert.equal(out.publish?.status, 'pushed', JSON.stringify(out.publish));
  const spec = tm.originShow(tm.specFile);
  assert.deepEqual(
    [spec.includes('Joined: the screen lists every run, the last ones first.'), spec.includes(ANA), spec.includes(BRUNO), spec.includes('People cannot take their runs elsewhere.'), tm.originAncestor(brunoSha, 'main')],
    [true, false, false, true, true],
  );
  assert.deepEqual(await ana.call('docs:conflicts', { projectId: 'app' }), []);
});
