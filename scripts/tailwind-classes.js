// #872 The Tailwind rules of the renderer (phase 0 of moving the UI to Tailwind), `npm run check` rule
// `tailwind` (scripts/check.js):
// - the committed packages/ui-kit/tailwind/tailwind.css is what scripts/build-tailwind.js builds now
//   ([fix: node scripts/build-tailwind.js]); skipped without the tailwindcss dev dependency;
// - no generated utility has the name of a class the app's stylesheets define or its markup writes
//   (`.hidden`, `.block`, `.grow`…): such a name goes to tailwind.src.css's `@source not inline` list (the
//   collision list, docs/agents/renderer/tailwind.md) until its screen migrates and renames it;
// - a migrated file (MIGRATED: styled with utilities) never builds a class name by concatenation
//   (`'pill-' + tone`, `gap-${n}`, `${size}-4`): Tailwind only finds whole class names. A name that must
//   stay dynamic lists its variants in tailwind.src.css (`@source inline("pill-{ok,warn}")`) and its line
//   says so with the comment `tailwind: inline`;
// - no new .css file under fronts/*/views/: the screens' stylesheets are frozen in VIEW_CSS, a list that
//   only shrinks (each screen's migration deletes its own .css and its line).
// A tree without tailwind.src.css (another project checked with this script) has no findings.
// Checked by test/tailwind-classes-872.test.js.
//
//   node scripts/tailwind-classes.js   report, exit 1 on a finding

const fs = require('fs');
const path = require('path');
const {
  CLASS_LIST,
  CLASS_VALUE,
  classNames,
  compileCss,
  ENTRY,
  FIX,
  markupClassNames,
  OUT,
  sourceFiles,
} = require('./build-tailwind');
const { frontSourceFiles, listFiles } = require('./source-tree');

const ROOT = path.join(__dirname, '..');

// the renderer files styled with Tailwind utilities (path from the repository root, with /), sorted:
// each screen's migration adds its files
const MIGRATED = [];

// the screens' own stylesheets still to migrate (path from the repository root, with /), sorted: only shrinks
const VIEW_CSS = [
  'fronts/ai/views/agents/agents.css',
  'fronts/ai/views/errors/errors.css',
  'fronts/ai/views/nightwatch/nightwatch.css',
  'fronts/ai/views/oracle/oracle.css',
  'fronts/ai/views/skills/skills.css',
  'fronts/ai/views/usage/usage.css',
  'fronts/analyser/views/analytics/analytics-insights.css',
  'fronts/analyser/views/analytics/analytics.css',
  'fronts/analyser/views/project/project-city-agents.css',
  'fronts/analyser/views/project/project-city-impact.css',
  'fronts/analyser/views/project/project-city-release.css',
  'fronts/analyser/views/project/project-city.css',
  'fronts/analyser/views/project/project-probe.css',
  'fronts/analyser/views/project/project-settings.css',
  'fronts/analyser/views/project/project.css',
  'fronts/build/views/artifacts/artifacts.css',
  'fronts/build/views/backlog/backlog.css',
  'fronts/build/views/projects/project-import.css',
  'fronts/build/views/projects/project-probe-offer.css',
  'fronts/build/views/pulls/pulls-preview.css',
  'fronts/build/views/pulls/pulls.css',
  'fronts/build/views/releases/releases.css',
  'fronts/build/views/run/run-activity.css',
  'fronts/build/views/run/run-deliveries.css',
  'fronts/build/views/run/run-diagnostics.css',
  'fronts/build/views/run/run-metrics.css',
  'fronts/build/views/run/run-overview.css',
  'fronts/build/views/run/run-timeline.css',
  'fronts/build/views/run/run.css',
  'fronts/build/views/runchat/runchat.css',
  'fronts/build/views/sessions/sessions.css',
  'fronts/build/views/supervisor/supervisor.css',
  'fronts/build/views/workflows/builder.css',
  'fronts/build/views/workflows/workflows-runs.css',
  'fronts/build/views/workflows/workflows.css',
  'fronts/plan/views/arena/arena.css',
  'fronts/plan/views/discovery/discovery.css',
  'fronts/plan/views/docs/docs.css',
  'fronts/plan/views/duo/duo.css',
  'fronts/plan/views/inbox/inbox.css',
  'fronts/plan/views/mockups/mockups.css',
];

