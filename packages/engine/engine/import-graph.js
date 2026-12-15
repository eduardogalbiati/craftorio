// @ts-check
// The import graph's answers without stopping the engine (#657): affected-tests.js reads and parses every
// source file of a project, seconds of work on a big repository, and no channel answers while the engine's
// own thread does it. The engine asks here: each function is the one of the same name in affected-tests.js,
// run in one worker thread (import-graph-worker.js) kept for the next calls, and gives a Promise of its
// result. A worker that cannot start or stops: the work is done on this thread, as before, and the log
// says why; an error of the work itself rejects. Scripts, which serve nobody meanwhile, keep calling affected-tests.js.

'use strict';

const path = require('path');
const { SHARE_ENV } = require('worker_threads');
const { workerClient } = require('../domains/machine/worker-client');
const graph = require('./affected-tests');

// the engine's own environment, as it is now: the graph's git calls read it (a copy would be the one of the worker's start)
const worker = workerClient(path.join(__dirname, 'import-graph-worker.js'), { env: SHARE_ENV });

/**
 * @template {'affectedTests' | 'classifyFailures' | 'relatedTests' | 'testMap'} N
 * @param {N} name
 * @returns {(opts: any) => Promise<any>}
 */
const offThread = (name) => async (opts) => {
  try {
    return await worker({ name, opts });
  } catch (e) {
    if (e instanceof Error && 'answered' in e) throw e;
    // the engine stops answering while the work runs here: the log says why
    console.error('import graph worker:', e instanceof Error ? e.message : e);
    return graph[name](opts);
  }
};

module.exports = {
  affectedTests: offThread('affectedTests'),
  classifyFailures: offThread('classifyFailures'),
  relatedTests: offThread('relatedTests'),
  testMap: offThread('testMap'),
};
