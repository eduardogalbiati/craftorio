// @ts-check
// A project's security store (#154): <workspace>/security/<project id>/findings.json
// ({ version, lastRun, tools, findings }), its one reader and writer. It is a small module of its own (a utility of
// scripts/layers.js) so the project panel's grades (#597, domains/project/project-grades.js) and the security module
// (domains/security/security-findings.js, which keeps the store's rules and re-exports these) read the same file the
// same way: project may not require security (the module cycle may only shrink).
// - securityRoot(workspaceRoot): the folder of every project's store (<workspace>/security);
// - readSecurityStore(root, projectId): the store, an empty one when there is none or it cannot be read;
// - writeSecurityStore(root, projectId, state, now): saves it, without the findings fixed more than KEEP_FIXED_DAYS ago;
// - emptySecurityStore(): a store with no run.
'use strict';

const fs = require('fs');
const path = require('path');

const VERSION = 1;
const DAY = 864e5;
const KEEP_FIXED_DAYS = 90;

/** The folder of every project's security store. */
const securityRoot = (workspaceRoot) => path.join(workspaceRoot, 'security');
const fileOf = (root, projectId) => path.join(root, path.basename(String(projectId)), 'findings.json');
/** @typedef {{ version: number, lastRun: string | null, tools: Record<string, any>, findings: Record<string, any> }} SecurityStore */
/** @returns {SecurityStore} */
const emptySecurityStore = () => ({ version: VERSION, lastRun: null, tools: {}, findings: {} });

/**
 * The project's store, an empty one when there is none (or it cannot be read).
 * @param {string} root
 * @param {string} projectId
 * @returns {SecurityStore}
 */
function readSecurityStore(root, projectId) {
  try {
    const saved = JSON.parse(fs.readFileSync(fileOf(root, projectId), 'utf8'));
    if (!saved || typeof saved !== 'object' || typeof saved.findings !== 'object' || !saved.findings) return emptySecurityStore();
    return { ...emptySecurityStore(), ...saved, tools: saved.tools || {} };
  } catch {
    return emptySecurityStore();
  }
}

/**
 * Saves the store, without the findings fixed more than KEEP_FIXED_DAYS ago.
 * @param {string} root
 * @param {string} projectId
 * @param {SecurityStore} state
 * @param {Date} [now]
 */
function writeSecurityStore(root, projectId, state, now = new Date()) {
  const limit = now.getTime() - KEEP_FIXED_DAYS * DAY;
  const findings = Object.fromEntries(Object.entries(state.findings).filter(([, f]) => !f.fixedAt || Date.parse(f.fixedAt) > limit));
  const file = fileOf(root, projectId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ ...state, version: VERSION, findings }, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

module.exports = {
  emptySecurityStore,
  readSecurityStore,
  securityRoot,
  writeSecurityStore,
};
