// #795 a write-doc run on a project whose `.craftorio/project.yaml` says `language: pt-BR` tells the writer and the
// reviewer ONE language for the document, Português (Brasil): never "documents in English" in the [Language] line
// (packages/shared/language.js languageLine), never "documents (their source file) in English" read from a separate
// documents repository's README (packages/engine/engine/run/sessions.js repositoryLanguageCode), never "written in
// English (string values included)" for the JSON that carries the document (Language.outputInstruction). Whole
// simulated runs of workflows/write-doc.yaml (mock provider, no worktree, no model), for interface en / pt-BR x
// documents in the project / in a separate documents repository: the prompts of the scope, draft and review steps
// and of one edit request (requestEdit at the edit gate), read from the run's session.message_sent events.
require('../../domains/run').useRunComposition(); // #499: these tests start runs, so they hand the run its composition
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { WorkflowRun } = require('../../engine/workflow');

process.env.CRAFTORIO_MOCK_DELAY_SCALE = '0.02';
const { root, until } = require('../engine-helpers');

const FILE = path.join(root, 'workflows', 'write-doc.yaml');
const MANIFEST = 'version: 1\nlanguage: pt-BR\nworkflows:\n  - name: feature\n    category: feature\n';
const STEPS = ['scope', 'draft', 'automatic_review', 'automatic_apply', 'edit'];
const ENGLISH_DOCS = ['documents in English', 'documents (their source file) in English', 'string values included'];
// the document named in Português (Brasil): the [Language] line's documents, or the draft's / review's own words
const PORTUGUESE_DOC = /\bdocuments?\b[^.;\n]*\bin Português \(Brasil\)|\bwritten in Português \(Brasil\)/;

// a pt-BR project (its manifest and a README in Portuguese) and, with `docsRepo`, a separate documents repository
// with no manifest and an English README
function folders(t, docsRepo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'write-doc-795-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const project = path.join(dir, 'project');
  fs.mkdirSync(path.join(project, '.craftorio'), { recursive: true });
  fs.writeFileSync(path.join(project, '.craftorio', 'project.yaml'), MANIFEST);
  fs.writeFileSync(path.join(project, 'README.md'), '# Agenda\n\nUm aplicativo para marcar consultas com o seu médico, com lembretes e histórico.\n');
  const docs = docsRepo ? path.join(dir, 'docs') : '';
  if (docs) {
    fs.mkdirSync(docs, { recursive: true });
    fs.writeFileSync(path.join(docs, 'README.md'), '# Documents\n\nThe product documents of the team: intents, specs and plans for every work item.\n');
  }
  return { project, docs, runsDir: path.join(dir, 'runs') };
}

// the prompt of each step (STEPS) of a simulated write-doc run, the edit one from a request at the edit gate
async function promptsOf(t, { ui, docsRepo }) {
  const { project, docs, runsDir } = folders(t, docsRepo);
  const run = new WorkflowRun({
    file: FILE,
    inputs: { project_path: project, docs_repo: docs, item: '2026-12-13-lembretes', document: 'intent', prompt: 'Lembretes de consulta' },
    mock: true,
    runsDir,
    language: () => ({ interface: ui }),
  });
  const events = [];
  run.on('event', (ev) => events.push(ev));
  let done = false;
  const started = run.start().finally(() => { done = true; });
  t.after(async () => { if (!done) { run.stop(); await started.catch(() => {}); } });
  await until(() => done || events.some((e) => e.type === 'approval.requested' && e.step_id === 'edit'), 30000);
  const gate = events.find((e) => e.type === 'approval.requested' && e.step_id === 'edit');
  assert.ok(gate, `no edit gate: ${events.filter((e) => e.type === 'step.transition').map((e) => `${e.from}>${e.to}`).join(', ')}`);
  await run.requestEdit(gate.approval_id, 'Encurte o problema para uma frase.');
  const sent = (id) => events.filter((e) => e.type === 'session.message_sent' && e.step_id === id).map((e) => e.prompt).join('\n\n');
  return Object.fromEntries(STEPS.map((id) => [id, sent(id)]));
}

for (const ui of ['en', 'pt-BR']) {
  for (const docsRepo of [false, true]) {
    const where = docsRepo ? 'in a separate documents repository' : 'in the project';
    test(`#795 interface ${ui}, documents ${where}: no write-doc prompt tells the document English`, { timeout: 90000 }, async (t) => {
      const prompts = await promptsOf(t, { ui, docsRepo });
      for (const id of STEPS) {
        assert.ok(prompts[id], `no prompt sent for ${id}`);
        const english = ENGLISH_DOCS.filter((s) => prompts[id].includes(s));
        assert.deepEqual(english, [], `${id}: ${prompts[id].split('\n').filter((l) => ENGLISH_DOCS.some((s) => l.includes(s))).join('\n')}`);
      }
    });

    test(`#795 interface ${ui}, documents ${where}: every write-doc prompt names Português (Brasil) for the document`, { timeout: 90000 }, async (t) => {
      const prompts = await promptsOf(t, { ui, docsRepo });
      const missing = STEPS.filter((id) => !PORTUGUESE_DOC.test(prompts[id] || ''));
      assert.deepEqual(missing, [], missing.map((id) => `${id}: ${(prompts[id] || '').split('\n').find((l) => l.startsWith('[Language]')) || ''}`).join('\n'));
      assert.match(prompts.automatic_review, /written in Português \(Brasil\)/, 'the reviewer is told the document\'s language');
    });
  }
}
