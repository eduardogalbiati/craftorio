// #829 Documents channels: the internal review and the owner's sign-off, with a throwaway repository.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const docs = require('../../fronts/plan/domains/docs');
const channels = require('../../fronts/plan/channels/docs');
const { makeRepo, tempDir } = require('../repo-workflow-fixtures-485');

const SOURCE = 'docs/work/export/intent.md';
const TRANSLATION = 'docs/work/export/intent.pt-BR.md';
const TARGET = { projectId: 'project', item: 'export', doc: 'intent', runId: 'run' };
const APPROVAL = { step_id: 'edit' };
const SOURCE_TEXT = [
  '---', 'item: export', 'stage: intent', 'status: draft', 'date: 2026-12-01', 'translation: intent.pt-BR.md', '---',
  '# Intent: export', '## Problem', 'The export fails. The export fails.', '## Proposed outcome', 'The export works.',
  '## Affected users and systems', 'Readers.', '## Constraints', 'No new dependency.', '## Open questions',
  '**D1. Which file format?**', '**Recommended:** CSV', '',
].join('\n');
const TRANSLATED_TEXT = [
  '---', 'item: export', 'stage: intent', 'status: draft', 'date: 2026-12-01', 'source: intent.md', '---',
  '# Intent: export', '## Problema', 'Falha na exportacao. Falha na exportacao.', '## Resultado esperado', 'Exportar.',
  '## Usuarios e sistemas afetados', 'Leitores.', '## Restricoes', 'Sem nova dependencia.', '## Perguntas em aberto',
  '**D1. Qual formato?**', '**Recomendado:** CSV', '',
].join('\n');
const IMPROVED = {
  source_text: SOURCE_TEXT.replace('The export fails. The export fails.', 'The export fails.'),
  translation_text: TRANSLATED_TEXT.replace('Falha na exportacao. Falha na exportacao.', 'Falha na exportacao.'),
};

function setup(t) {
  const repo = makeRepo(t, { [SOURCE]: SOURCE_TEXT, [TRANSLATION]: TRANSLATED_TEXT });
  const run = {
    runId: TARGET.runId,
    wf: { metadata: { name: 'write-doc' }, steps: [{ id: 'automatic_review' }] },
    inputs: { item: TARGET.item, document: TARGET.doc },
    worktree: { workDir: repo.dir },
    approvals: new Map(),
  };
  const folder = tempDir(t, 'docs-review-829-');
  const ctx = { events: new EventEmitter(), active: new Map([[run.runId, run]]), runFolder: () => folder };
  const endpoints = channels(ctx);
  const emit = (ev) => ctx.events.emit('run:event', { run_id: TARGET.runId, ...ev });
  const read = () => docs.readDoc(repo.dir, TARGET);
  const startReview = () => {
    emit({ type: 'step.started', step_id: 'draft' });
    emit({ type: 'step.started', step_id: 'automatic_review' });
  };
  const finishApply = (output) => emit({ type: 'step.finished', step_id: 'automatic_apply', output });
  const sign = () => endpoints.find((c) => c.channel === 'docs:accept').fn(TARGET);
  const answer = () => ctx.verifyDocumentApproval(run, APPROVAL, 'accept');
  const openGate = () => run.approvals.set('gate', { gate: APPROVAL });
  return { repo, read, startReview, finishApply, sign, answer, openGate };
}

test('#829 the automatic review saves a valid correction in the source and translation before the edit', (t) => {
  const { repo, read, startReview, finishApply } = setup(t);
  startReview();
  const before = repo.head();
  finishApply(IMPROVED);
  const result = read();
  assert.equal(result.source.markdown, IMPROVED.source_text);
  assert.equal(result.translation.markdown, IMPROVED.translation_text);
  assert.notEqual(repo.head(), before);
  assert.equal(result.status, 'draft');
});

test('#829 the original stays if review changes add a decision, lose a translation or are based on old text', (t) => {
  const { repo, read, startReview, finishApply } = setup(t);
  startReview();
  const before = repo.head();
  finishApply({ ...IMPROVED, source_text: IMPROVED.source_text + '\n**D2. Add a request?**\n**Recommended:** No\n' });
  finishApply({ source_text: IMPROVED.source_text });
  assert.equal(read().source.markdown, SOURCE_TEXT);
  assert.equal(read().translation.markdown, TRANSLATED_TEXT);
  assert.equal(repo.head(), before);
  const newer = SOURCE_TEXT.replace('The export works.', 'The export works offline.');
  repo.write({ [SOURCE]: newer });
  finishApply(IMPROVED);
  assert.equal(read().source.markdown, newer);
  assert.equal(read().translation.markdown, TRANSLATED_TEXT);
  assert.equal(repo.head(), before);
});

test('#829 sign-off waits for the edit gate and all recorded answers in both languages', (t) => {
  const { repo, read, sign, answer, openGate } = setup(t);
  assert.throws(sign, /ready before signing off/);
  openGate();
  assert.throws(sign, /required product questions/);
  assert.throws(answer, /required product questions/);
  repo.write({ [SOURCE]: SOURCE_TEXT.replace('**Recommended:** CSV', "**Chosen:** I don't know") });
  assert.throws(sign, /required product questions/);
  repo.write({ [TRANSLATION]: TRANSLATED_TEXT.replace('**Recomendado:** CSV', '**Escolhido:** N\u00e3o sei') });
  assert.throws(answer, /Sign off the document/);
  assert.equal(sign().status, 'accepted');
  assert.doesNotThrow(answer);
  assert.match(read().translation.markdown, /\*\*Escolhido:\*\* N\u00e3o sei/);
});
