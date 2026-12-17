// #1003: occurrences at their edges (packages/engine/domains/events/occurrences.js and event-hub.js): what was received
// before the saved occurrences were read, repeats around a write in course or failed, a full queue, waits of another
// attempt, cut evidence and subjects that cleaning made alike.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEventHub } = require('../../domains/events');

const NOW = Date.now();
const at = (seconds) => new Date(NOW - 3600e3 + seconds * 1000).toISOString();
const daysAgo = (days) => new Date(NOW - days * 864e5).toISOString();
const SHOP = { kind: 'project', projectId: 'shop', itemId: null, runId: null };
const NO_SCOPE = { kind: 'global', projectId: null, itemId: null, runId: null };
let made = 0;

// a record of schema 1 as the recorder hands it over
function recordWith({ subject = 'repo-a', attempt = 'attempt-1', time = at(0), facts = { code: 'E_CLONE' }, truncated = false, kind = 'failure', ...fields } = {}) {
  made += 1;
  return {
    schema: 1,
    id: `evt_test_${made}`,
    kind,
    name: 'project.clone.failed',
    module: 'project',
    scope: SHOP,
    correlation: { id: attempt, subject, parentEventId: null, channel: null },
    time: { occurredAt: time, recordedAt: null, lastSeenAt: time },
    count: 1,
    cause: null,
    evidence: { facts, refs: [], truncated, redacted: false },
    actions: [],
    context: { screen: null },
    routing: { state: 'unmapped', consumers: [] },
    resolution: { state: ['failure', 'wait'].includes(kind) ? 'open' : 'noted', by: null, at: null, previousId: null },
    ...fields,
  };
}
const waitWith = (fields) => recordWith({ kind: 'wait', name: 'project.clone.waiting', facts: {}, ...fields });
const successWith = (fields) => recordWith({ kind: 'success', name: 'project.clone.completed', facts: {}, ...fields });

function scratch(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'event-occurrences-internals-1003-'));
  const root = path.join(home, 'ws');
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return { home, root, open: () => createEventHub({ root, home, log: () => {} }) };
}
async function save(hub, ...records) {
  records.forEach((record) => hub.receive(record));
  await hub.flush();
}
const shop = async (hub) => (await hub.readProject('shop')).records;
const standing = (records) => records.map((r) => [r.id, r.resolution.state, r.count, r.resolution.previousId]);
const grouped = async (hub) => standing((await shop(hub)).filter((r) => ['failure', 'wait'].includes(r.kind)));

test('#1003 a saved failure closed before it was read is not continued by the failure after it', async (t) => {
  const { open } = scratch(t);
  const saved = recordWith();
  await save(open(), saved);
  const hub = open();
  const success = successWith({ time: at(5) });
  const next = recordWith({ time: at(6) });
  await save(hub, success, successWith({ time: at(5) }), next);
  assert.deepEqual(await grouped(hub), [[saved.id, 'resolved', 1, null], [next.id, 'open', 1, saved.id]]);
  assert.equal((await shop(hub))[0].resolution.by, success.id);
});

test('#1003 repeats, a close and a new failure before the saved one was read continue it and point to it', async (t) => {
  const { open } = scratch(t);
  const saved = recordWith({ time: at(0), cause: 'first' });
  await save(open(), saved);
  const hub = open();
  const next = recordWith({ time: at(7) });
  await save(hub, recordWith({ time: at(4) }), recordWith({ time: at(5) }), successWith({ time: at(6) }), next);
  assert.deepEqual(await grouped(hub), [[saved.id, 'resolved', 3, null], [next.id, 'open', 1, saved.id]]);
  const [first] = await shop(hub);
  assert.deepEqual([first.cause, first.time.occurredAt, first.time.lastSeenAt], ['first', at(0), at(5)]);
});

test('#1003 a failure after a restart points to the closed one', async (t) => {
  const { open } = scratch(t);
  const saved = recordWith();
  await save(open(), saved, successWith());
  const hub = open();
  const next = recordWith();
  await save(hub, next);
  assert.deepEqual(await grouped(hub), [[saved.id, 'resolved', 1, null], [next.id, 'open', 1, saved.id]]);
});

