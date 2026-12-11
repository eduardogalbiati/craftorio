// @ts-check
// The triggers module's public entry (#176): what other modules may use of packages/engine/domains/triggers/.
// A file outside the module requires this entry, never one of the module's files (scripts/layers.js, the
// deep-import rule). Each export is read from its file when it is first used, so requiring the entry loads no
// more than the old deep require did. Its types are the implementation's (typeof import), the module's contract.

module.exports = {
  /**
   * The trigger rules of a project manifest checked: the rules kept and a problem per refused rule.
   * @returns {typeof import('./triggers').validateTriggers}
   */
  get validateTriggers() { return require('./triggers').validateTriggers; },
  /**
   * Claims a platform event once per project, so two watchers never start the same run.
   * @returns {typeof import('./triggers').claimEvent}
   */
  get claimEvent() { return require('./triggers').claimEvent; },
  /**
   * #598 The config_changed event of a project from the fingerprint of its settings and CI files at HEAD.
   * @returns {typeof import('./triggers').configEvents}
   */
  get configEvents() { return require('./triggers').configEvents; },
  /**
   * #598 The files whose change at HEAD is a config_changed event.
   * @returns {typeof import('./triggers').CONFIG_FILES}
   */
  get CONFIG_FILES() { return require('./triggers').CONFIG_FILES; },
  /**
   * The watcher that polls each project's platform events and starts the runs their rules name.
   * @returns {typeof import('./triggers').createTriggerWatcher}
   */
  get createTriggerWatcher() { return require('./triggers').createTriggerWatcher; },
  /**
   * The notice a run started by an event shows its agents ('' for no event).
   * @returns {typeof import('./triggers').eventNotice}
   */
  get eventNotice() { return require('./triggers').eventNotice; },
  /**
   * The watcher's saved state of a project.
   * @returns {typeof import('./triggers').readTriggerState}
   */
  get readTriggerState() { return require('./triggers').readTriggerState; },
  /**
   * Whether an event's actor may start a run (their permission on the repository).
   * @returns {typeof import('./platform-events').authorizeActor}
   */
  get authorizeActor() { return require('./platform-events').authorizeActor; },
  /**
   * The platform's events of a repository since a time (GitHub or GitLab).
   * @returns {typeof import('./platform-events').readEvents}
   */
  get readEvents() { return require('./platform-events').readEvents; },
};
