// @ts-check
// The pages of a project read from its files (#576): which files are screens, which pages load a script or a
// stylesheet, and the screens a change shows. The rule by name and by text is packages/shared/ui-files.js (pure);
// this module reads the disk for it. Used by the project's run defaults (its UI folders), the light path, the
// `ui_files` filters and the screenshots step. Reads only, and tolerant: what cannot be read is unknown.
// - readSmall(file): a file's text; null when it is no regular file, '' when larger than MAX_READ_BYTES;
// - findUiFolders(folder): the folders holding the project's UI files, e.g. ['web/'], ['apps/desktop/']; './' for
//   pages at the root; a page made on the server gives its views folder (`app/views/`, `src/main/webapp/`);
// - changedUiFiles(dir, files, folders): the UI files of a change: uiFiles with the markup read in `dir`, and the
//   scripts and stylesheets that a known page loads, wherever they are. Without `dir`, uiFiles by name;
// - changedPages(dir, files, folders) → { pages, every }: the pages a change shows: itself, or those that load the
//   file; `every` true when some file's pages cannot be told, so `pages` is every known one; [] for no UI change;
// - pageRoute(page, cwd): the address of a page served as a file (`/pages/menu.html`), null when its file does not
//   say it (a view that a controller renders).
// What a page loads is every script and stylesheet path written in it, followed through the relative imports of
// those files. A path from the site's root, or written in a template, matches by its end: where the site serves
// its files from is not known.

'use strict';

const fs = require('fs');
const path = require('path');
const {
  NON_UI_DIRS,
  normFolder,
  outputsMarkup,
  SCRIPT_FILE,
  SERVER_PAGE,
  STYLE_FILE,
  UI_FILE,
  uiFiles,
  uiFolders,
} = require('@craftorio/shared/ui-files');
const { listFiles } = require('./test-ids');

// a larger file is not read (a bundle, not hand-written)
const MAX_READ_BYTES = 512 * 1024;
const MAX_DEPTH = 4;
// the pages made on the server sit deeper (src/main/webapp/WEB-INF/views/users.jsp)
const MAX_SERVER_DEPTH = 8;
// folders that hold several apps: the UI folder is one level deeper (apps/web/)
const CONTAINERS = new Set(['apps', 'packages', 'services']);
// folders that hold a server's pages: the UI folder stops there, so its controllers and models stay out
const VIEW_DIRS = new Set(['components', 'pages', 'public', 'templates', 'views', 'webapp', 'www', 'wwwroot']);
// the folders a site is served from
const WEB_ROOTS = ['public', 'src/main/webapp', 'static', 'www', 'wwwroot'];
// the files that are a whole page, not a component
const PAGE_EXTS = ['.astro', '.cshtml', '.ejs', '.erb', '.handlebars', '.hbs', '.html', '.jsp', '.php', '.razor', '.twig'];
// folders whose files a controller renders or a page includes: no address of their own
const RENDERED_DIRS = /(?:^|\/)(?:includes?|layouts?|partials|templates|views|web-inf)\//i;
// (from the start of a run of path characters only: a minified line is read once)
const ASSET_PATH = /(?<![\w@~./-])[\w@~./-]+\.(?:css|js|less|mjs|sass|scss|ts)(?![\w-])/gi;
const TEMPLATE_TAG = /\{[{%]/;

/** @param {string} file @returns {string | null} */
function readSmall(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return null;
    return stat.size > MAX_READ_BYTES ? '' : fs.readFileSync(file, 'utf8');
  } catch { return null; }
}

// whether a page made on the server outputs markup, null when the file is not there
/** @param {string} dir @returns {(file: string) => boolean | null} */
const markupIn = (dir) => (file) => {
  const text = readSmall(path.join(dir, file));
  return text == null ? null : outputsMarkup(file, text);
};

// the UI folder of a page in the folder `rel` ('' for the root)
/** @param {string} rel @param {boolean} server */
function uiFolderOf(rel, server) {
  if (!rel) return './';
  const parts = rel.split('/');
  const view = server ? parts.findIndex((p) => VIEW_DIRS.has(p.toLowerCase())) : -1;
  const depth = view >= 0 ? view + 1 : CONTAINERS.has(parts[0]) && parts[1] ? 2 : 1;
  return `${parts.slice(0, depth).join('/')}/`;
}

/** @param {string} folder @returns {string[]} */
function findUiFolders(folder) {
  const found = new Set();
  const markup = markupIn(folder);
  const walk = (/** @type {string} */ rel, /** @type {number} */ depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!NON_UI_DIRS.has(e.name) && !e.name.startsWith('.') && depth < MAX_SERVER_DEPTH) walk(child, depth + 1);
        continue;
      }
      const server = SERVER_PAGE.test(e.name);
      if (!UI_FILE.test(e.name) || (!server && depth > MAX_DEPTH)) continue;
      const ui = uiFolderOf(rel, server);
      if (!found.has(ui) && (!server || markup(child))) found.add(ui);
    }
  };
  walk('', 0);
  return [...found].sort();
}