test('#1003 plain progress continues after a restart', async (t) => {
  const { open } = scratch(t);
  const progress = (percent) => recordWith({ kind: 'progress', name: 'project.clone.progressed', facts: { percent } });
  const first = progress(10);
  await save(open(), first);
  const hub = open();
  await save(hub, progress(60));
  assert.deepEqual((await shop(hub)).map((r) => [r.id, r.evidence.facts.percent]), [[first.id, 60]]);
});

for (const started of ['before the saved occurrences are read', 'after a first write']) {
  test(`#1003 repeats received while their occurrence is being written lose no count, ${started}`, async (t) => {
    const { open } = scratch(t);
    const hub = open();
    if (started === 'after a first write') await save(hub, recordWith({ subject: 'repo-b' }));
    const first = recordWith();
    hub.receive(first);
    const batch = hub.flush();
    await Promise.resolve(); // the batch has started
    hub.receive(recordWith());
    hub.receive(recordWith());
    await batch;
    await hub.flush();
    assert.deepEqual((await grouped(hub)).filter(([id]) => id === first.id), [[first.id, 'open', 3, null]]);
  });
}

test('#1003 a state written by a synchronous flush is the last one, also when an older one was on its way', async (t) => {
  const { root, open } = scratch(t);
  const hub = open();
  await save(hub, recordWith({ subject: 'repo-b' }));
  const { open: openFile } = fs.promises;
  let arrived;
  let letGo;
  const atDisk = new Promise((resolve) => { arrived = resolve; });
  const gate = new Promise((resolve) => { letGo = resolve; });
  const held = t.mock.method(fs.promises, 'open', async (...args) => {
    arrived();
    await gate;
    return openFile(...args);
  });
  const first = recordWith();
  hub.receive(first);
  const batch = hub.flush();
  await atDisk;
  hub.receive(successWith());
  hub.flushSync();
  letGo();
  await batch;
  held.mock.restore();
  await hub.flush();
  const lines = fs.readFileSync(path.join(root, 'events', 'projects', 'shop', 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(lines.filter((r) => r.id === first.id).length > 2, true, 'the older state was written after the flush');
  assert.deepEqual((await grouped(hub))[1], [first.id, 'resolved', 1, null]);
});

test('#1003 repeats received after a synchronous flush of a full queue lose no count', async (t) => {
  const hub = scratch(t).open();
  const other = () => recordWith({ subject: null, facts: {} });
  for (let i = 0; i < 1001; i += 1) hub.receive(other());
  hub.flushSync();
  await save(hub, other(), other());
  assert.equal((await shop(hub)).reduce((sum, r) => sum + r.count, 0), 1003);
});

test('#1003 an occurrence with no room in the queue is counted apart and replaces none', async (t) => {
  const hub = scratch(t).open();
  const first = recordWith();
  hub.receive(first);
  for (let i = 0; i < 999; i += 1) hub.receive(recordWith({ subject: null, name: `project.clone.n${i}` }));
  hub.receive(recordWith({ attempt: 'attempt-2' })); // no room
  hub.receive(recordWith()); // a repeat needs none
  await hub.flush();
  const next = recordWith({ attempt: 'attempt-3' });
  await save(hub, next);
  const records = await shop(hub);
  assert.deepEqual(standing(records.filter((r) => r.correlation.subject)), [[first.id, 'superseded', 2, null], [next.id, 'open', 1, first.id]]);
  assert.deepEqual(records.filter((r) => r.name === 'shared.queue.overflowed').map((r) => r.count), [1]);
});

test('#1003 a wait of a new attempt ends the one before; other facts do not', async (t) => {
  const hub = scratch(t).open();
  const first = waitWith({ facts: { left: 3 } });
  const next = waitWith({ attempt: 'attempt-2', time: at(9) });
  await save(hub, first, waitWith({ facts: { left: 2 } }), next);
  assert.deepEqual(await grouped(hub), [[first.id, 'ended', 2, null], [next.id, 'open', 1, null]]);
  assert.equal((await shop(hub))[0].resolution.at, at(9));
});

test('#1003 cut evidence hides a changed fact, never a changed code', async (t) => {
  const hub = scratch(t).open();
  const first = recordWith({ facts: { code: 'E_CLONE', log: 'a' }, truncated: true });
  const next = recordWith({ facts: { code: 'E_AUTH', log: 'a' }, truncated: true });
  await save(hub, first, recordWith({ facts: { code: 'E_CLONE', log: 'b' } }), next);
  assert.deepEqual(await grouped(hub), [[first.id, 'superseded', 2, null], [next.id, 'open', 1, first.id]]);
});

test('#1003 facts in another order are equal', async (t) => {
  const hub = scratch(t).open();
  const first = recordWith({ facts: { code: 'E', tag: 'v1' } });
  await save(hub, first, recordWith({ facts: { tag: 'v1', code: 'E' } }));
  assert.deepEqual(await grouped(hub), [[first.id, 'open', 2, null]]);
});

test('#1003 subjects that cleaning made alike stay apart; one that only lost the home path is grouped', async (t) => {
  const { home, root, open } = scratch(t);
  const hub = open();
  const inside = ['a', 'b'].map((name) => recordWith({ scope: NO_SCOPE, subject: path.join(root, 'repos', name) }));
  const outside = [1, 2].map(() => recordWith({ scope: NO_SCOPE, subject: path.join(home, 'code') }));
  await save(hub, ...inside, ...outside);
  const { records } = await hub.readGlobal();
  assert.deepEqual(records.map((r) => [r.id, r.resolution.state, r.count]), [
    [inside[0].id, 'open', 1],
    [inside[1].id, 'open', 1],
    [outside[0].id, 'open', 2],
  ]);
});

for (const { title, platform, home, subjects } of [
  { title: 'the home path inside it', platform: 'linux', home: '/home/ana', subjects: ['project:/home/ana/repo', 'project:/home/ana/repo'] },
  { title: 'a Windows home written in two ways', platform: 'win32', home: 'C:\\Users\\ana', subjects: ['C:/Users/ana/repo', 'c:\\users\\ana/repo'] },
]) {
  test(`#1003 a subject with ${title} is grouped and closed`, async (t) => {
    const { root } = scratch(t);
    const hub = createEventHub({ root, home, platform, log: () => {} });
    const [first, repeat] = subjects.map((subject) => recordWith({ subject }));
    await save(hub, first, repeat, successWith({ subject: subjects[0] }));
    assert.deepEqual(await grouped(hub), [[first.id, 'resolved', 2, null]]);
  });
}

test('#1003 a count that falls due while a batch writes is written with no other event', async (t) => {
  const { root, open } = scratch(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  const hub = open();
  const other = { ...SHOP, projectId: 'other' };
  const countOf = (project) => JSON.parse(fs.readFileSync(path.join(root, 'events', 'projects', project, 'events.jsonl'), 'utf8').trim().split('\n').pop()).count;
  const until = async (isDone) => {
    const limit = performance.now() + 5000;
    while (!isDone() && performance.now() < limit) await new Promise((resolve) => { setImmediate(resolve); });
    assert.equal(isDone(), true, 'not written in time');
  };
  await save(hub, recordWith());
  t.mock.timers.tick(10);
  await save(hub, recordWith({ scope: other })); // due 10 ms after the first
  hub.receive(recordWith());
  hub.receive(recordWith({ scope: other }));

  const { open: openFile } = fs.promises;
  let letGo;
  let atDisk = false;
  const gate = new Promise((resolve) => { letGo = resolve; });
  t.mock.method(fs.promises, 'open', async (...args) => {
    atDisk = true;
    await gate;
    return openFile(...args);
  });
  t.mock.timers.tick(60e3 - 10);
  await until(() => atDisk);
  t.mock.timers.tick(20); // the second falls due during the append of the first
  letGo();
  await until(() => {
    t.mock.timers.tick(1);
    return countOf('shop') === 2 && countOf('other') === 2;
  });
});

test('#1003 plain progress shows its latest texts, also when its percent is the same', async (t) => {
  const hub = scratch(t).open();
  const progress = (cause, refs) => recordWith({ kind: 'progress', name: 'project.clone.progressed', cause, evidence: { facts: { percent: 50 }, refs, truncated: false, redacted: false } });
  const first = progress('receiving objects', []);
  await save(hub, first);
  await save(hub, progress('resolving deltas', ['log-2']));
  assert.deepEqual((await shop(hub)).map((r) => [r.id, r.count, r.cause, r.evidence.refs]), [[first.id, 2, 'resolving deltas', ['log-2']]]);
});

test('#1003 a closed action ends its progress, with or without a restart', async (t) => {
  const { open } = scratch(t);
  const progress = (percent, name = 'project.clone.progressed') => recordWith({ kind: 'progress', name, facts: { percent } });
  const percents = async (hub) => (await shop(hub)).filter((r) => r.kind === 'progress').map((r) => [r.id, r.evidence.facts.percent]);
  const hub = open();
  const first = progress(10);
  const untouched = progress(20, 'project.index.progressed');
  const second = progress(30);
  await save(hub, first, untouched, successWith(), second, successWith());
  const restarted = open();
  const third = progress(40);
  await save(restarted, third, progress(50, 'project.index.progressed'));
  assert.deepEqual(await percents(restarted), [[first.id, 10], [untouched.id, 50], [second.id, 30], [third.id, 40]]);
});

test('#1003 progress, a close and more progress before the saved one was read continue only the first', async (t) => {
  const { open } = scratch(t);
  const progress = (percent) => recordWith({ kind: 'progress', name: 'project.clone.progressed', facts: { percent } });
  const saved = progress(10);
  await save(open(), saved);
  const hub = open();
  const next = progress(5);
  await save(hub, progress(90), successWith(), next);
  const records = (await shop(hub)).filter((r) => r.kind === 'progress');
  assert.deepEqual(records.map((r) => [r.id, r.evidence.facts.percent, r.count]), [[saved.id, 90, 2], [next.id, 5, 1]]);
});

test('#1003 a saved failure is closed by what came before it was read, also when old waits leave then', async (t) => {
  const { root, open } = scratch(t);
  const saved = recordWith();
  await save(open(), saved);
  fs.writeFileSync(path.join(root, 'events', 'projects', 'shop', 'waits.jsonl'), `${JSON.stringify(waitWith({ subject: 'repo-b', time: daysAgo(40) }))}\n`);
  const hub = open();
  await save(hub, successWith());
  assert.deepEqual(await grouped(hub), [[saved.id, 'resolved', 1, null]]);
});

test('#1003 a wait seen again after it expired is a new one', async (t) => {
  const { root, open } = scratch(t);
  const folder = path.join(root, 'events', 'projects', 'shop');
  const old = waitWith({ time: daysAgo(40), count: 5 });
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'waits.jsonl'), `${JSON.stringify(old)}\n`);
  const hub = open();
  const next = waitWith();
  await save(hub, next);
  assert.deepEqual(await grouped(hub), [[next.id, 'open', 1, null]]);
});

test('#1003 a saved line that is no whole record stops nothing', async (t) => {
  const { root, open } = scratch(t);
  const folder = path.join(root, 'events', 'projects', 'shop');
  fs.mkdirSync(folder, { recursive: true });
  const partial = `${JSON.stringify({ id: 'evt_partial', name: 'a.b.c', kind: 'wait', scope: SHOP })}\n`;
  fs.writeFileSync(path.join(folder, 'waits.jsonl'), partial);
  const hub = open();
  const next = waitWith();
  await save(hub, next);
  assert.deepEqual((await shop(hub)).map((r) => r.id), ['evt_partial', next.id]);
});

test('#1003 a damaged cursor file reads as none, and an unsafe id reaches no folder', async (t) => {
  const { root, open } = scratch(t);
  const folder = path.join(root, 'events', 'global');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'oldest-cursor.json');
  const hub = open();
  fs.writeFileSync(file, '{"recordedAt":');
  assert.equal(await hub.oldestCursor(null), null);
  fs.writeFileSync(file, JSON.stringify({ recordedAt: at(0) }));
  assert.deepEqual([await hub.oldestCursor(null), await hub.oldestCursor('../global')], [at(0), null]);
});
