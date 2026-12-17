// #640 the Roadmap's order follows the files as they are now: an item's checked file map decides who waits for whom,
// an item with files to review never starts beside another, the order is rebuilt with its reasons and what changed,
// the order set by hand is kept and its clashes shown, and a free lane gets small work that meets nothing at work.
// Acceptance test, written before the code.
// Seams: the domain's pure advance(roadmap, { runOf }) as roadmap-schedule-381.test.js drives it, saveStages on a temp
// dir as roadmap-dependency-738.test.js, and packages/engine/domains/roadmap/roadmap-schedule.js (pure).
// The interface this test assumes: item.fileMap = { files, changes, review } (files used instead of the body's list;
// review not empty: "files to review"); runOf(runId).changedFiles, what a run really changed; rebuildOrder(roadmap,
// previous) -> { waits, changes, clashes }; freeLane(roadmap, { issues }) -> null | { offers, why }.
// New exports are read inside each test: before the code exists each test fails on its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const roadmaps = () => require('../../domains/roadmap/roadmap');
const rebuildOrder = (...args) => require('../../domains/roadmap/roadmap-schedule').rebuildOrder(...args);
const freeLane = (...args) => require('../../domains/roadmap/roadmap-schedule').freeLane(...args);

const dependsOn = (...ns) => `## Depends on\n${ns.map((n) => `- #${n}`).join('\n')}\n`;
const files = (...ps) => `## Expected files\n${ps.map((p) => `- \`${p}\`: change it`).join('\n')}\n`;
const map = (...ps) => ({ fileMap: { files: ps, changes: [], review: [] } });
const toReview = (p) => ({ body: files(p), fileMap: { files: [], changes: [{ kind: 'gone', from: p, to: [] }], review: [p] } });

const item = (id, number, extra = {}) => ({ id, workflow: 'feature.yaml', inputs: { mode: 'remote' }, mock: false, number, status: 'planned', runId: null, runs: [], error: null, body: '', ...extra });
const started = (id, number, extra = {}) => item(id, number, { runId: `run-${id}`, runs: [`run-${id}`], ...extra });
const stage = (id, items) => ({ id, name: '', note: '', items });
const plan = (...items) => ({ state: 'running', simulated: false, error: null, pausedBy: null, scope: null, stages: [stage('s1', items)], updatedAt: null });
const running = (changedFiles) => (runId) => (runId === 'run-a' ? { status: 'running', ...(changedFiles ? { changedFiles } : {}) } : null);
const reasonOf = (step, id) => String(step.roadmap.stages.flatMap((s) => s.items).find((x) => x.id === id).waitReason ?? '');
const startedIds = (step) => step.start.map((x) => x.id);

// ---- the file map in the schedule
test('#640 advance: files that now meet, though the issues\' lists do not, make the item wait', () => {
  const step = roadmaps().advance(plan(
    started('a', 413, { body: files('src/old.js'), ...map('src/x.js') }),
    item('b', 412, { body: files('src/x.js') }),
  ), { runOf: running() });
  assert.deepEqual([startedIds(step), reasonOf(step, 'b')], [[], 'waits for #413: same file x.js']);
});

test('#640 advance: files that no longer meet, though the issues\' lists do, hold nothing', () => {
  const step = roadmaps().advance(plan(
    started('a', 413, { body: files('src/x.js') }),
    item('b', 412, { body: files('src/x.js'), ...map('src/y.js') }),
  ), { runOf: running() });
  assert.deepEqual([startedIds(step), reasonOf(step, 'b')], [['b'], '']);
});

test('#640 advance: a folder meets a file under it, whichever item lists the folder; not a folder whose name only starts the same', () => {
  const startsBeside = (a, b) => {
    const step = roadmaps().advance(plan(started('a', 413, { body: files(a) }), item('b', 412, { body: files(b) })), { runOf: running() });
    return [startedIds(step), reasonOf(step, 'b').startsWith('waits for #413')];
  };
  assert.deepEqual(
    [startsBeside('src/home/', 'src/home/sub/x.js'), startsBeside('src/home/sub/x.js', 'src/home/'), startsBeside('src/home/', 'src/home-page/x.js')],
    [[[], true], [[], true], [['b'], false]],
  );
});

test('#640 advance: an item waits for a running one that really changed its file, listed or not', () => {
  const step = roadmaps().advance(plan(
    started('a', 413, { body: files('src/a.js') }),
    item('b', 412, { body: files('src/x.js') }),
    item('c', 414, { body: files('src/c.js') }),
  ), { runOf: running(['src/a.js', 'src/x.js']) });
  assert.deepEqual([startedIds(step), reasonOf(step, 'b')], [['c'], 'waits for #413: same file x.js']);
});

test('#640 advance: an item with files to review waits beside a running one, saying so, and starts alone', () => {
  const step = roadmaps().advance(plan(started('a', 413, { body: files('src/a.js') }), item('b', 412, toReview('src/lost.js'))), { runOf: running() });
  const alone = roadmaps().advance(plan(item('b', 412, toReview('src/lost.js'))), { runOf: () => null });
  const reason = reasonOf(step, 'b');
  assert.deepEqual([startedIds(step), reason.includes('files to review'), reason.includes('lost.js'), startedIds(alone)], [[], true, true, ['b']]);
});

test('#640 advance: nothing starts beside a running item with files to review', () => {
  const step = roadmaps().advance(plan(started('a', 413, toReview('src/lost.js')), item('b', 412, { body: files('src/b.js') })), { runOf: running() });
  assert.deepEqual(startedIds(step), []);
});

test('#640 advance: of two planned items, one with files to review, only the first listed starts', () => {
  const lost = () => item('lost', 412, toReview('src/lost.js'));
  const sure = () => item('sure', 414, { body: files('src/b.js') });
  const order = (...items) => startedIds(roadmaps().advance(plan(...items), { runOf: () => null }));
  assert.deepEqual([order(lost(), sure()), order(sure(), lost())], [['lost'], ['sure']]);
});

// #967: a path the line's description names is context (`src/x.js` here), never a file of the item
const mentions = (p) => `## Expected files\n- \`${p}\`: reads \`src/x.js\`\n`;

