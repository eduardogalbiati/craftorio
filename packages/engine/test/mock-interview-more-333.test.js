// #333 The simulated provider's answer to the interview's "Answer more questions" request (engine/mock-interview.js
// applyMockInterview): the edit gate's request on the whole intent gets the whole draft again (its sections kept),
// one question fewer left open, never the generic placeholder text that would replace the document.
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyMockInterview } = require('../engine/mock-interview');

const more = [
  "Request: Build the owner's new interview answers into the draft (a question now answered leaves Open questions):",
  'Which columns does the file hold? Title, status, cost and dates',
  'Document: the intent of `2026-12-07-export-runs-as-csv`.',
].join('\n');
const first = 'Write the first draft of the intent of `2026-12-07-export-runs-as-csv`. The owner went through a short interview.';

test('#333 "Answer more questions": the whole intent again, its sections kept and one open decision fewer', () => {
  const draft = { source_text: 'x', translation_text: 'y' };
  const again = { source_text: 'x', translation_text: 'y' };
  applyMockInterview(draft, first, 1);
  applyMockInterview(again, more, 1);
  for (const h of ['# Intent: Export runs as csv', '## Problem', '## Proposed outcome', '## Open questions']) assert.ok(again.source_text.includes(h), h);
  assert.ok(again.translation_text.includes('## Problema'));
  const decisions = (md) => (md.match(/^\*\*D\d+\./gm) || []).length;
  assert.equal(decisions(draft.source_text), 2);
  assert.equal(decisions(again.source_text), 1);
  assert.notEqual(again.source_text, draft.source_text);
});

test('#333 another edit request keeps the generic answer', () => {
  const out = { source_text: 'x' };
  applyMockInterview(out, 'Request: shorten this passage', 2);
  assert.equal(out.source_text, 'x');
});
