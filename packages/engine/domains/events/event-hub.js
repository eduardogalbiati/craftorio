// @ts-check
// The event hub (#1002): keeps the records of packages/shared/event-record.js on disk, clean and apart by project.
//   createEventHub({ root, instanceId, home, platform, log })   touches no disk; its functions need no `this`:
//     receive(record)        accepts a record, for the recorder's connectHub; no disk work, returns nothing
//     flush()                resolves when all that was accepted is written or has failed; never rejects
//     flushSync()            the same at once, only for a fatal exit
//     readProject(id), readGlobal(), readInstance()   { records, skipped }: the saved records, `events.jsonl` first,
//                            and how many damaged lines were skipped
// Folders: <root>/events/projects/<projectId>/ and <root>/events/global/; with no workspace, ~/.craftorio/events/<instanceId>/.
// Each has waits.jsonl (kind `wait`) and events.jsonl (every other kind), one record per line, only ever added to.
// Cleaning comes before the queue: secrets, home paths, link credentials and queries; outside a project's folder also
// ids and workspace paths. A record that cannot be cleaned is kept without its free texts.
// The queue is limited also while the disk fails: evidence goes first, then repeats of one scope are joined, then one
// `shared.queue.overflowed` record per folder counts the rest. A failed write stays queued for the next batch or flush.
const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { escapeRegExp } = require('../../engine/source-text');
const { redact, scrub } = require('../evidence/findings');

/**
 * @typedef {Parameters<Parameters<typeof import('@craftorio/shared/event-record').connectHub>[0]>[0]} EventRecord a record of schema 1
 * @typedef {EventRecord['evidence']} Evidence
 * @typedef {EventRecord['scope']} Scope
 * @typedef {{ records: EventRecord[], skipped: number }} History
 * @typedef {{ record: EventRecord, file: string, project: string | null, writing: boolean }} Entry project: the id received, which a record outside a project's folder loses; never written
 * @typedef {{
 *   root?: string | null, instanceId?: string | null, home?: string, platform?: string, log?: (text: string) => void,
 * }} HubOptions
 */

// The recorder's limits, which it does not export
const QUEUE_LIMIT = 1000; // records in memory, the ones being written included
const EVIDENCE_KEPT = 200; // of them, the ones that keep their evidence
const TEXT_CUT = [2000]; // the length of a cause, an id or an error's code that the recorder cut
const EVIDENCE_CUT = [...TEXT_CUT, 4000, 1000, 200]; // and of a text of truncated evidence

const BATCH_MS = 50; // how long records wait for others before a write
const NEWLINE = 10;
const EVENTS_FILE = 'events.jsonl';
const WAITS_FILE = 'waits.jsonl';
// An id that is a plain folder name on every system: no separator, no dot at either end
const PROJECT_ID = /^[a-z0-9](?:[a-z0-9._-]{0,126}[a-z0-9_-])?$/i;
const INSTANCE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** @returns {Scope} */
const noScope = () => ({ kind: 'global', projectId: null, itemId: null, runId: null });
const noCorrelation = () => ({ id: null, subject: null, parentEventId: null, channel: null });

/** @param {Evidence} evidence */
const hasEvidence = ({ facts, refs }) => refs.length > 0 || Object.keys(facts).length > 0;

// --- Cleaning ---

/** A copy of plain data with each text and each key changed. @param {any} value @param {(text: string) => string} ofText @param {(key: string) => string} [ofKey] @returns {any} */
function mapTexts(value, ofText, ofKey = (key) => key) {
  if (typeof value === 'string') return ofText(value);
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => mapTexts(v, ofText, ofKey));
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [ofKey(key), mapTexts(v, ofText, ofKey)]));
}

/** A text of a length the recorder cuts at loses its last word: half a credential matches no pattern. @param {number[]} lengths */
const withoutCutWord = (lengths) => (/** @type {string} */ text) => (lengths.includes(text.length) ? text.replace(/(?<!\S)\S+$/, '') : text);

