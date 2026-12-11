// @ts-check
// What a UI file of a project is (#80, #57): one rule for the engine's test-ids.js (and through it the
// `ui_files` template filter and the project's UI folders) and the result summary. Pure, dual-load
// (Node + <script>).
//   UI_FILE, STYLE_FILE, SCRIPT_FILE  a page or a component; a stylesheet; a script (UI files too under the root folder './')
//   SERVER_PAGE                a page made on the server (#576), a UI file only when it outputs markup
//   outputsMarkup(file, text)  whether the text of such a file outputs markup
//   NON_UI_DIRS                the folders that hold no UI of a project (builds, tests, docs, tooling)
//   normFolder(p)              a repository-relative folder or file, forward slashes, no './' nor '/' at the end
//   uiFolders(folders)         the UI folders of a list, normalised, blanks dropped
//   uiFiles(files, folders, markup)  the files of a change under the UI folders (none: by the extension); the files
//                              on the disk are read by the caller (engine/project-pages.js changedUiFiles)
//   viewOf(file, folders)      the <view> of a file in a folder's views/<view>/ (or a front's), or null (#237)
//   uiFilesWithoutView(files, folders, ui)  the UI files no screen is derived from (#237)
//   viewScreens(files, folders)  the screens a change shows: one `--view <view>` entry per views/<view>/ (#237)
//   screenNotReviewed(develop, inputs, reviewed, ui)  why a change with UI files gets no visual review, or ''
(function (root) {
  // #80: a UI file (a page or a component), what finds a project's UI folders (domains/project/
  // project-run-defaults.js) and what the `ui_files` filter matches in a run without UI folders
  const UI_FILE = /\.(astro|cshtml|ejs|erb|handlebars|hbs|html|jsp|jsx|php|razor|svelte|tsx|twig|vue)$/i;
  // #576: the UI files made on the server, whose extension is also a library's or a configuration template's: a
  // screen only when the file outputs markup (outputsMarkup). Blade is .blade.php.
  const SERVER_PAGE = /\.(cshtml|ejs|erb|handlebars|hbs|jsp|php|razor|twig)$/i;
  // #80: a stylesheet, a UI file too under the root UI folder ('./': a site's pages and its css/)
  const STYLE_FILE = /\.(css|less|sass|scss)$/i;
  // #576: a script, a UI file too under the root UI folder (a site's js/), outside NON_UI_DIRS
  const SCRIPT_FILE = /\.(js|mjs|ts)$/i;
  // #80: the folders that hold no UI of a project (builds, tests, docs, tooling): skipped when its UI
  // folders are looked for (engine/project-pages.js) and when the renderer is the root (engine/test-ids.js)
  const NON_UI_DIRS = new Set(['.craftorio', '.git', '.github', '.multiagent', 'build', 'coverage', 'dist', 'docs', 'e2e', 'features', 'node_modules', 'out', 'target', 'test', 'tests', 'vendor']);

  // #576: an HTML tag of a page. Not after a word character: `array<string>`, `List<P>` are generics.
  const TAG = '(?<!\\w)<(?:a|article|aside|body|br|button|canvas|dialog|div|em|fieldset|footer|form|h[1-6]|head|header|hr|html|iframe|img|input|label|li|main|nav|ol|p|pre|script|section|select|small|span|strong|style|svg|table|tbody|td|textarea|th|thead|tr|ul|video|x-[\\w.:-]+)(?=[\\s/<>]|$)';
  const HTML_TAG = new RegExp(TAG, 'i');
  const PRINTED_TAG = new RegExp(`\\b(?:echo|print|printf)\\b[^;]*?${TAG}`, 'i');
  const PHP_CODE = /<\?[\s\S]*?(?:\?>|$)/g;
  const PHP_COMMENT = /\/\*[\s\S]*?\*\/|^\s*(?:\/\/|#).*$/gm;

  // #576: whether a SERVER_PAGE's text outputs markup: a tag in it; in a .php file a tag outside its code or one
  // that the code prints (a tag in a comment or in a returned string is a library's). A Razor component always does.
  function outputsMarkup(file, text) {
    const t = String(text ?? '');
    if (/\.razor$/i.test(file)) return true;
    if (!/\.php$/i.test(file)) return HTML_TAG.test(t);
    const code = (t.match(PHP_CODE) || []).map((c) => c.replace(PHP_COMMENT, ''));
    return HTML_TAG.test(t.replace(PHP_CODE, ' ')) || code.some((c) => PRINTED_TAG.test(c));
  }

  // #80: a repository-relative folder or file with forward slashes, without a leading './' nor a
  // trailing '/'; the root ('./', '.') is ''. Shared with the `ui_files` filter, so both read a
  // project's UI folders alike.
  function normFolder(p) {
    const f = String(p ?? '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '');
    return f === '.' ? '' : f;
  }

  // The files of a list (a step's files_changed) under the project's UI folders (#588), compared with
  // forward slashes; folders: one or a list, repository-relative. #80: the root folder ('./') holds the
  // pages and stylesheets anywhere (UI_FILE, STYLE_FILE) and #576 the scripts outside NON_UI_DIRS, never a README
  // or a package.json; without folders (none given, or an empty list: an empty project) a UI file is a page or a
  // component by its extension. #576 markup(file): whether a SERVER_PAGE outputs markup, null when unknown (a
  // deleted file): then, and without it, its name decides. Under a folder of its own every file counts, but a
  // .php that is code (Blade aside: a view may only include others).
  // the UI folders of a list (one or a list), normalised; blanks dropped
  const uiFolders = (folders) => [].concat(folders ?? []).filter((d) => String(d ?? '').trim()).map(normFolder);

  /** @param {any} files @param {any} folders @param {(file: string) => boolean | null} [markup] @returns {string[]} */
  function uiFiles(files, folders, markup = () => null) {
    const dirs = uiFolders(folders);
    const screen = (f) => UI_FILE.test(f) && !(SERVER_PAGE.test(f) && markup(f) === false);
    const script = (f) => SCRIPT_FILE.test(f) && !(f.includes('/') && (f.startsWith('.') || NON_UI_DIRS.has(f.split('/')[0])));
    const phpCode = (f) => /(?<!\.blade)\.php$/i.test(f) && markup(f) === false;
    const under = (f, d) => (d === '' ? screen(f) || STYLE_FILE.test(f) || script(f) : (f === d || f.startsWith(`${d}/`)) && !phpCode(f));
    return [].concat(files ?? []).filter((f) => (dirs.length ? dirs.some((d) => under(normFolder(f), d)) : screen(normFolder(f))));
  }

  // #237: the screen (<view>) a file belongs to: in a views/<view>/ folder at the root of one of the
  // folders or one folder below it (a front under fronts/: fronts/<front>/views/<view>/); null for
  // none. One rule for viewScreens and local-preview.js startView.
  function viewOf(file, folders) {
    const f = normFolder(file);
    for (const d of uiFolders(folders)) {
      const rest = d === '' ? f : f.startsWith(`${d}/`) ? f.slice(d.length + 1) : null;
      const m = rest == null ? null : rest.match(/^(?:[^/]+\/)?views\/([^/]+)\//);
      if (m) return m[1];
    }
    return null;
  }

  // #237: the UI files of a change no screen is derived from (viewOf null): a helper, a stylesheet; the
  // hero workflows ask develop for their screens. ui: the change's UI files when the caller read the disk (#576).
  function uiFilesWithoutView(files, folders, ui = uiFiles(files, folders)) {
    return ui.filter((f) => !viewOf(f, folders));
  }

  // #237: the screens a change shows, derived from its UI files in a views/<view>/ folder (viewOf): one
  // screenshot entry per view, unique, in the order first met, `--view <view>` of the repository's
  // screenshot command. [] for none (a helper, a stylesheet, a file outside the UI folders).
  function viewScreens(files, folders) {
    const views = [...new Set(uiFiles(files, folders).map((f) => viewOf(f, folders)).filter(Boolean))];
    return views.map((v) => ({ name: `${v}-derived`, caption: `The ${v} screen, derived from the changed files under its views folder.`, args: ['--view', v] }));
  }

  // #57: why a change with UI files (uiFiles of develop's files_changed) gets no visual review, '' when it has
  // no UI file or its screens are reviewed: screenshots off (a backend or docs project, or the run's own pick),
  // or (reviewed === false, the run ended without screenshots) none taken. The gates' and result.md's
  // "Screen not reviewed: <reason>". ui: the change's UI files when the caller read the disk (#576).
  function screenNotReviewed(develop, inputs, reviewed = true, ui = uiFiles(develop?.files_changed, inputs?.ui_folders)) {
    if (!ui.length) return '';
    if (inputs?.screenshots === 'off') return 'screenshots are off in this run (the project\'s kind is backend or docs, or the run turned them off); change the project\'s kind or the run\'s screenshots input to review it';
    return reviewed ? '' : 'no screenshots were taken in this run';
  }

  const api = {
    NON_UI_DIRS,
    normFolder,
    outputsMarkup,
    screenNotReviewed,
    SCRIPT_FILE,
    SERVER_PAGE,
    STYLE_FILE,
    UI_FILE,
    uiFiles,
    uiFilesWithoutView,
    uiFolders,
    viewOf,
    viewScreens,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UiFiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
