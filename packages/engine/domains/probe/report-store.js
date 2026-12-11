// @ts-check
// #598 The probe's reports, kept for the project: one JSON file per probe under
// <workspace>/probe/<projectId>/<finished_at>.json, so the next probe compares with the last one and says its
// time and cost before it starts. Each report is a new file, never rewritten: a plain write (no state-file.js,
// which would put this module in the frozen module cycle); a file cut short is skipped by lastReport.
// - saveReport(workspace, projectId, report) → the file written
// - lastReport(workspace, projectId) → the most recent report, or null before the first probe

'use strict';

const fs = require('fs');
const path = require('path');

const safeName = (s) => String(s || '').replace(/[^\w.-]/g, '_') || 'project';
const folderOf = (workspace, projectId) => path.join(workspace, 'probe', safeName(projectId));

/** @param {string} workspace @param {string} projectId @param {any} report */
function saveReport(workspace, projectId, report) {
  const at = report?.finished_at || new Date().toISOString();
  const file = path.join(folderOf(workspace, projectId), `${safeName(at)}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...report, finished_at: at }, null, 2)}\n`);
  return file;
}

/** @param {string} workspace @param {string} projectId */
function lastReport(workspace, projectId) {
  const dir = folderOf(workspace, projectId);
  let names;
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort(); } catch { return null; }
  // ISO times sort as text: the last name is the latest; an unreadable file falls back to the one before
  for (const name of names.reverse()) {
    try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { /* the one before */ }
  }
  return null;
}

module.exports = {
  lastReport,
  saveReport,
};