// A link from its `://` to the next one, then its query and fragment
const LINK = /:\/\/((?:(?!:\/\/)[^\s"?#])*)([?#][^\s"]*)?/g;
// The user and password: up to the last `@` before the path, or, when what follows `:` is no port, up to the last `@`
// (a password may hold `/`, `?` or `#`)
const LINK_USER = /^(?:[^/?#]*@|[^/?#@:[]*:(?!\d*(?:[/?#]|$)).*@)/;

/** @param {string} text */
const cleanLinks = (text) => text.replace(LINK, (_link, /** @type {string} */ address, /** @type {string} */ query = '') => (
  `://${`${address}${query}`.replace(LINK_USER, '').replace(/[?#].*$/, '')}`));

/**
 * The source of a pattern for a folder's path, with `/`, `\` or escaped `\\`, also encoded as in a file:// link; null
 * for a root or no folder. A longer name (`/home/anabela` for `/home/ana`) does not match. A drive is also found as
 * Git Bash, WSL and Cygwin write it: `/c`, `/mnt/c`, `/cygdrive/c`.
 * @param {string | null} folder @returns {string | null}
 */
function pathSource(folder) {
  if (!folder || !/^(?:[\\/]|[a-z]:)/i.test(folder)) return null;
  const names = folder.split(/[\\/]+/).filter(Boolean);
  if (names.every((name) => /^[a-z]:$/i.test(name))) return null;
  const forms = names.map((name, i) => {
    const written = [...new Set([name, encodeURI(name), encodeURIComponent(name)])].map(escapeRegExp);
    if (i === 0 && /^[a-z]:$/i.test(name)) written.push(`[\\\\/](?:(?:mnt|cygdrive)[\\\\/]+)?${name[0]}`);
    return `(?:${written.join('|')})`;
  });
  return `${/^[\\/]/.test(folder) ? '[\\\\/]' : ''}${forms.join('[\\\\/]+')}(?![\\p{L}\\p{N}_]|[.-][\\p{L}\\p{N}_])`;
}

/**
 * The rest of a path inside the workspace: to the closing quote when the path is quoted; else to a space, unless
 * the next word has a separator too (a folder name with a space).
 * @param {string} folder the folder's pattern
 */
function insideSource(folder) {
  const rest = '(?:[^\\s"\'`]|["\'`](?=[\\\\/\\p{L}\\p{N}])| (?=[^\\s"\'`]*[\\\\/]))*';
  return `(?:(?<=(["'\`]))${folder}(?:(?!\\1)[^\\r\\n])*(?=\\1)|${folder})${rest}`;
}

/**
 * The cleaning of a record, for one home and one workspace.
 * @param {{ root: string | null, home: string, platform: string }} machine
 * @returns {(record: EventRecord, scope: Scope) => EventRecord}
 */
function cleaner({ root, home, platform }) {
  const flags = platform === 'win32' ? 'giu' : 'gu';
  const homeSource = pathSource(home);
  const rootSource = pathSource(root);
  const homePath = homeSource && new RegExp(homeSource, flags);
  const insideRoot = rootSource && new RegExp(insideSource(rootSource), flags);

  return (record, scope) => {
    // the workspace first: it is often inside the home. Its folder names tell projects apart
    const places = (/** @type {string} */ text) => {
      const apart = insideRoot && !scope.projectId ? text.replace(insideRoot, '<workspace>') : text;
      return homePath ? apart.replace(homePath, '~') : apart;
    };
    const ofText = (/** @type {string} */ text) => places(cleanLinks(text));
    // the cut word goes first: redacting changes a text's length. `scrub` leaves the text of the keys it keeps
    const clean = (/** @type {any} */ value, /** @type {number[]} */ cutAt) => (
      mapTexts(scrub(mapTexts(value, withoutCutWord(cutAt))), ofText, (key) => ofText(redact(key))));

    const { evidence } = record;
    const cutAt = evidence.truncated ? EVIDENCE_CUT : TEXT_CUT;
    const facts = clean(evidence.facts, cutAt);
    const refs = clean(evidence.refs, cutAt);
    const changed = JSON.stringify([facts, refs]) !== JSON.stringify([evidence.facts, evidence.refs]);
    return {
      ...record,
      scope,
      correlation: clean(record.correlation, TEXT_CUT),
      time: { ...record.time },
      cause: clean(record.cause, TEXT_CUT),
      evidence: { facts, refs, truncated: evidence.truncated, redacted: evidence.redacted || changed },
      actions: clean(record.actions, TEXT_CUT),
      context: clean(record.context, TEXT_CUT),
    };
  };
}

/** A record with none of its free texts, which are not even read. @param {EventRecord} record @param {Scope} scope @returns {EventRecord} */
const withoutTexts = ({ schema, id, kind, name, module, time, count, routing, resolution }, scope) => ({
  schema,
  id,
  kind,
  name,
  module,
  scope,
  correlation: noCorrelation(),
  time: { ...time },
  count,
  cause: null,
  evidence: { facts: {}, refs: [], truncated: true, redacted: true },
  actions: [],
  context: { screen: null },
  routing,
  resolution,
});

// --- Queue ---

/** The record that counts the ones with no room, starting with this one. @param {EventRecord} record @returns {EventRecord} */
const overflowOf = ({ schema, scope: { projectId }, time, count, evidence }) => ({
  schema,
  id: `evt_${randomUUID()}`,
  kind: 'failure',
  name: 'shared.queue.overflowed',
  module: 'shared',
  scope: projectId ? { kind: 'project', projectId, itemId: null, runId: null } : noScope(),
  correlation: noCorrelation(),
  time: { ...time },
  count,
  cause: null,
  evidence: { facts: {}, refs: [], truncated: evidence.truncated || hasEvidence(evidence), redacted: false },
  actions: [],
  context: { screen: null },
  routing: { state: 'unmapped', consumers: [] },
  resolution: { state: 'open', by: null, at: null, previousId: null },
});

/** What two records must share to be joined. @param {Entry} entry */
const keyOf = ({ file, project, record: { kind, module, name, scope } }) => JSON.stringify([file, project, kind, module, name, scope]);

/** @param {Entry} held @param {Entry} repeat */
function join({ record: held }, { record: repeat }) {
  held.count += repeat.count;
  held.time.lastSeenAt = repeat.time.lastSeenAt;
  if (repeat.evidence.truncated || hasEvidence(repeat.evidence)) held.evidence.truncated = true;
}

/** The records in memory: those waiting and those being written. */
function createQueue() {
  /** @type {Set<Entry>} */
  const entries = new Set();
  let evidenceHeld = 0;
  /** Where repeats go, by key: from the time the queue is full until the next write. @type {Map<string, Entry> | null} */
  let joinable = null;

  /** @param {Entry} entry */
  function add(entry) {
    const { record } = entry;
    if (hasEvidence(record.evidence)) {
      if (evidenceHeld < EVIDENCE_KEPT) evidenceHeld += 1;
      else record.evidence = { facts: {}, refs: [], truncated: true, redacted: record.evidence.redacted };
    }
    entries.add(entry);
  }

  /** @param {Entry} entry */
  function remove(entry) {
    if (entries.delete(entry) && hasEvidence(entry.record.evidence)) evidenceHeld -= 1;
  }

  /** Joins the repeats that wait. A record being written takes none: its line may already be in the file. */
  function joinRepeats() {
    /** @type {Map<string, Entry>} */
    const byKey = new Map();
    for (const entry of [...entries].filter((e) => !e.writing)) {
      const key = keyOf(entry);
      const held = byKey.get(key);
      if (held) {
        join(held, entry);
        remove(entry);
      } else byKey.set(key, entry);
    }
    return byKey;
  }

  /** Joins the entry to its repeat, or adds it. @param {Map<string, Entry>} byKey @param {Entry} entry */
  function joinOrAdd(byKey, entry) {
    const key = keyOf(entry);
    const held = byKey.get(key);
    if (held) join(held, entry);
    else {
      byKey.set(key, entry);
      add(entry);
    }
  }

  return {
    /** @param {Entry} entry */
    hold(entry) {
      if (!joinable && entries.size >= QUEUE_LIMIT) joinable = joinRepeats();
      if (!joinable) add(entry);
      else if (entries.size < QUEUE_LIMIT || joinable.has(keyOf(entry))) joinOrAdd(joinable, entry);
      else joinOrAdd(joinable, { record: overflowOf(entry.record), file: path.join(path.dirname(entry.file), EVENTS_FILE), project: null, writing: false });
    },
    /** What is held, by file, in the order received. @returns {Map<string, Entry[]>} */
    byFile() {
      // each batch that fails may leave one more overflow record per folder: they become one again
      if (entries.size > QUEUE_LIMIT) joinRepeats();
      joinable = null;
      /** @type {Map<string, Entry[]>} */
      const files = new Map();
      for (const entry of entries) {
        const ofFile = files.get(entry.file);
        if (ofFile) ofFile.push(entry);
        else files.set(entry.file, [entry]);
      }
      return files;
    },
    /** @param {Entry} entry */
    has: (entry) => entries.has(entry),
    /** The batch ended: what it could not write takes repeats again. @param {Entry[]} batch */
    release(batch) {
      for (const entry of batch) entry.writing = false;
      joinable = null;
    },
    remove,
  };
}

// --- Files ---

/** @param {Entry} entry */
const lineOf = ({ record }) => `${JSON.stringify(record)}\n`;

/** The bytes to add to a file. @param {Entry[]} entries @param {boolean} cut the file's last line has no end */
const bytesOf = (entries, cut) => Buffer.from(`${cut ? '\n' : ''}${entries.map(lineOf).join('')}`);

/**
 * The entries whose record is whole in the file, when the disk took only the first bytes. A line may lack its end: the
 * next write adds it.
 * @param {Entry[]} entries @param {boolean} cut @param {number} written
 */
function savedOf(entries, cut, written) {
  let end = cut ? 1 : 0;
  return entries.filter((entry) => {
    end += Buffer.byteLength(lineOf(entry));
    return end - 1 <= written;
  });
}

/**
 * Adds the entries in one write, so another process's lines never fall inside one. Returns the ones that were saved:
 * a disk that fills up may take only a part.
 * @param {string} file @param {Entry[]} entries
 */
async function append(file, entries) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const handle = await fs.promises.open(file, 'a+');
  try {
    const { size } = await handle.stat();
    const last = Buffer.alloc(1, NEWLINE);
    if (size) await handle.read(last, 0, 1, size - 1);
    const cut = last[0] !== NEWLINE;
    return savedOf(entries, cut, (await handle.write(bytesOf(entries, cut))).bytesWritten);
  } finally {
    await handle.close();
  }
}

/** The same at once. @param {string} file @param {Entry[]} entries */
function appendSync(file, entries) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'a+');
  try {
    const { size } = fs.fstatSync(fd);
    const last = Buffer.alloc(1, NEWLINE);
    if (size) fs.readSync(fd, last, 0, 1, size - 1);
    const cut = last[0] !== NEWLINE;
    return savedOf(entries, cut, fs.writeSync(fd, bytesOf(entries, cut)));
  } finally {
    fs.closeSync(fd);
  }
}

