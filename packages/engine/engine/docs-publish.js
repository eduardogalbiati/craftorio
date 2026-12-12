// @ts-check
// #652 the documents live on the remote: every act of the Documents screen (a note applied, an answer, an approval, a
// draft, an undo) is one commit, published at once to the documents branch (the repository's default branch), and
// what the others published is brought before anything is shown. Called by the Documents channels
// (fronts/plan/channels/docs.js) when the project's location publishes (docs-location.js `push`: the person's
// setting, else the manifest's team rule). Any git remote (GitHub, GitLab, a bare repository): plain fetch and push.
// - publishAct(repo, { folder, own }) / syncDocs(repo, { folder, own }) → { status, reason?, arrived, published,
//   conflicts }: fetch origin/<base>, replay the local commits origin lacks on top of it (`git merge-tree` per commit,
//   the person's own author kept, never a rebase of the copy), check what would be published (docs-push.js
//   commitFindings) and push `<tip>:refs/heads/<base>`, never forced. A push refused because the remote moved is tried
//   again on top of what arrived. own (the documents folder of the product's own repository): only the commits that
//   touch nothing but `folder` are replayed, so product code never reaches the remote. After a push the copy is moved
//   onto it: every local commit this publish did not replay (the product's own, an act committed while it ran) again
//   on top of it, then `reset --keep`; a copy that cannot move keeps the answered conflicts for the next sync and its
//   result says so (status 'pushed' with `stuck: true` and the `reason`; syncDocs: `error` and `stuck`).
//   A document's translation (`<doc>.<lang>.md`) belongs to the same item and document.
//   status 'pushed' (on the remote, or nothing to publish), 'not_published' (the remote did not answer, or the content
//   check found something: `reason`; the commits are kept and listed as pending until a later sync publishes them),
//   'conflict' (the same section changed on both sides: nothing pushed, the copy keeps the person's version).
//   arrived: [{ author, item, doc }] what came in since the copy last saw the remote; published: [{ item, doc }] the
//   pending acts this call published. syncDocs is one fetch at a time per repository: a call made while one runs gets
//   its answer; every call on a repository is queued behind the one running.
// - mergeSections(base, mine, theirs, choices) → { text } | { conflicts: [{ section, mine, theirs }] }: a three-way
//   merge by `## ` section (the preamble is section 'top'); a section changed on both sides is a conflict unless
//   `choices[section]` answers it ({ choice: 'mine' | 'theirs' | 'join', text, mine?, theirs? }): an answer whose
//   `mine` / `theirs` (the texts the person saw) differ from the section's now is a conflict again, with the new texts.
// - conflicts(repo) → [{ item, doc, file, section, commit, mine: { text }, theirs: { text, author, at }, choice? }] and
//   pending(repo) → [{ commit, item, doc, reason }] (conflicts: only the unanswered; an answer waits in the state
//   until a publish uses it, so two sections are answered one at a time): kept in the copy's git folder (craftorio-docs-publish.json, never
//   committed), so leaving the app keeps both versions until answered; resolveConflict(repo, { folder, own, item, doc,
//   section, choice, text }) records the answer and publishes again ('theirs': the person's change is dropped).
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const { engineGitEnv, withSafeGit } = require('./engine-git');
const {
  defaultBase,
  FETCH_TIMEOUT_MS,
  git,
  identityArgs,
  tryGit,
} = require('./worktree');
const { NO_BASE } = require('./base-update');
const { commitFindings, firstLine, refusal } = require('./docs-push');

const STATE_FILE = 'craftorio-docs-publish.json';
const PUSH_TIMEOUT_MS = 120e3;
const ATTEMPTS = 5;
const CHOICES = ['mine', 'theirs', 'join'];
const STUCK = 'This copy could not move to the newest version: a change not committed (or a local commit) is in the way of what arrived. Commit or undo it, then sync again.';

/**
 * git in the copy with its exit code and output (merge-tree answers 1 with a conflict; stdin for hash-object and
 * commit-tree's message)
 * @param {string[]} args @param {string} cwd @param {{ env?: Record<string, string>, input?: string }} [o]
 * @returns {Promise<{ code: number, out: string, raw: string, err: string }>}
 */
