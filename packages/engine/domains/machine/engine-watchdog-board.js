// @ts-check
// The board of a served engine's watchdog (#975): the places of the shared Int32Array the engine's thread writes
// (engine-watchdog.js) and the watchdog's thread reads (engine-watchdog-worker.js). `work` and `waiting` hold a count,
// then that many ids of names.

const SLOTS = { work: 8, waiting: 32 };
const AT = { beat: 0, ready: 1, work: 2, waiting: 2 + 1 + SLOTS.work };
const SIZE = AT.waiting + 1 + SLOTS.waiting;

module.exports = {
  AT,
  SIZE,
  SLOTS,
};