const ALLOW = /tailwind:\s*inline/;
// a class value or classList argument that glues an interpolation to a name: `pill-${tone}`, `${size}-4`
const GLUED = /[\w:/-]\$\{|\}[\w/-]/;
// a string that ends in a name's prefix, then `+`: 'pill-' + tone
const CONCAT = /(["'`])[\w:/-]*[-:]\1\s*\+/;

/** The lines of a text that build a class name by concatenation: [{ line, text }]. */
function dynamicClasses(text) {
  const out = [];
  String(text).split('\n').forEach((line, i) => {
    if (ALLOW.test(line)) return;
    const values = [...line.matchAll(CLASS_VALUE)].map((m) => m[2]);
    const lists = [...line.matchAll(CLASS_LIST)].map((m) => m[1]);
    const glued = [...values, ...lists].some((v) => GLUED.test(v));
    const concat = /class/i.test(line) && CONCAT.test(line);
    if (glued || concat) out.push({ line: i + 1, text: line.trim() });
  });
  return out;
}

// the .css files under fronts/*/views/, paths from root with /, sorted
function viewCssFiles(root) {
  const fronts = path.join(root, 'fronts');
  if (!fs.existsSync(fronts)) return [];
  return fs.readdirSync(fronts, { withFileTypes: true }).filter((e) => e.isDirectory())
    .flatMap((e) => listFiles(root, `fronts/${e.name}/views`, /\.css$/)).filter((f) => !/\/test\//.test(f)).sort();
}

/** The new .css files under fronts/*\/views/, and the frozen ones gone from disk (to drop from the list). */
function checkViewCss(root = ROOT, frozen = VIEW_CSS) {
  const files = viewCssFiles(root);
  const known = new Set(frozen);
  const onDisk = new Set(files);
  return [
    ...files.filter((f) => !known.has(f)).map((file) => ({ file, message: `${file} is a new screen stylesheet: style the screen with Tailwind utilities in its markup (a repeated pattern: @apply in packages/ui-kit/tailwind/components.css), no .css per screen (#872).` })),
    ...frozen.filter((f) => !onDisk.has(f)).map((file) => ({ file, message: `${file} is gone: remove it from VIEW_CSS in scripts/tailwind-classes.js (the list only shrinks).` })),
  ];
}

/** The class names concatenated in the migrated files. */
function checkDynamicClasses(root = ROOT, migrated = MIGRATED) {
  return migrated.flatMap((file) => {
    const abs = path.join(root, file);
    if (!fs.existsSync(abs)) return [{ file, message: `${file} is listed in MIGRATED (scripts/tailwind-classes.js) but does not exist.` }];
    return dynamicClasses(fs.readFileSync(abs, 'utf8')).map((d) => ({ file, message: `${file}:${d.line} builds a class name by concatenation (${d.text.slice(0, 80)}): Tailwind only finds whole class names; write each name whole, or list the variants in packages/ui-kit/tailwind/tailwind.src.css with @source inline() and mark the line \`tailwind: inline\`.` }));
  });
}

/** The class names the app's own stylesheets define or its markup writes, as a Set. */
function appClassNames(root = ROOT) {
  const out = new Set();
  for (const f of frontSourceFiles(root).filter((x) => x.endsWith('.css') && !x.includes('/tailwind/'))) for (const c of classNames(fs.readFileSync(path.join(root, f), 'utf8'))) out.add(c);
  for (const f of sourceFiles(root)) for (const c of markupClassNames(fs.readFileSync(path.join(root, f), 'utf8'))) out.add(c);
  return out;
}

/** The generated utilities named like an app class: [{ file, message }]. */
function collisions(css, appClasses) {
  return classNames(css).filter((c) => appClasses.has(c)).map((c) => ({ file: OUT, message: `the utility .${c} has the name of an app class: add @source not inline("${c}") to packages/ui-kit/tailwind/tailwind.src.css (the collision list), or rename the app's class [fix: ${FIX}].` }));
}

/** Every finding of the rule: [{ file, message }]; none in a tree without the Tailwind entry (another project). */
async function checkTailwind(root = ROOT) {
  if (!fs.existsSync(path.join(root, ENTRY))) return [];
  const problems = [...checkViewCss(root), ...checkDynamicClasses(root)];
  const built = await compileCss({ root });
  if (!built) return problems;
  problems.push(...collisions(built.css, appClassNames(root)));
  const out = path.join(root, OUT);
  const committed = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').replace(/\r\n/g, '\n') : null;
  if (committed !== built.css) problems.push({ file: OUT, message: `${OUT} is not current [fix: ${FIX}]` });
  return problems;
}

if (require.main === module) {
  checkTailwind().then((problems) => {
    for (const p of problems) console.log(p.message);
    if (problems.length) process.exitCode = 1;
  });
}

module.exports = {
  appClassNames,
  checkDynamicClasses,
  checkTailwind,
  checkViewCss,
  collisions,
  dynamicClasses,
  MIGRATED,
  VIEW_CSS,
  viewCssFiles,
};