test('#967 advance: with no file map yet, a path only a description names makes nobody wait', () => {
  const step = roadmaps().advance(plan(started('a', 413, { body: files('src/x.js') }), item('b', 412, { body: mentions('src/b.js') })), { runOf: running() });
  assert.deepEqual([startedIds(step), reasonOf(step, 'b')], [['b'], '']);
});

test('#967 filesWait: paths listed in parentheses before any other count; a remark in parentheses does not', () => {
  const { filesWait } = require('../../domains/roadmap/roadmap-schedule');
  const waits = (line, file) => !!filesWait({ number: 2, body: files(file) }, [{ number: 1, body: `## Expected files\n- ${line}\n` }]);
  const listed = [
    '(`src/roadmap.js`, `src/cards/*.js`) and `docs/renderer.md`',
    'the screen (`src/roadmap.js`, `src/cards/*.js`) and `docs/renderer.md`',
    'the screen (`src/roadmap.js` (new), `src/cards/*.js`) and `docs/renderer.md`: why',
    'the screen (src/roadmap.js, src/cards/*.js) and docs/renderer.md',
  ];
  for (const line of listed) assert.deepEqual(['src/roadmap.js', 'src/cards/one.js', 'docs/renderer.md'].map((f) => waits(line, f)), [true, true, true], line);
  const remarks = [
    'the screen (see `src/x.js`): `src/roadmap.js`',
    'the settings (`src/x.js`): `src/roadmap.js`',
    'the settings (`src/x.js`) — `src/roadmap.js` (new)',
    'the settings (src/x.js): src/roadmap.js',
    'the screen (`src/roadmap.js`): reads `src/x.js`',
    '`src/roadmap.js` (`src/x.js`), `docs/renderer.md`',
    '`src/roadmap.js` (with `src/x.js`): why',
  ];
  for (const line of remarks) assert.deepEqual(['src/roadmap.js', 'src/x.js'].map((f) => waits(line, f)), [true, false], line);
});

test('#640 saveStages keeps an item\'s file map when the screen does not send it', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roadmap-640-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const issues = [{ number: 1, title: 'Issue 1', url: 'https://github.com/o/r/issues/1', body: files('src/old.js'), pullRequests: [] }];
  const fileMap = { files: ['src/new.js'], changes: [{ kind: 'moved', from: 'src/old.js', to: ['src/new.js'] }], review: [] };
  const [s] = roadmaps().saveStages(dir, 'proj', [{ name: 'One', items: [{ workflow: 'feature.yaml', number: 1 }] }], { issues }).stages;
  roadmaps().updateRoadmap(dir, 'proj', (r) => ({ ...r, stages: r.stages.map((x) => ({ ...x, items: x.items.map((i) => ({ ...i, fileMap })) })) }));
  roadmaps().saveStages(dir, 'proj', [{ id: s.id, name: 'Renamed', items: [{ id: s.items[0].id, workflow: 'feature.yaml', number: 1 }] }], { issues });
  const [saved] = roadmaps().readRoadmap(dir, 'proj').stages;
  assert.deepEqual([saved.name, saved.items[0].fileMap], ['Renamed', fileMap]);
});

