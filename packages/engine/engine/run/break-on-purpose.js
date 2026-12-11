// @ts-check
// #598 One thing broken on purpose (`type: break_on_purpose`, the probe's; any workflow may use it), in a
// throwaway copy only: one operator of one source file with logic is turned around (`a + b` → `a - b`,
// `===` → `!==`, `<` → `>=`...), on a `return` line of the first file that has one, else on the first line with
// logic (never an import/export/use line), and the change is described for the report (did a test notice?). Never a test (filtered-command.js TEST_FILE), a doc, a config or a dependency folder.
// - breakOnPurpose({ dir }) → { file (relative, with /), line, description } or null (nothing with logic)
// - methods.runBreakOnPurposeStep: the step, in the run's checkout; output status pass (+ file, description) or none

'use strict';

const fs = require('fs');
const path = require('path');
const { TEST_FILE } = require('../filtered-command');

// #610: the languages the rest of the engine knows (security-tools.js CODE_EXTENSIONS) and the web components'
const SOURCE = /\.(c|m)?[jt]sx?$|\.(vue|svelte|py|go|rb|java|kt|cs|rs|php|swift|scala|c|cc|cpp|dart|ex|exs)$/;
const IS_TEST = new RegExp(TEST_FILE.source);
const SKIPPED_DIRS = new Set(['.git', '__tests__', 'build', 'coverage', 'dist', 'doc', 'docs', 'e2e', 'examples', 'fixtures', 'node_modules', 'out', 'spec', 'target', 'test', 'tests', 'vendor']);
const CONFIG = /(^|\/)\.|\.config\.[cm]?[jt]s$|(^|\/)(setup|conftest|manage)\.py$|\.d\.ts$/;
const MAX_FILES = 5000;
// the operators turned around, in order: the first one found on a line wins
const SWAPS = [
  [' === ', ' !== '],
  [' !== ', ' === '],
  [' == ', ' != '],
  [' != ', ' == '],
  [' <= ', ' > '],
  [' >= ', ' < '],
  [' < ', ' >= '],
  [' > ', ' <= '],
  [' && ', ' || '],
  [' || ', ' && '],
  [' + ', ' - '],
  [' - ', ' + '],
  [' * ', ' / '],
];
const COMMENT = /^\s*(\/\/|\/?\*|#|--)/;
// a module line, not logic (`import * as fs`, `export * from`, `from x import *`, `use a::*`)
const MODULE_LINE = /^\s*(import|export|from|use|package|require)\b/;
const RETURN = /\breturn\b/;

/** The source files of `dir` that may be broken, relative with /, sorted. */
function sourceFiles(dir) {
  const files = [];
  const walk = (rel) => {
    if (files.length >= MAX_FILES) return;
    let entries;
    try { entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIPPED_DIRS.has(e.name) && !e.name.startsWith('.')) walk(name); continue; }
      if (e.isFile() && SOURCE.test(name) && !IS_TEST.test(name) && !CONFIG.test(name) && !/(^|\/)test_[^/]+\.py$/.test(name)) files.push(name);
    }
  };
  walk('');
  return files;
}

/** The first swap of a line outside strings and comments, or null. */
function swapIn(line) {
  if (COMMENT.test(line) || MODULE_LINE.test(line)) return null;
  for (const [from, to] of SWAPS) {
    const at = line.indexOf(from);
    if (at < 0) continue;
    const before = line.slice(0, at);
    // inside a string: an odd number of quotes before it
    if ([`'`, '"', '`'].some((q) => (before.split(q).length - 1) % 2 === 1)) continue;
    return { at, from, to };
  }
  return null;
}

/**
 * @param {{ dir: string }} opts
 * @returns {{ file: string, line: number, description: string } | null}
 */
function breakOnPurpose({ dir }) {
  // a return line of any file first (the first file that has one), else any line with logic
  const texts = new Map();
  const linesOf = (file) => {
    if (!texts.has(file)) {
      let text = null;
      try { text = fs.readFileSync(path.join(dir, file), 'utf8'); } catch { /* unreadable: skipped */ }
      texts.set(file, text == null ? null : text.split('\n'));
    }
    return texts.get(file);
  };
  const files = sourceFiles(dir);
  for (const onlyReturns of [true, false]) {
    for (const file of files) {
      const lines = linesOf(file);
      if (!lines) continue;
      for (let i = 0; i < lines.length; i++) {
        if (onlyReturns && !RETURN.test(lines[i])) continue;
        const swap = swapIn(lines[i]);
        if (!swap) continue;
        const was = lines[i].trim();
        lines[i] = lines[i].slice(0, swap.at) + swap.to + lines[i].slice(swap.at + swap.from.length);
        fs.writeFileSync(path.join(dir, file), lines.join('\n'));
        return { file, line: i + 1, description: `${file}:${i + 1}: "${swap.from.trim()}" became "${swap.to.trim()}" in \`${was.slice(0, 120)}\`` };
      }
    }
  }
  return null;
}

// the step's WorkflowRun method (run/steps.js): it breaks the run's checkout (a throwaway copy's ctx.worktree_dir)
const methods = {
  async runBreakOnPurposeStep(step) {
    const dir = this.ctx.worktree_dir;
    const broken = dir ? breakOnPurpose({ dir }) : null;
    const message = broken ? `broke ${broken.description}` : 'nothing with logic to break in the copy';
    this.emitEvent('log', { level: 'info', kind: 'break_on_purpose', step_id: step.id, message: `${step.id}: ${message}` });
    return broken ? { status: 'pass', ...broken, message } : { status: 'none', message };
  },
};

module.exports = {
  breakOnPurpose,
  methods,
};
