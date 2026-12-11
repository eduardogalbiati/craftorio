// #562: Workflows › Runs, a finished run's card open in the list (run-list.js projectRunBody: the agents'
// sessions, the tokens per model, the Repository column), at 1366, 1500 and 1920 px with the side panel
// (the run's detail, .rnb-detail) beside the list and without it, in pt-BR. The card is the list's
// column of .rnb-split (workflows-runs.css) less the card's border and the body's padding; the sessions
// table's columns, each as wide as its widest cell, must fit it (a table never gets narrower than its
// cells: the rest of the card, laid out on the same grid track, comes out as wide and is cut on the right).
// A short cell, such as the cost "10,4k tokens", stays on one line. A narrower card gives its columns up
// in a stated order (Turns and Next turn, Tokens, Provider · model) and keeps the agent, the status, the
// cost and the actions; narrower still, the table scrolls inside its own box (.pr-sessions-box).
// No browser: @craftorio/ui-kit/test/css-layout.js cascades the stylesheets (their @media rules for the
// window's width, their @container rules for the card's width) onto the markup the page draws, as #512 does.
const test = require('node:test');
const assert = require('node:assert/strict');
const I18n = require('@craftorio/shared/i18n');
const { loadPage, settle } = require('@craftorio/ui-kit/test/agent-chat-page-harness');
const { parseHtml, styleSheet, layoutOf, elements, textOf, tracks, px } = require('@craftorio/ui-kit/test/css-layout.js');

const SHEETS = ['style.css', 'views/workflows/workflows.css', 'views/workflows/workflows-runs.css'];
const VIEWPORTS = [1366, 1500, 1920];
test.afterEach(() => I18n.setLanguage('en'));

// the run of #509: the orchestrator and six agents' sessions, three models, cache tokens, a branch with commits
const tokens = (input, output, cacheRead) => ({ input, output, cache_read: cacheRead, cache_write: 0, total: input + output + cacheRead });
const session = (id, agent, provider, model, turns, tk) => ({ id, agent, provider, model, status: 'success', turns, tokens: tk, provider_session_id: `ps-${id}`, cliAvailable: true });
const RUN = {
  runId: '20261210-101500-509abcde', status: 'success', workflow: 'fix', task: 'Fix the run list (#509)', startedAt: '2026-12-10T10:15:00Z', durationMs: 3600000,
  branch: 'fix/runs-list-509', base: 'main', artifactCount: 0,
  sessions: [
    { id: 'orchestrator', agent: 'orchestrator', provider: 'engine', model: 'deterministic', status: 'success', turns: 0, tokens: { total: 0 } },
    session('s1', 'test_writer', 'claude-code', 'claude-opus-5-5', 3, tokens(8400, 2000, 410000)),
    session('s2', 'mapper', 'claude-code', 'claude-opus-5-5', 1, tokens(3900, 1000, 120000)),
    session('s3', 'developer', 'claude-code', 'claude-opus-5-5', 4, tokens(9000, 1400, 380000)),
    session('s4', 'reviewer', 'codex', 'gpt-5.5-codex', 2, tokens(12400, 4200, 90000)),
    session('s5', 'security_reviewer', 'claude-code', 'claude-fable-5-2', 1, tokens(6100, 900, 64000)),
    session('s6', 'evidence', 'claude-code', 'claude-sonnet-5-5', 1, tokens(2300, 700, 30000)),
  ],
};
const DIFF = {
  simulated: false, unavailable: null, base: 'main', branch: RUN.branch, mergeBase: 'abc', commit: null,
  commits: [{ sha: `${'1'.repeat(7)}${'0'.repeat(33)}`, short: '1111111', subject: 'fix(renderer): keep the run list columns readable (#509)', author: 'dev', date: '2026-12-10T11:00:00Z' }],
  files: [{ file: 'packages/ui-kit/run-list.js', status: 'modified', added: 12, deleted: 3 }],
};