/** A saved line, null when it is damaged. @param {string} line @returns {EventRecord | null} */
function parseLine(line) {
  try {
    const record = JSON.parse(line);
    return typeof record.id === 'string' && typeof record.name === 'string' && record.scope ? record : null;
  } catch {
    return null; // cut by a crash, or not a record
  }
}

/** The lines of a file, none when it does not exist. @param {string} file */
async function linesOf(file) {
  try {
    return (await fs.promises.readFile(file, 'utf8')).split('\n').filter((line) => line.trim());
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT') return [];
    throw e;
  }
}

/** The records of a folder that belong to the project, or to none. @param {string | null} folder @param {string | null} projectId @returns {Promise<History>} */
async function readFolder(folder, projectId) {
  if (!folder) return { records: [], skipped: 0 };
  const lines = [...await linesOf(path.join(folder, EVENTS_FILE)), ...await linesOf(path.join(folder, WAITS_FILE))];
  const parsed = lines.map(parseLine);
  // a record written twice (a synchronous flush during a batch, a retried write) counts once, as last written
  /** @type {Map<string, EventRecord>} */
  const byId = new Map();
  for (const record of parsed) {
    // checked again: two ids that differ only in case share a folder on Windows
    if (record && (record.scope.projectId || null) === projectId) byId.set(record.id, record);
  }
  return { records: [...byId.values()], skipped: parsed.filter((record) => !record).length };
}

