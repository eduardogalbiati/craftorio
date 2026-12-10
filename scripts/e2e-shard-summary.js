// The summary of one E2E shard of CI (ci.yml's `e2e` job, #563): reads Playwright's JSON report
// (.test-output/e2e/results.json) and appends to the job's summary ($GITHUB_STEP_SUMMARY) the shard, its
// suites and how many scenarios passed, failed and were not run. When the shard ran out of time
// (Playwright's --global-timeout: the report's "Timed out waiting …" error) it says so, with how many
// scenarios were left and which, and prints a ::error annotation, instead of a bare "cancelled". No report
// (the job stopped before Playwright wrote one): a line saying so. It never fails the step itself.
//   node scripts/e2e-shard-summary.js --shard 2/15 [--suites a,b] [--limit 15] [results.json]
//   summarize(report) → { passed, failed, skipped, notRun: [{ file, title }], timedOut, total, ms }
//   markdown({ shard, suites, limit, report }) → { text, annotation }

'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_RESULTS = path.join(__dirname, '..', '.test-output', 'e2e', 'results.json');
const LISTED = 30;
// the report's error messages carry the terminal's colour codes
const plain = (s) => String(s || '').replace(/\u001b\[[0-9;]*m/g, '');
const TIMED_OUT = /Timed out waiting [\d.]+s for the /;

/** The counts of a Playwright JSON report; a test with no result, or interrupted, was not run. */
function summarize(report) {
  const out = { passed: 0, failed: 0, skipped: 0, notRun: [], timedOut: false, total: 0, ms: report?.stats?.duration ?? null };
  out.timedOut = (report?.errors || []).some((e) => TIMED_OUT.test(plain(e.message)));
  const walk = (suite, titles) => {
    const here = suite.title && !/\.(feature|spec)\.js$|\.feature$/.test(suite.title) ? [...titles, suite.title] : titles;
    for (const spec of suite.specs || []) {
      for (const t of spec.tests || []) {
        out.total++;
        const last = (t.results || []).at(-1);
        if (t.expectedStatus === 'skipped') out.skipped++;
        else if (!last || last.status === 'interrupted' || last.status === 'skipped') out.notRun.push({ file: spec.file || suite.file || '', title: [...here, spec.title].join(' › ') });
        else if (t.status === 'expected' || t.status === 'flaky') out.passed++;
        else out.failed++;
      }
    }
    for (const child of suite.suites || []) walk(child, here);
  };
  for (const s of report?.suites || []) walk(s, []);
  return out;
}

/** The job summary's Markdown and the annotation to print (null when the shard did not run out of time). */
function markdown({ shard, suites = '', limit = null, report }) {
  const head = [`### E2E shard ${shard}`, '', `Suites: ${suites ? suites.split(',').join(', ') : 'none (the smoke set only)'}${shard.startsWith('1/') && suites ? ', and the smoke set' : ''}`, ''];
  if (!report) {
    const why = 'no E2E report: the shard stopped before Playwright wrote its results (a setup step failed, or the job reached its own time limit); see the log';
    return { text: [...head, `**${why[0].toUpperCase()}${why.slice(1)}.**`, ''].join('\n'), annotation: `::error title=E2E shard ${shard}::${why}` };
  }
  const s = summarize(report);
  const time = s.ms == null ? '' : `, ${(s.ms / 60000).toFixed(1)} min`;
  const lines = [...head, `${s.passed} passed, ${s.failed} failed, ${s.notRun.length} not run${s.skipped ? `, ${s.skipped} skipped on purpose` : ''} (of ${s.total})${time}`, ''];
  let annotation = null;
  if (s.timedOut || s.notRun.length) {
    const reason = s.timedOut ? 'ran out of time' : 'stopped early';
    const why = s.timedOut ? ` (Playwright's ${limit ? `${limit}-minute ` : ''}limit for the shard)` : '';
    lines.push(`**The shard ${reason}${why}: ${s.notRun.length} of ${s.total} scenarios were left.**`, '');
    for (const t of s.notRun.slice(0, LISTED)) lines.push(`- \`${t.file}\` › ${t.title}`);
    if (s.notRun.length > LISTED) lines.push(`- … and ${s.notRun.length - LISTED} more`);
    lines.push('');
    annotation = `::error title=E2E shard ${shard} ${reason}::${s.notRun.length} of ${s.total} scenarios were left${why}; the job summary lists them`;
  }
  return { text: lines.join('\n'), annotation };
}

/** { shard, suites, limit, file } from the command line. */
function parseArgs(argv) {
  const out = { shard: '1/1', suites: '', limit: null, file: DEFAULT_RESULTS };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--shard') out.shard = argv[++i] || '1/1';
    else if (argv[i] === '--suites') out.suites = argv[++i] || '';
    else if (argv[i] === '--limit') out.limit = Number(argv[++i]) || null;
    else out.file = path.resolve(argv[i]);
  }
  return out;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  let report = null;
  try { report = JSON.parse(fs.readFileSync(args.file, 'utf8')); } catch { report = null; }
  const { text, annotation } = markdown({ ...args, report });
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  console.log(text);
  if (annotation) console.log(annotation);
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = {
  markdown,
  parseArgs,
  summarize,
};