// the open card's markup as Workflows › Runs draws it (rowShell + projectRunBody), in pt-BR
let cardHtml = null;
async function openCard() {
  if (cardHtml) return cardHtml;
  const page = await loadPage({ api: { getSettings: async () => ({}) } });
  page.run('InterfaceLanguage.apply({ language: { interface: "pt-BR" } })');
  await settle(20);
  assert.equal(page.run('I18n.getLanguage()'), 'pt-BR');
  page.sandbox.__run = RUN;
  page.sandbox.__diff = DIFF;
  const body = page.run('projectRunBody(__run, { expanded: new Set([__run.runId]), msgs: new Map(), arts: new Map(), repo: new Map([[__run.runId, { status: "ok", data: __diff, shown: 5 }]]) })');
  cardHtml = `<div class="pr-run rnb-run open" data-testid="run-list-row" data-run="${RUN.runId}"><div class="pr-row rnb-row rnb-grid-done"></div>${body}</div>`;
  I18n.setLanguage('pt-BR'); // the page's catalogue for textOf's checks below
  return cardHtml;
}

// the view's content width at a window width: the sidebar and the view's side paddings taken out (#512)
function viewWidth(L, viewport) {
  const all = elements(parseHtml('<div class="app"><aside class="sidebar"></aside><main class="content"><section class="view"></section></main></div>'));
  const s = L.computed(all.find((e) => e.classes.has('view')));
  return viewport - (px(L.computed(all.find((e) => e.classes.has('sidebar'))).width) || 0) - (px(s.padL) || 0) - (px(s.padR) || 0);
}
const pad = (L, el) => (px(L.computed(el).padL) || 0) + (px(L.computed(el).padR) || 0);

// the card's body (.pr-body) and its content width, with the side panel beside the list or not
function cardAt(html, viewport, panel) {
  const markup = `<div class="rnb-split"><section class="rnb-card"><div>${html}</div></section>${panel ? '<aside class="rnb-detail"></aside>' : ''}</div>`;
  const L0 = layoutOf(styleSheet(SHEETS, { viewport }));
  const doc0 = parseHtml(markup);
  const split = elements(doc0).find((e) => e.classes.has('rnb-split'));
  const view = viewWidth(L0, viewport);
  const cols = tracks(L0.computed(split).gridTemplateColumns, view, px(L0.computed(split).columnGap) || 0);
  const list = (panel ? cols[0] : view) - 2; // the card's border
  const body0 = elements(doc0).find((e) => e.classes.has('pr-body'));
  const inner = list - pad(L0, body0);
  // .pr-body is the inline-size container of the card's @container rules
  const L = layoutOf(styleSheet(SHEETS, { viewport, container: inner }));
  return { L, body: body0, inner, list, cols: panel ? cols : [view] };
}