// the known pages: the whole pages under the UI folders (none: the repository), its builds, tests and docs aside
/** @param {string} dir @param {any} folders @returns {string[]} */
function knownPages(dir, folders) {
  const dirs = uiFolders(folders);
  const files = (dirs.length ? dirs : ['']).flatMap((d) => listFiles(dir, d, PAGE_EXTS, undefined, d ? undefined : NON_UI_DIRS));
  return uiFiles([...new Set(files)].sort(), folders, markupIn(dir));
}

/** @param {string} from a file @param {string} ref a path written in it */
const resolved = (from, ref) => path.posix.join(path.posix.dirname(from), ref);

// the script and stylesheet paths written in a file of `dir`, each file read once (the pages share their scripts)
/** @param {string} dir @returns {(file: string) => string[]} */
function assetReader(dir) {
  /** @type {Map<string, string[]>} */
  const read = new Map();
  return (file) => {
    const known = read.get(file);
    if (known) return known;
    const refs = (readSmall(path.join(dir, file)) || '').match(ASSET_PATH) || [];
    read.set(file, refs);
    return refs;
  };
}

// the scripts and stylesheets a page loads → whether a file is one of them
/** @param {string} dir @param {string} page @param {(file: string) => string[]} assets @returns {(file: string) => boolean} */
function loadedBy(dir, page, assets) {
  const text = readSmall(path.join(dir, page)) || '';
  const template = SERVER_PAGE.test(page) || TEMPLATE_TAG.test(text);
  const loaded = new Set();
  const ends = new Set();
  for (const ref of assets(page)) {
    if (ref.startsWith('//')) continue; // another site's
    const fromRoot = /^~?\//.test(ref);
    if (!fromRoot) loaded.add(resolved(page, ref));
    if (fromRoot || (template && !ref.startsWith('.'))) {
      const end = ref.replace(/^~?\//, '');
      ends.add(end);
      for (const root of ['', ...WEB_ROOTS]) loaded.add(path.posix.join(root, end));
    }
  }
  // a Set visits what is added while it is read: the imports of the imports too
  for (const file of loaded) {
    for (const ref of assets(file)) if (ref.startsWith('.')) loaded.add(resolved(file, ref));
  }
  return (file) => loaded.has(file) || [...ends].some((end) => file.endsWith(`/${end}`));
}

const isAsset = (/** @type {string} */ f) => SCRIPT_FILE.test(f) || STYLE_FILE.test(f);

/** @param {string | null | undefined} dir @param {any} files @param {any} folders @returns {string[]} */
function changedUiFiles(dir, files, folders) {
  if (!dir) return uiFiles(files, folders);
  /** @type {string[]} */
  const list = [files ?? []].flat();
  const ui = new Set(uiFiles(list, folders, markupIn(dir)));
  const assets = list.filter((f) => !ui.has(f) && isAsset(normFolder(f)));
  if (assets.length) {
    const read = assetReader(dir);
    const loads = knownPages(dir, folders).map((p) => loadedBy(dir, p, read));
    for (const f of assets) if (loads.some((has) => has(normFolder(f)))) ui.add(f);
  }
  return list.filter((f) => ui.has(f));
}

/** @param {string} dir @param {any} files @param {any} folders @returns {{ pages: string[], every: boolean }} */
function changedPages(dir, files, folders) {
  const changed = changedUiFiles(dir, files, folders).map(normFolder);
  if (!changed.length) return { pages: [], every: false };
  const read = assetReader(dir);
  const known = knownPages(dir, folders).map((page) => ({ page, has: loadedBy(dir, page, read) }));
  const shown = changed.map((f) => known.filter((k) => k.page === f || k.has(f)).map((k) => k.page));
  const every = shown.some((pages) => !pages.length);
  return { pages: known.map((k) => k.page).filter((p) => every || shown.some((pages) => pages.includes(p))), every };
}

/** @param {string} page @param {string} [cwd] the folder the preview runs in @returns {string | null} */
function pageRoute(page, cwd) {
  if (!/\.(html|jsp|php)$/i.test(page) || RENDERED_DIRS.test(page)) return null;
  const strip = (/** @type {string} */ p, /** @type {string} */ root) => (root && p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p);
  const served = strip(page, normFolder(cwd));
  return `/${strip(served, WEB_ROOTS.find((r) => served.startsWith(`${r}/`)) || '')}`;
}

module.exports = {
  changedPages,
  changedUiFiles,
  findUiFolders,
  pageRoute,
  readSmall,
};