function run(args, cwd, { env = {}, input = '' } = {}) {
  return new Promise((resolve) => {
    const child = execFile('git', withSafeGit(args), { cwd, env: engineGitEnv(process.env, env), windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 120e3 }, (err, stdout, stderr) => {
      const exit = err ? /** @type {{ code?: unknown }} */ (err).code : 0;
      const code = typeof exit === 'number' ? exit : -1;
      resolve({ code, out: String(stdout).trim(), raw: String(stdout), err: String(stderr).trim() });
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}
/** @param {string[]} args @param {string} cwd @param {{ env?: Record<string, string>, input?: string }} [o] */
async function ok(args, cwd, o) {
  const r = await run(args, cwd, o);
  if (r.code) throw new Error(`git ${args.find((a) => !a.startsWith('-') && !a.includes('=')) || args[0]} failed: ${firstLine(r.err) || `exit code ${r.code}`}`);
  return r.out;
}
/** a file's text at a commit, null when it has none @param {string} repo @param {string} rev @param {string} file */
const show = async (repo, rev, file) => { const r = await run(['show', `${rev}:${file}`], repo); return r.code ? null : r.raw; };

// ---- the state kept in the copy's git folder ----

/** @param {string} repo */
function stateFile(repo) {
  try {
    const dir = execFileSync('git', withSafeGit(['rev-parse', '--git-common-dir']), { cwd: repo, env: engineGitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
    return dir ? path.resolve(repo, dir, STATE_FILE) : null;
  } catch { return null; }
}
/** @param {string} repo @returns {{ pending: any[], conflicts: any[] }} */
function readState(repo) {
  const file = stateFile(repo);
  try {
    const s = JSON.parse(fs.readFileSync(String(file), 'utf8'));
    return { pending: Array.isArray(s.pending) ? s.pending : [], conflicts: Array.isArray(s.conflicts) ? s.conflicts : [] };
  } catch { return { pending: [], conflicts: [] }; }
}
/** @param {string} repo @param {{ pending: any[], conflicts: any[] }} s */
function writeState(repo, s) {
  const file = stateFile(repo);
  if (!file) return;
  if (!s.pending.length && !s.conflicts.length) { fs.rmSync(file, { force: true }); return; }
  fs.writeFileSync(file, JSON.stringify(s, null, 2));
}
/** @param {string} repo */
const pending = (repo) => readState(repo).pending;
/** the conflicts waiting for an answer (an answered one waits for the next publish, never asked again) @param {string} repo */
const conflicts = (repo) => readState(repo).conflicts.filter((c) => !c.choice);

// ---- one operation at a time per repository ----

/** @type {Map<string, Promise<any>>} */
const queues = new Map();
/** @template T @param {string} repo @param {() => Promise<T>} fn @returns {Promise<T>} */
function exclusive(repo, fn) {
  const key = path.resolve(repo);
  const next = (queues.get(key) || Promise.resolve()).then(fn, fn);
  const tail = next.catch(() => {});
  queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return next;
}

// ---- the merge by section ----

/** the `## ` sections of a markdown (outside fences), the preamble first as 'top' @param {string} text */
function splitSections(text) {
  /** @type {{ key: string, lines: string[] }[]} */
  const parts = [{ key: 'top', lines: [] }];
  /** @type {Record<string, number>} */
  const seen = {};
  let fenced = false;
  for (const line of String(text).split('\n')) {
    const heading = !fenced && /^##\s+(.+?)\s*#*\s*$/.exec(line.replace(/\r$/, ''));
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (heading) {
      let key = heading[1].trim();
      seen[key] = (seen[key] || 0) + 1;
      if (seen[key] > 1) key = `${key} (${seen[key]})`;
      parts.push({ key, lines: [line] });
    } else parts[parts.length - 1].lines.push(line);
  }
  return parts.filter((p) => p.key !== 'top' || p.lines.length).map((p) => ({ key: p.key, text: p.lines.join('\n') }));
}

/** the chosen text keeps the trailing new lines of the place it goes to @param {string} text @param {string} place */
const fitted = (text, place) => `${String(text).replace(/\n+$/, '')}${(/\n*$/.exec(place || '\n') || [''])[0]}`;

/**
 * @param {string} base @param {string} mine @param {string} theirs
 * @param {Record<string, { choice: string, text?: string|null, mine?: string, theirs?: string }>} [choices]
 * @returns {{ text: string, conflicts?: undefined } | { conflicts: { section: string, mine: string, theirs: string }[], text?: undefined }}
 */
function mergeSections(base, mine, theirs, choices = {}) {
  if (mine === theirs || mine === base) return { text: theirs };
  if (theirs === base) return { text: mine };
  const [B, M, T] = [base, mine, theirs].map(splitSections);
  const keys = (/** @type {{ key: string }[]} */ P) => P.map((p) => p.key).join('\u0000');
  const order = keys(M) === keys(B) || keys(M) === keys(T) ? T : keys(T) === keys(B) ? M : null;
  /** @type {{ section: string, mine: string, theirs: string }[]} */
  const found = [];
  /** @param {string} section @param {string|undefined} m @param {string|undefined} t */
  const answer = (section, m, t) => {
    const c = choices[section];
    // an answer is to the two versions the person saw: either one changed since (the remote's section published again),
    // the section is asked again with what is there now, never answered over a text nobody read
    const stale = c && ((c.theirs != null && c.theirs !== (t ?? '')) || (c.mine != null && c.mine !== (m ?? '')));
    if (!c || stale) { found.push({ section, mine: m ?? '', theirs: t ?? '' }); return t; }
    if (c.choice === 'mine') return m;
    if (c.choice === 'theirs') return t;
    return fitted(String(c.text || ''), t ?? m ?? '\n');
  };
  if (!order) {
    const whole = answer('top', mine, theirs);
    return found.length ? { conflicts: found } : { text: whole ?? theirs };
  }
  const map = (/** @type {{ key: string, text: string }[]} */ P) => new Map(P.map((p) => [p.key, p.text]));
  const [b, m, t] = [B, M, T].map(map);
  /** @param {string} key */
  const pick = (key) => {
    const [bv, mv, tv] = [b.get(key), m.get(key), t.get(key)];
    if (mv === tv) return mv;
    if (mv === bv) return tv;
    if (tv === bv) return mv;
    return answer(key, mv, tv);
  };
  const out = order.map((p) => pick(p.key));
  // a section the other side removed or never had: kept only when changed (a conflict then)
  for (const key of b.keys()) if (!order.some((p) => p.key === key)) out.push(pick(key));
  if (found.length) return { conflicts: found };
  return { text: out.filter((v) => typeof v === 'string').join('\n') };
}

// ---- replaying the local acts on top of the remote ----

/** the item and document of a file, its translation (`<doc>.<lang>.md`, e.g. spec.pt-BR.md) included @param {string} file @param {string} folder */
function docOf(file, folder) {
  const f = String(folder || '').replace(/\/+$/, '');
  if (!file.startsWith(`${f}/`)) return null;
  const m = /^([^/]+)\/([a-z]+)(?:\.[a-z]{2}(?:-[A-Za-z]{2,4})?)?\.md$/.exec(file.slice(f.length + 1));
  return m ? { item: m[1], doc: m[2] } : null;
}
/** @param {string} file @param {string} folder */
const inFolder = (file, folder) => file.startsWith(`${String(folder || '').replace(/\/+$/, '')}/`);

/** the files of a commit against its first parent @param {string} repo @param {string} c */
async function changed(repo, c) {
  const out = await tryGit(['-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames', `${c}^1`, c, '--'], repo);
  return (out || '').split('\n').filter(Boolean);
}

/** the commits to publish, oldest first: the copy's commits origin lacks (own: only the documents folder's) */
async function toPublish(/** @type {string} */ repo, /** @type {string} */ from, /** @type {string} */ folder, /** @type {boolean} */ own) {
  const list = ((await tryGit(['rev-list', '--reverse', '--first-parent', `${from}..HEAD`], repo)) || '').split('\n').filter(Boolean);
  const out = [];
  for (const commit of list) {
    const files = await changed(repo, commit);
    if (!files.length || (own && !files.every((f) => inFolder(f, folder)))) continue;
    out.push({ commit, files });
  }
  return out;
}

/** a tree with some files replaced @param {string} repo @param {string} tree @param {Record<string, string>} texts */
async function withFiles(repo, tree, texts) {
  const index = `${stateFile(repo) || path.join(repo, '.git', STATE_FILE)}.${process.pid}.${Date.now()}.index`;
  const env = { GIT_INDEX_FILE: index };
  try {
    await ok(['read-tree', tree], repo, { env });
    for (const [file, text] of Object.entries(texts)) {
      const blob = await ok(['hash-object', '-w', '--stdin'], repo, { input: text });
      await ok(['update-index', '--add', '--cacheinfo', `100644,${blob},${file}`], repo, { env });
    }
    return await ok(['write-tree'], repo, { env });
  } finally { fs.rmSync(index, { force: true }); }
}

/**
 * the acts replayed on `onto`: { tip, replayed } or { conflict: { commit, onto, sections } }
 * @param {string} repo @param {{ onto: string, acts: { commit: string, files: string[] }[], folder: string, answers: any[] }} o
 */
async function replay(repo, { onto, acts, folder, answers }) {
  let tip = onto;
  const who = await identityArgs(repo);
  for (const { commit } of acts) {
    const parent = `${commit}^1`;
    // already on top of the remote: published as it is, the same commit
    if ((await tryGit(['rev-parse', parent], repo)) === tip) { tip = commit; continue; }
    const mt =await run(['merge-tree', '--write-tree', '--no-messages', '--name-only', `--merge-base=${parent}`, tip, commit], repo);
    if (mt.code !== 0 && mt.code !== 1) throw new Error(`git merge-tree failed: ${firstLine(mt.err)}`);
    const [tree, ...clashing] = mt.out.split('\n').map((l) => l.trim()).filter(Boolean);
    let finalTree = tree;
    if (mt.code === 1) {
      /** @type {Record<string, string>} */
      const texts = {};
      const sections = [];
      for (const file of [...new Set(clashing)]) {
        /** @type {Record<string, any>} */
        const choices = {};
        // each answer with the two texts it answered (an older answer of the same section is not used)
        for (const a of answers) if (a.file === file && a.choice) choices[a.section] = { choice: a.choice, text: a.text, mine: a.mine?.text, theirs: a.theirs?.text };
        const [b, m, t] = await Promise.all([show(repo, parent, file), show(repo, commit, file), show(repo, tip, file)]);
        const merged = mergeSections(b ?? '', m ?? '', t ?? '', choices);
        if (merged.conflicts) sections.push(...merged.conflicts.map((c) => ({ file, ...c })));
        else texts[file] = merged.text;
      }
      if (sections.length) return { conflict: { commit, onto: tip, sections } };
      finalTree = await withFiles(repo, tree, texts);
    }
    if (finalTree === await ok(['rev-parse', `${tip}^{tree}`], repo)) continue; // already there
    const [name, email, date] = (await ok(['log', '-1', '--format=%an%x00%ae%x00%aI', commit], repo)).split('\u0000');
    const message = (await run(['log', '-1', '--format=%B', commit], repo)).raw;
    tip = await ok([...who, 'commit-tree', finalTree, '-p', tip], repo, { env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date }, input: message });
  }
  return { tip };
}

/** what came in between two commits of the remote, per author and document @param {string} repo */
async function arrivedBetween(repo, /** @type {string|null} */ from, /** @type {string} */ to, /** @type {string} */ folder) {
  if (!from || from === to) return [];
  const out = await tryGit(['-c', 'core.quotepath=off', 'log', '--reverse', '--no-renames', '--format=%x01%an', '--name-only', `${from}..${to}`, '--', String(folder || '.')], repo);
  const seen = new Set();
  const list = [];
  for (const chunk of (out || '').split('\u0001').filter(Boolean)) {
    const [author, ...files] = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const file of files) {
      const at = docOf(file, folder);
      const key = at && `${author}|${at.item}|${at.doc}`;
      if (!at || seen.has(key)) continue;
      seen.add(key);
      list.push({ author, ...at });
    }
  }
  return list;
}

/**
 * the copy moved onto what is published → true when it is there (false: the copy stays as it was, e.g. a change not
 * committed in the way, a local commit clashing with the remote). `done`: the commits this publish replayed (on the
 * remote now, or dropped by Keep theirs); every other local commit goes again on top of `tip`: the product's own
 * commits (own repository, never published) and an act committed while this publish ran (published by the next one).
 * HEAD moved while the new commits were made: made again from it, so no commit is left out.
 * @param {string} repo @param {{ base: string, tip: string, onto: string, done: Set<string> }} o
 */
async function realign(repo, { base, tip, onto, done }) {
  if ((await tryGit(['symbolic-ref', '--short', '-q', 'HEAD'], repo)) !== base) return true;
  const who = await identityArgs(repo);
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const head = await ok(['rev-parse', 'HEAD'], repo);
    if ((await run(['merge-base', '--is-ancestor', head, tip], repo)).code === 0) {
      if ((await tryGit(['rev-parse', 'HEAD'], repo)) !== head) continue;
      return (await run(['merge', '-q', '--ff-only', tip], repo)).code === 0;
    }
    // a rebase would replay the published acts and clash: the commits left go one by one on top of the remote
    const all = ((await tryGit(['rev-list', '--reverse', '--first-parent', `${onto}..${head}`], repo)) || '').split('\n').filter(Boolean);
    let next = tip;
    for (const commit of all.filter((c) => !done.has(c))) {
      if (!(await changed(repo, commit)).length) continue; // nothing in it: not carried
      const mt = await run(['merge-tree', '--write-tree', '--no-messages', `--merge-base=${commit}^1`, next, commit], repo);
      if (mt.code !== 0) return false;
      const [name, email, date] = (await ok(['log', '-1', '--format=%an%x00%ae%x00%aI', commit], repo)).split('\u0000');
      const message = (await run(['log', '-1', '--format=%B', commit], repo)).raw;
      next = await ok([...who, 'commit-tree', mt.out.split('\n')[0].trim(), '-p', next], repo, { env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date }, input: message });
    }
    if ((await tryGit(['rev-parse', 'HEAD'], repo)) !== head) continue;
    return (await run(['reset', '-q', '--keep', next], repo)).code === 0;
  }
  return false;
}

/** @param {string} repo @param {string} base @returns {Promise<string|null>} the error, null when fetched */
async function fetchBase(repo, base) {
  try {
    await git(['fetch', '-q', '--no-tags', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], repo, { timeout: FETCH_TIMEOUT_MS, auth: true });
    return null;
  } catch (/** @type {any} */ e) {
    return `Could not reach the remote: ${firstLine(String(e.message).replace(/^git \S+ failed:\s*/, '')) || 'git fetch failed'}`;
  }
}

/**
 * @param {string} repo @param {{ folder: string, own?: boolean }} o
 * @returns {Promise<{ status: string, reason?: string, stuck?: boolean, arrived: any[], published: any[], conflicts?: any[] }>}
 */
async function publish(repo, { folder, own = false }) {
  const base = await defaultBase(repo);
  if (!base) return { status: 'not_published', reason: NO_BASE, arrived: [], published: [] };
  const tracking = `refs/remotes/origin/${base}`;
  const seen = await tryGit(['rev-parse', '--verify', '--quiet', `${tracking}^{commit}`], repo);
  const state = readState(repo);
  let onto = seen;
  let reason = '';
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const unreachable = await fetchBase(repo, base);
    if (unreachable) { reason = unreachable; break; }
    onto = await ok(['rev-parse', `${tracking}^{commit}`], repo);
    const acts = await toPublish(repo, onto, folder, own);
    const replayed = await replay(repo, { onto, acts, folder, answers: state.conflicts });
    const arrived = await arrivedBetween(repo, seen, onto, folder);
    if (replayed.conflict) {
      const { commit, sections } = replayed.conflict;
      // one section at a time: the answered ones stay (used by the next replay), the file's unanswered ones are found again
      // an answered section asked again (its versions changed since the answer) loses that answer
      const kept = state.conflicts.filter((c) => !sections.some((s) => s.file === c.file && (!c.choice || s.section === c.section)));
      const added = [];
      for (const s of sections) {
        const [author, at] = ((await tryGit(['log', '-1', '--format=%an%x00%aI', onto, '--', s.file], repo)) || '\u0000').split('\u0000');
        added.push({ ...docOf(s.file, folder), file: s.file, section: s.section, commit, mine: { text: s.mine }, theirs: { text: s.theirs, author, at } });
      }
      writeState(repo, { pending: state.pending, conflicts: [...kept, ...added] });
      return { status: 'conflict', reason: `${added.map((c) => `${c.section} of ${c.file}`).join(', ')} changed on both sides: answer it in the conflict screen.`, arrived, published: [], conflicts: added };
    }
    const tip = /** @type {string} */ (replayed.tip);
    if (tip !== onto) {
      const findings = await commitFindings(repo, base, [], tip);
      if (findings.length) {
        reason = `the content check found what must not be published in ${findings.map((f) => (f.line ? `${f.file}:${f.line} (${f.rule})` : `${f.file} (${f.rule})`)).join(', ')}`;
        break;
      }
      const pushed = await git(['push', '-q', 'origin', `${tip}:refs/heads/${base}`], repo, { timeout: PUSH_TIMEOUT_MS, auth: true }).then(() => null, (e) => String(e.message || e));
      if (pushed) {
        const refused = refusal(pushed, base);
        // the remote moved meanwhile (a non-fast-forward, or another push won the race for the ref): again on top of it
        if (!(await fetchBase(repo, base)) && (await tryGit(['rev-parse', `${tracking}^{commit}`], repo)) !== onto) continue;
        reason = refused || `Could not reach the remote: ${firstLine(pushed.replace(/^git \S+ failed:\s*/, ''))}`;
        break;
      }
      await run(['update-ref', tracking, tip], repo);
    }
    const published = state.pending.map((p) => ({ item: p.item, doc: p.doc }));
    // the copy not moved (a change in the way): the answers stay, so the next sync replays them instead of asking again
    const done = new Set(acts.map((a) => a.commit));
    const moved = await realign(repo, { base, tip, onto, done }).catch(() => false);
    writeState(repo, { pending: [], conflicts: moved ? [] : state.conflicts.filter((c) => c.choice) });
    // published, but this copy still shows the older version: said, so the screen does not show it as the newest
    if (!moved) return { status: 'pushed', reason: STUCK, stuck: true, arrived, published };
    return { status: 'pushed', arrived, published };
  }
  if (!reason) reason = `the remote's ${base} kept moving; tried ${ATTEMPTS} times`;
  // the acts wait, each with the reason, until a later sync publishes them
  const waiting = await toPublish(repo, onto || 'HEAD~1', folder, own).catch(() => []);
  const marks = new Map(state.pending.map((p) => [`${p.item}|${p.doc}`, p]));
  for (const { commit, files } of waiting) {
    for (const f of files) {
      const at = docOf(f, folder);
      if (at) marks.set(`${at.item}|${at.doc}`, { commit, ...at, reason, at_time: new Date().toISOString() });
    }
  }
  for (const p of marks.values()) p.reason = reason;
  writeState(repo, { pending: [...marks.values()], conflicts: state.conflicts });
  const arrived = onto && onto !== seen ? await arrivedBetween(repo, seen, onto, folder) : [];
  return { status: 'not_published', reason, arrived, published: [] };
}

/** @param {string} repo @param {{ folder: string, own?: boolean }} o */
const publishAct = (repo, o) => exclusive(repo, () => publish(repo, o).catch((e) => ({ status: 'not_published', reason: firstLine(e.message), stuck: false, arrived: [], published: [], conflicts: [] })));

/** @type {Map<string, Promise<any>>} */
const syncing = new Map();
/** @param {string} repo @param {{ folder: string, own?: boolean }} o @returns {Promise<{ arrived: any[], published: any[], error?: string, stuck?: boolean }>} */
function syncDocs(repo, o) {
  const key = path.resolve(repo);
  const running = syncing.get(key);
  if (running) return running;
  const p = publishAct(repo, o).then((r) => ({
    arrived: r.arrived || [],
    published: r.published || [],
    ...(r.status === 'not_published' || r.stuck ? { error: r.reason } : {}),
    ...(r.stuck ? { stuck: true } : {}),
    ...(r.status === 'conflict' ? { conflicts: r.conflicts } : {}),
  })).finally(() => syncing.delete(key));
  syncing.set(key, p);
  return p;
}

/**
 * @param {string} repo
 * @param {{ folder: string, own?: boolean, item: string, doc: string, section: string, choice: string, text?: string|null }} o
 */
function resolveConflict(repo, { folder, own = false, item, doc, section, choice, text = null }) {
  if (!CHOICES.includes(choice)) return Promise.reject(new Error(`Not an answer: ${choice} (${CHOICES.join(', ')})`));
  if (choice === 'join' && !String(text || '').trim()) return Promise.reject(new Error('Join both needs the joined text.'));
  return exclusive(repo, async () => {
    const state = readState(repo);
    const same = (/** @type {any} */ c) => c.item === item && c.doc === doc && c.section === section;
    const found = state.conflicts.find((c) => same(c) && !c.choice) || state.conflicts.find(same);
    if (!found) throw new Error(`No conflict on ${section} of the ${doc} of ${item}.`);
    found.choice = choice;
    found.text = choice === 'join' ? String(text) : null;
    writeState(repo, state);
    const r = await publish(repo, { folder, own }).catch((e) => ({ status: 'not_published', reason: firstLine(e.message), arrived: [], published: [] }));
    const commit = r.status === 'pushed' ? await tryGit(['rev-parse', 'HEAD'], repo) : null;
    return { commit, publish: r };
  });
}

module.exports = {
  CHOICES,
  conflicts,
  mergeSections,
  pending,
  publishAct,
  resolveConflict,
  syncDocs,
};
