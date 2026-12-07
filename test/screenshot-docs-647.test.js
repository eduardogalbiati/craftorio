// #647 Write doc phase 1 (docs/work/write-doc/plan.md, Proof): the screenshot seed of the Documents
// screen, `npm run screenshot -- --view docs --mode <list|editor|changes|review|sign-off>`.
// Plain Node only: no Electron window is opened here.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const load = () => require(path.join(__dirname, '..', 'scripts', 'screenshot', 'views', 'docs.js'));

test('#647 the docs screenshot view exports a seed function', () => {
  assert.equal(typeof load().seed, 'function');
});

// #319 adds `idea`: the New item composer with an idea typed and its title suggested
// #327 adds `decisions`: a draft's open decisions as option cards
// #328 adds `writer` and `queue` (frames C3, C3b) and one mode per run moment (frames C4a to C4d)
// #333 adds the interview's understanding, question and ready cards (frames C7b, C7c)
test('#647 #319 #327 #328 #333 the docs screenshot view has the modes list, idea, editor, changes, review, sign-off, decisions, the writer, its queue, the run moments and the interview', () => {
  assert.deepEqual(load().modes, ['list', 'idea', 'editor', 'changes', 'review', 'sign-off', 'decisions', 'writer', 'queue', 'moment-draft', 'moment-applying', 'moment-reviewing', 'moment-merging', 'interview-understanding', 'interview-question', 'interview-ready']);
});
