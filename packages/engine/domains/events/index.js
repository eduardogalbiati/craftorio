// @ts-check
// The events module's public entry (#999): what other modules may use of packages/engine/domains/events/.
// A file outside the module requires this entry, never one of the module's files (scripts/layers.js, the
// deep-import rule). Each export is read from its file when it is first used, and its types are the
// implementation's (typeof import), the module's contract. Recording an event needs none of it: any module
// calls packages/shared/event-record.js.

module.exports = {
  /**
   * Each event's name and the module that owns it.
   * @returns {typeof import('./event-catalog').EVENT_CATALOG}
   */
  get EVENT_CATALOG() { return require('./event-catalog').EVENT_CATALOG; },
  /**
   * The entries of a catalog with a bad name or an unknown module, one text each.
   * @returns {typeof import('./event-catalog').catalogProblems}
   */
  get catalogProblems() { return require('./event-catalog').catalogProblems; },
  /**
   * Keeps recorded events on disk, clean and apart by project (#1002).
   * @returns {typeof import('./event-hub').createEventHub}
   */
  get createEventHub() { return require('./event-hub').createEventHub; },
};
