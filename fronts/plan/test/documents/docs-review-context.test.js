'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const review = require('../../views/docs/docs-review.js');
const diff = require('../../views/docs/docs-diff.js');

global.t = (key) => key;
global.esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

test('Review in context marks a single literal passage and escapes the document', () => {
  const html = review.passageHtml('Intro <script>\n\n**R1.** A+b?\nDone.', 'R1. A+b?', diff);
  assert.match(html, /Intro &lt;script&gt;\n\n<mark>R1\. A\+b\?<\/mark>\nDone\./);
  for (const text of ['one one', 'unrelated']) {
    const stale = review.passageHtml(text, 'one', diff);
    assert.doesNotMatch(stale, /<mark>/);
    assert.match(stale, /<blockquote>/);
  }
});

test('Review tabs show the chosen version or both, and the changed words only are marked', () => {
  const html = (mode) => review.comparisonHtml('Keep old text.', 'Keep new text.', mode, diff);
  assert.match(html('compare'), /Keep <mark>old<\/mark> text\..*Keep <mark>new<\/mark> text\./);
  assert.doesNotMatch(html('before'), /new/);
  assert.doesNotMatch(html('after'), /old/);
  assert.match(html('after'), /version-after" aria-pressed="true"/);
});

test('Review links distinguish optional and required independently of section reading', () => {
  const entry = { index: 2, note: { text: 'Improve this' }, state: 'open' };
  assert.match(review.noteLink(entry, true, true), /docs.review_optional_label/);
  entry.note.severity = 'major';
  assert.match(review.noteLink(entry, false, true), /docs.review_required_label/);
  assert.match(review.composeHtml(entry.note, false, false), /review-send" disabled/);
  assert.match(review.composeHtml(entry.note, true, true), /review-send" disabled/);
  for (const [busy, session, reason] of [[true, true, 'docs.review_busy'], [false, false, 'docs.review_unavailable_send']]) {
    const form = review.composeHtml(entry.note, busy, session);
    assert.ok(form.includes('aria-describedby="docs-review-send-hint" title="' + reason + '"'));
    assert.ok(form.includes('id="docs-review-send-hint" role="status">' + reason + '</p>'));
  }
  assert.match(review.composeHtml(entry.note, false, true), /review-send">/);
  entry.state = 'done';
  assert.match(review.noteLink(entry, false, true), /docs.review_resolved_label/);
});