// a table's width: each column as wide as its widest cell (a colspan cell left out), plus its border
function tableNeed(L, table) {
  const cols = [];
  const heads = [];
  for (const tr of elements(table).filter((e) => e.tag === 'tr')) {
    let i = 0;
    for (const cell of tr.children.filter((c) => c.tag === 'td' || c.tag === 'th')) {
      const span = Number(cell.attrs.colspan) || 1;
      if (span === 1 && L.computed(cell).display !== 'none') {
        cols[i] = Math.max(cols[i] || 0, L.minContent(cell));
        if (cell.tag === 'th') heads[i] = textOf(cell).trim() || '(ações)';
      }
      i += span;
    }
  }
  return { need: cols.reduce((a, b) => a + (b || 0), 0) + 2, detail: cols.map((w, i) => `${heads[i] || `#${i}`} ${Math.round(w || 0)}px`).join(', ') };
}

for (const viewport of VIEWPORTS) {
  for (const panel of [true, false]) {
    const where = `${viewport} px, side panel ${panel ? 'open' : 'closed'}`;

    test(`#562 Runs at ${where}: the open card's sessions table fits the card (pt-BR)`, async () => {
      const { L, body, inner, cols } = cardAt(await openCard(), viewport, panel);
      const table = elements(body).find((e) => e.classes.has('pr-sessions'));
      assert.ok(table, 'the card draws its sessions table (.pr-sessions)');
      const { need, detail } = tableNeed(L, table);
      assert.ok(need <= inner + 0.5, `the sessions table needs ${Math.round(need)}px in a ${Math.round(inner)}px card (list ${cols.map(Math.round).join(' + ')}): its right side, with the session actions, is cut\n${detail}`);
    });

    test(`#562 Runs at ${where}: the tokens per model and the Repository line stay inside the card (pt-BR)`, async () => {
      const { L, body, inner } = cardAt(await openCard(), viewport, panel);
      const found = [];
      // the card's body lays its parts on one grid track: a part that cannot shrink widens them all
      const table = elements(body).find((e) => e.classes.has('pr-sessions'));
      const tableWidth = tableNeed(L, table).need;
      if (tableWidth > inner + 0.5) found.push(`the body's grid track is ${Math.round(tableWidth)}px (the sessions table) in a ${Math.round(inner)}px card`);
      for (const id of ['run-card-actions', 'cost-by-model', 'run-card-repository']) {
        const found0 = elements(body).find((e) => e.attrs['data-testid'] === id);
        assert.ok(found0, `the card draws [data-testid="${id}"]`);
        // the actions are measured with the run id on their left (their row)
        const el = id === 'run-card-actions' ? found0.parent : found0;
        found.push(...L.overflows(el, Math.max(inner, tableWidth)).map((x) => `${id}: ${x}`));
        if (tableWidth > inner + 0.5) found.push(`${id}: laid out ${Math.round(tableWidth)}px wide, its last ${Math.round(tableWidth - inner)}px cut ("${textOf(el).replace(/\s+/g, ' ').trim().slice(-40)}")`);
      }
      assert.deepEqual(found, [], `at ${where}:\n${found.join('\n')}`);
    });
  }
}

test('#562 a session\'s cost and tokens ("10,4k tokens") stay on one line (pt-BR)', async () => {
  const { L, body } = cardAt(await openCard(), 1366, true);
  const cells = elements(body).filter((e) => e.attrs['data-testid'] === 'session-cost' || e.attrs['data-testid'] === 'run-total-cost');
  assert.ok(cells.length >= RUN.sessions.length, 'every session row and the total have a cost cell');
  const broken = cells.filter((c) => /\s/.test(textOf(c).trim()) && L.computed(c).wrap !== 'nowrap').map((c) => `"${textOf(c).trim()}"`);
  assert.deepEqual(broken, [], `cost cells that break onto two lines: ${broken.join(', ')}`);
});

// a card of `width` px (the .pr-body container's content box): the sheet, the body, its table's shown headers
async function narrowCard(width) {
  const L = layoutOf(styleSheet(SHEETS, { viewport: 1366, container: width }));
  const body = elements(parseHtml(await openCard())).find((e) => e.classes.has('pr-body'));
  const table = elements(body).find((e) => e.classes.has('pr-sessions'));
  const shown = elements(table).filter((e) => e.tag === 'th' && L.computed(e).display !== 'none').map((th) => textOf(th).trim() || '(ações)');
  return { L, body, table, shown };
}

// the order the narrowing card gives its columns up in: Turns and Next turn, Tokens, Provider · model
const KEPT = ['Agente', 'Status', 'Custo', '(ações)'];
const NARROWING = [
  [1000, ['Agente', 'Provedor · modelo', 'Status', 'Turnos', 'Tokens', 'Custo', 'Próximo turno', '(ações)']],
  [900, ['Agente', 'Provedor · modelo', 'Status', 'Tokens', 'Custo', '(ações)']],
  [800, ['Agente', 'Provedor · modelo', 'Status', 'Custo', '(ações)']],
  [700, KEPT],
  [520, KEPT],
];
for (const [width, columns] of NARROWING) {
  test(`#562 a ${width}px card shows ${columns.length} session columns and they fit it (pt-BR)`, async () => {
    const { L, table, shown } = await narrowCard(width);
    assert.deepEqual(shown.map((h) => h.replace(/\s+/g, ' ')), columns);
    const { need, detail } = tableNeed(L, table);
    assert.ok(need <= width + 0.5, `the sessions table needs ${Math.round(need)}px in a ${width}px card\n${detail}`);
  });
}

test('#562 narrower than its narrowest layout, the sessions table scrolls inside its own box, not the card', async () => {
  const width = 360;
  const { L, body, table, shown } = await narrowCard(width);
  assert.deepEqual(shown, KEPT, 'the agent, the status, the cost and the actions stay');
  assert.ok(tableNeed(L, table).need > width, 'the fixture is wider than this card');
  assert.match(L.computed(table.parent).overflowX, /^(auto|scroll)$/, 'the table sits in a box that scrolls sideways (.pr-sessions-box)');
  assert.match(L.computed(body).gridTemplateColumns, /^minmax\(\s*0/, 'the card\'s body track is never wider than the card (minmax(0, 1fr))');
});