/**
 * The hub of a workspace, or of an instance while no workspace is open (`root` null).
 * @param {HubOptions} [options] home: the user's home folder; log: takes one line for the app log
 */
function createEventHub({ root = null, instanceId = null, home = os.homedir(), platform = process.platform, log = console.warn } = {}) {
  const clean = cleaner({ root, home, platform });
  const queue = createQueue();
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  /** The last batch asked for; it never rejects. @type {Promise<void>} */
  let batch = Promise.resolve();
  let batchStarted = true;
  let failing = false;

  const isProject = (/** @type {unknown} */ id) => typeof id === 'string' && PROJECT_ID.test(id);
  const projectFolder = (/** @type {string} */ id) => (root && isProject(id) ? path.join(root, 'events', 'projects', id) : null);
  const globalFolder = root ? path.join(root, 'events', 'global') : null;
  const instanceFolder = home && instanceId && INSTANCE_ID.test(instanceId) ? path.join(home, '.craftorio', 'events', instanceId) : null;

  /** Tells the app log once, until a batch works. @param {string} why never an error's message: it has paths */
  function failed(why) {
    if (failing) return;
    failing = true;
    try {
      log(`Recorded events could not be saved: ${why}.`);
    } catch {
      // a log that fails changes nothing for the events
    }
  }
  const failedWrite = (/** @type {any} */ e) => failed(`the disk refused them (${(e && e.code) || 'unknown error'}). They wait in memory for the next try`);

  /** The saved entries leave the queue, so a retry or a join never counts them again. @param {Entry[]} entries @param {Entry[]} saved */
  function settle(entries, saved) {
    saved.forEach(queue.remove);
    if (saved.length < entries.length) throw Object.assign(new Error('The disk took only a part of the records.'), { code: 'ENOSPC' });
  }

  /** @param {EventRecord} record @returns {void} */
  function receive(record) {
    // by the id, never by scope.kind: that one is free text
    const ownFolder = record.scope.projectId ? projectFolder(record.scope.projectId) : null;
    const folder = ownFolder || (root ? globalFolder : instanceFolder);
    if (!folder) {
      failed('there is no workspace and no valid instance id');
      return;
    }
    const scope = ownFolder ? { ...record.scope } : noScope();
    /** @type {EventRecord} */
    let cleaned;
    try {
      cleaned = clean(record, scope);
    } catch {
      cleaned = withoutTexts(record, scope); // the error is not logged: it may hold the text
    }
    cleaned.time.recordedAt = new Date().toISOString();
    const file = path.join(folder, cleaned.kind === 'wait' ? WAITS_FILE : EVENTS_FILE);
    queue.hold({ record: cleaned, file, project: record.scope.projectId, writing: false });
    if (!timer) timer = setTimeout(flush, BATCH_MS);
  }

  async function writeBatch() {
    const files = queue.byFile();
    const all = [...files.values()].flat();
    for (const entry of all) entry.writing = true;
    let worked = true;
    for (const [file, entries] of files) {
      const left = entries.filter(queue.has); // a synchronous flush may have written them meanwhile
      try {
        if (left.length) settle(left, await append(file, left));
      } catch (e) {
        worked = false;
        failedWrite(e);
      }
    }
    queue.release(all);
    if (worked && all.length) failing = false;
  }

  function stopTimer() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  /** A batch that has not started yet takes all that is held, so it answers for this call too. @returns {Promise<void>} */
  function flush() {
    stopTimer();
    if (batchStarted) {
      batchStarted = false;
      batch = batch.then(() => {
        batchStarted = true;
        return writeBatch();
      });
    }
    return batch;
  }

  /** @returns {void} */
  function flushSync() {
    stopTimer();
    for (const [file, entries] of queue.byFile()) {
      try {
        settle(entries, appendSync(file, entries));
      } catch (e) {
        failedWrite(e);
      }
    }
  }

  return {
    flush,
    flushSync,
    readGlobal: () => readFolder(globalFolder, null),
    readInstance: () => readFolder(instanceFolder, null),
    /** @param {string} projectId */
    readProject: (projectId) => readFolder(projectFolder(projectId), projectId),
    receive,
  };
}

module.exports = { createEventHub };