// ---- the order built again
const pair = (w) => [w.number, w.waitsFor];

test('#640 rebuildOrder: each pair that waits, with its reason: a dependency, and a file two items share', () => {
  const { waits, changes, clashes } = rebuildOrder(plan(
    item('a', 413, { body: files('src/x.js') }),
    item('b', 412, { body: files('src/old.js'), ...map('src/x.js') }),
    item('c', 414, { body: dependsOn(413) }),
    item('d', 415, { body: files('src/alone.js') }),
  ));
  const sorted = [...waits].sort((x, y) => x.number - y.number);
  assert.deepEqual(sorted.map((w) => [...pair(w), w.files]), [[412, 413, ['src/x.js']], [414, 413, []]]);
  assert.match(sorted[0].reason, /#413.*x\.js/);
  assert.match(sorted[1].reason, /#413/);
  assert.deepEqual([changes, clashes], [[], []]);
});

test('#640 rebuildOrder: an item already done holds nobody', () => {
  const { waits } = rebuildOrder(plan(
    started('a', 413, { status: 'done', body: files('src/x.js') }),
    item('b', 412, { body: files('src/x.js') }),
    item('c', 414, { body: files('src/x.js') }),
  ));
  assert.deepEqual(waits.map(pair), [[414, 412]]);
});

test('#640 rebuildOrder: after a merge moved files, what changed against the previous order: a wait added, a wait removed', () => {
  const items = (b, c) => plan(
    item('a', 413, { body: files('src/x.js') }),
    item('b', 412, { body: files('src/old.js'), ...map(b) }),
    item('c', 414, { body: files('src/x.js'), ...map(c) }),
  );
  const previous = rebuildOrder(items('src/old.js', 'src/x.js'));
  const { changes } = rebuildOrder(items('src/x.js', 'src/moved.js'), previous);
  const sorted = [...changes].sort((x, y) => x.number - y.number);
  assert.deepEqual(sorted.map((c) => [...pair(c), c.change]), [[412, 413, 'added'], [414, 413, 'removed']]);
  assert.match(sorted[0].reason, /x\.js/);
});

test('#640 rebuildOrder: the order set by hand is kept, and an item listed before the one it depends on is a clash', () => {
  const roadmap = plan(item('b', 412, { body: dependsOn(413) }), item('a', 413), item('c', 414, { body: dependsOn(413) }));
  const before = JSON.parse(JSON.stringify(roadmap.stages));
  const { clashes } = rebuildOrder(roadmap);
  assert.deepEqual([roadmap.stages, clashes.map(pair)], [before, [[412, 413]]]);
  assert.match(clashes[0].reason, /#413/);
});

test('#640 rebuildOrder: an item let run beside shared files ("Run anyway") waits for nobody over a file; others still wait for it', () => {
  const { waits } = rebuildOrder(plan(
    item('a', 413, { body: files('src/x.js') }),
    item('b', 412, { body: files('src/x.js'), allowSharedFiles: true }),
    item('c', 414, { body: files('src/x.js') }),
  ));
  assert.deepEqual(waits.map(pair).sort((x, y) => x[0] - y[0] || x[1] - y[1]), [[414, 412], [414, 413]]);
});

// ---- #618 a translation catalog two items share, its keys declared on its line
const catalogs = (...keys) => `## Expected files\n- \`i18n/en.json\`, \`i18n/pt-BR.json\`${keys.length ? `: keys ${keys.map((k) => `\`${k}\``).join(', ')}` : ''}\n`;
// what two planned items sharing the catalogs do: who starts, and who waits for whom in the order
const beside = (first, second) => {
  const items = () => plan(item('a', 413, { body: first }), item('b', 412, { body: second }));
  return [startedIds(roadmaps().advance(items(), { runOf: () => null })), rebuildOrder(items()).waits.map(pair)];
};

test('#618 advance, rebuildOrder: two items that declare disjoint keys of the same catalogs start together', () => {
  assert.deepEqual(beside(catalogs('settings.row_remove', 'settings.row_rename'), catalogs('backlog.wait_line')), [['a', 'b'], []]);
});

test('#618 advance, rebuildOrder: the same catalogs with no keys on one side, or the same key on both, still wait', () => {
  const holds = [['a'], [[412, 413]]];
  assert.deepEqual(
    [beside(catalogs('settings.row_remove'), catalogs()), beside(catalogs('settings.row_remove'), catalogs('settings.row_remove'))],
    [holds, holds],
  );
});

// ---- a free lane
const issue = (number, labels, body, extra = {}) => ({ number, title: `Issue ${number}`, state: 'open', labels, body, ...extra });
// #413 runs, #412 waits for it: a lane is free
const waiting = (changedFiles) => roadmaps().advance(plan(
  started('a', 413, { body: files('src/x.js'), ...map('src/x.js', 'src/home/') }),
  item('b', 412, { body: files('src/x.js') }),
), { runOf: running(changedFiles) }).roadmap;

test('#640 freeLane: while an item waits, small work and technical debt that meet nothing at work are offered', () => {
  const issues = [
    issue(1, ['complexity:1'], files('src/one.js')),
    issue(2, ['complexity:2', 'type:feature'], files('src/two.js')),
    issue(3, ['complexity:8', 'type:refactor'], files('src/three.js')),
    issue(4, ['complexity:5', 'type:feature'], files('src/four.js')),
    issue(5, ['complexity:1'], files('src/five.js'), { state: 'closed' }),
    issue(6, ['complexity:1'], 'No list of files'),
    issue(7, ['complexity:1'], files('src/home/seven.js')),
    issue(412, ['complexity:1'], files('src/twelve.js')),
  ];
  const { offers, why } = freeLane(waiting(), { issues });
  assert.deepEqual([[...offers].sort((x, y) => x.number - y.number), why], [[
    { number: 1, title: 'Issue 1', files: ['src/one.js'] },
    { number: 2, title: 'Issue 2', files: ['src/two.js'] },
    { number: 3, title: 'Issue 3', files: ['src/three.js'] },
  ], '']);
});

test('#640 freeLane: an issue that meets what the running item really changed is not offered, and why names the running item', () => {
  const lane = freeLane(waiting(['src/one.js']), { issues: [issue(1, ['complexity:1'], files('src/one.js'))] });
  assert.deepEqual([lane.offers, lane.why.includes('#413')], [[], true]);
});

test('#967 freeLane: an issue whose description names a file at work is offered, with only the files it lists', () => {
  const lane = freeLane(waiting(), { issues: [issue(1, ['complexity:1'], mentions('src/one.js'))] });
  assert.deepEqual(lane.offers, [{ number: 1, title: 'Issue 1', files: ['src/one.js'] }]);
});

test('#640 freeLane: never offers an epic, queued or busy issue, one to enrich first, nor one that meets the waiting item\'s files', () => {
  const roadmap = roadmaps().advance(plan(
    started('a', 413, { body: files('src/x.js') }),
    item('b', 412, { body: files('src/x.js', 'src/wait.js') }),
  ), { runOf: running() }).roadmap;
  const small = (number, extra = {}, labels = ['complexity:1'], body = files(`src/free-${number}.js`)) => issue(number, labels, body, extra);
  const issues = [
    small(1),
    small(2, { isEpic: true }),
    small(3, {}, ['complexity:1', 'epic']),
    small(4, { queued: true }),
    small(5, { column: 'review' }),
    small(6, {}, ['complexity:1', 'needs-info']),
    small(7, { runs: [{ status: 'running' }] }),
    small(8, { runs: [{ status: 'pending' }] }),
    small(9, { pullRequests: [{ number: 90 }] }),
    small(10, {}, ['complexity:1'], files('src/wait.js')),
    small(11, { runs: [{ status: 'done' }] }),
  ];
  const lane = freeLane(roadmap, { issues });
  assert.deepEqual(lane.offers.map((o) => o.number).sort((x, y) => x - y), [1, 11]);
});

test('#640 freeLane: no lane is free while no planned item waits', () => {
  const issues = [issue(1, ['complexity:1'], files('src/one.js'))];
  const none = roadmaps().advance(plan(started('a', 413, { body: files('src/x.js') })), { runOf: running() }).roadmap;
  assert.deepEqual([freeLane(none, { issues }), freeLane(waiting(), { issues }).offers.length], [null, 1]);
});
