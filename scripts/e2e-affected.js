// The E2E selection of a pull request in CI (ci.yml's `e2e` job, owner decision of 2026-12-07): the
// files the PR changed → the screen suites of e2e-suites.json they touch, with the same mapping a run
// uses (scripts/e2e-screens.js selectE2e, #218). Unlike a run's `--changed`, the smoke set is left out:
// ci.yml's `e2e` job runs @smoke in a step of its own (#428). No suite touched (the engine, docs, CI):
// count=0 and the job passes with a note. The full suite runs every night (e2e-nightly.yml).
//   node scripts/e2e-affected.js --base HEAD^1 [--head HEAD]   git diff --name-only <base> <head>
//   node scripts/e2e-affected.js --files a.js,b.js             the given files (tests, by hand)
// Writes to $GITHUB_OUTPUT (stdout when unset):
//   count=<n>   suites=<a,b>   grep=@screen-a(?![-a-z])|@screen-b(?![-a-z])
// and logs each suite with the files that matched it (suiteLines).
//   affected({ root, files }) → { count, suites, grep, lines }

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { grepOf, selectE2e, suiteLines } = require('./e2e-screens');

const ROOT = path.join(__dirname, '..');

/** The touched suites of `files`, their grep without @smoke (empty when none) and the log lines. */
function affected({ root = ROOT, files = [] } = {}) {
  const { suites } = selectE2e({ root, files });
  const names = suites.map((s) => s.suite);
  const grep = names.length ? grepOf([], names).replace(/\|@smoke$/, '') : '';
  const lines = names.length
    ? suiteLines(suites)
    : ['E2E: no screen suite touched by this change: nothing to run (the smoke set runs in its own step; the full suite every night)'];
  return { count: names.length, suites: names, grep, lines };
}

/** { base, head, files }: `--base <ref>`, `--head <ref>` (HEAD), `--files <a,b>` (null without it). */
function parseArgs(argv) {
  const out = { base: null, head: 'HEAD', files: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') out.base = argv[++i] || '';
    else if (argv[i] === '--head') out.head = argv[++i] || 'HEAD';
    else if (argv[i] === '--files') out.files = String(argv[++i] || '').split(',').map((f) => f.trim()).filter(Boolean);
  }
  return out;
}

const diffFiles = (root, base, head) => execFileSync('git', ['diff', '--name-only', '--no-renames', base, head], { cwd: root, encoding: 'utf8' })
  .split('\n').map((l) => l.trim()).filter(Boolean);

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (!args.files && !args.base) { console.error('e2e-affected: --base <ref> or --files <a,b> is required'); return 2; }
  const files = args.files || diffFiles(ROOT, args.base, args.head);
  const res = affected({ root: ROOT, files });
  console.log(`E2E: ${files.length} changed file(s)`);
  for (const line of res.lines) console.log(line);
  const out = `count=${res.count}\nsuites=${res.suites.join(',')}\ngrep=${res.grep}\n`;
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = {
  affected,
  parseArgs,
};
