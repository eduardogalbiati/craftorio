// @ts-check
// #1017: the record of a failed dependency install of an import (installDeps, service/areas/project-onboarding.js).
// A failed install is recorded once as project.install.failed, with no run: the command, a short excerpt of its
// output (no colour codes, an address's password masked) and onboarding:install-deps as its action. A retry that
// fails again records nothing more; one that works closes it (project.install.completed). The clone's failure is
// recorded by the clone job (domains/project/projects.js), never by follow; a removal closes both
// (projects.removeProject, project.import.removed). The open failures live in this process only (no schema change).

const path = require('path');
const { recordEvent, recordFailure } = require('@craftorio/shared/event-record');
const { stripAnsi } = require('../engine/ci-reports');
const { safeUrl } = require('../engine/push-access');

// the characters of a failed install's output its record keeps (the end, where npm says why)
const INSTALL_EXCERPT_CHARS = 1500;

// the projects whose failed install is recorded and not closed yet, by projects folder and id
const open = new Set();
const keyOf = (projectsDir, projectId) => `${path.resolve(projectsDir)}\n${projectId}`;

/**
 * Records a failed install once, or closes the open record when the install worked.
 * @param {string} projectsDir
 * @param {string} projectId
 * @param {string} subject the import's subject (projects.importSubject), shared with the clone and the removal
 * @param {{ code?: number, output?: string, fallback?: string } | null | undefined} r installWithFallback's answer
 * @param {string} command the install command offered
 * @param {string} why the failure's reason
 */
function noteInstall(projectsDir, projectId, subject, r, command, why) {
  const key = keyOf(projectsDir, projectId);
  if (r?.code === 0) {
    if (open.delete(key)) recordEvent({ kind: 'success', name: 'project.install.completed', module: 'service-projects', scope: { projectId }, correlation: { subject } });
    return;
  }
  if (open.has(key)) return;
  open.add(key);
  const excerpt = safeUrl(stripAnsi(String(r?.output || ''))).trim().slice(-INSTALL_EXCERPT_CHARS);
  recordFailure(new Error(safeUrl(why)), {
    name: 'project.install.failed',
    module: 'service-projects',
    scope: { projectId },
    correlation: { subject },
    evidence: { facts: { command: safeUrl(command), ...(r?.fallback ? { fallback: safeUrl(r.fallback) } : {}), excerpt } },
    actions: [{ channel: 'onboarding:install-deps', params: { projectId } }],
  });
}

/**
 * Forgets a removed project's open install failure (its removal closed the record).
 * @param {string} projectsDir
 * @param {string} projectId
 */
function forgetInstall(projectsDir, projectId) {
  open.delete(keyOf(projectsDir, projectId));
}

module.exports = {
  forgetInstall,
  noteInstall,
};
