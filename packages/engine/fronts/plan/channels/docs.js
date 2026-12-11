// Documents (#647, packages/engine/fronts/plan/domains/docs.js, craftorio-docs intents/2026-10-31-write-doc/spec.md): the work items'
// stage documents of a project's repository (docs/work/<item>/intent.md and spec.md, with their pt-BR
// translations where the project keeps them, #580 newDocShape), the only way the Documents screen reads or writes them. Each request of the editor
// is one commit (docs:apply-request), listed by docs:changes and undone one by one (docs:undo); the
// reviewer's queue is the changes not marked reviewed in the write-doc run's folder; docs:accept is
// the SDLC gate (Accept intent, Sign off spec) that changes the front matter and commits.
// Where they are written (spec R11): with a runId, the write-doc run's worktree, on the run's branch
// (`write-doc/<item>-<doc>-<runId>`, merged into the local base at the accept, merge: local); without
// a worktree (a simulated run, a folder without git) and without a run, the project's folder. The
// list adds the items of the write-doc runs in progress (their worktree's documents, with `runId`), and
// (#12) the state of the issues their `issue:` names, from the project's synced Backlog; (#363) a run's
// item without a title of its own (no document written yet) carries the run's `title` input, never the slug.
// The run's own steps are written here too, from its events, whether the screen is open or not: at
// its first step the document's skeleton (a new item) and the run's base commit
// (<runDir>/docs-base.json); at the end of `draft` the writer's draft, only when the run created the
// document (an existing one is never replaced whole: the writer edits it by request).
// A run stopped or failed leaves its commits on its branch, not merged (the worktree keeps them).
// #650 (spec R16): docs:intents lists every item's intent (the Intents tab); docs:read and docs:changes
// also read an item's maintain.md (written by the Monitor and the Night watch, areas/docs-maintain.js).
// #259 where the documents are: the project's docs setting (domains/project/docs-location.js), its own
// repository's docs/work by default, else another project's repository (craftorio-docs, `intents/`); a run's
// documents stay where it started (its `docs_folder` / `docs_repo` inputs). Nothing here pushes.
// #308 docs:location says where they are and whether the manifest's documents repository is missing (then
// docs:list and docs:intents are empty, never the product's own docs/work, and writes are refused).
// #319 docs:list also carries what the Documents card reads (DocModel.itemState): the intent's summary, a live
// write-doc run's state and its reviewer's score and notes, and docs.withDelivery's issues, Roadmap place, open PR and
// release; #331 an accepted plan's issues filed at its sign-off when its epic gave none (domains/plan-signoff.js
// withSignoffIssues). Limits (left out, never guessed): a build run, a merged PR waiting for a release, a stopped write-doc run,
// the spec's mockups.
// #366 at the end of the `review` step the reviewer's output and the commits it read (<runDir>/docs-review.json):
// docs:changes returns it as `review` ({ visit, output, reviewed }), the verdict of a document opened later.

const fs = require('fs');
const os = require('os');
const path = require('path');
const docs = require('../domains/docs');
const runFiles = require('../domains/run-files');
const signoff = require('../domains/plan-signoff');
const DocModel = require('@craftorio/shared/doc-model');
const Language = require('@craftorio/shared/language');
const { docsLocation } = require('@craftorio/engine/domains/project/docs-location');
const projects = require('@craftorio/engine/domains/project');
const { contentLanguage } = require('@craftorio/engine/engine/repository-language');
const releases = require('@craftorio/engine/domains/releases');
const roadmaps = require('@craftorio/engine/domains/roadmap/roadmap');
const { DOCS_FOLDER, docsTranslation } = require('@craftorio/engine/engine/work-item');
const { clientError, gitOut } = require('@craftorio/engine/service/common');
const schemas = require('@craftorio/engine/service/schemas');

const { args, INT, listOf, nullable, OBJECT, PROJECT_ID, RUN_ID, shape, STRING, text } = schemas;

const WORKFLOW = 'write-doc';
const BASE_FILE = 'docs-base.json';
const REVIEW_FILE = 'docs-review.json';
const ITEM = text(100);
const DOC = text(20);
const SHA = text(64);
// { lines: { start, end }, text }: the 1-based lines a request swaps in one file
const SWAP = shape({ lines: shape({ start: INT, end: INT }, ['start', 'end']), text: STRING }, ['lines', 'text']);
const RUN = nullable(RUN_ID);
const onDoc = (properties = {}, required = []) => args({ projectId: PROJECT_ID, item: ITEM, doc: DOC, runId: RUN, ...properties }, ['projectId', 'item', 'doc', ...required]);

// who accepts an intent or signs off a spec from this app
function owner() {
  try { return os.userInfo().username || 'owner'; } catch { return 'owner'; }
}

const gitName = (dir) => gitOut(dir, ['config', 'user.name']);

module.exports = (ctx) => {
  // #259 where the project's documents are ({ repo, folder }), or a client error for an unknown project
  const location = (projectId) => {
    let loc = null;
    try { loc = docsLocation(ctx.ws.projects, projectId); } catch (e) {
      if (/documents project/.test(e.message)) throw clientError(e.message);
      loc = null;
    }
    // #308 the manifest's documents repository is not a workspace project yet: the screen offers to add it
    if (loc?.missing) return loc;
    if (!loc?.repo) throw clientError(`Unknown project or a project without a folder: ${projectId}`);
    return loc;
  };
  // the repository folder the project's documents are in
  const repo = (projectId) => {
    const loc = location(projectId);
    if (loc.missing) throw clientError(`The documents live in ${loc.missingRepo}, not a workspace project yet: add it from the Documents screen.`);
    return loc.repo;
  };
  const runDir = (runId) => runFiles.runDir(ctx, runId);
  const liveRun = (runId) => (runId && ctx.active?.get?.(runId)) || null;
  const isDocRun = (r) => r?.wf?.metadata?.name === WORKFLOW;
  // a run's worktree, else the documents' repository folder
  const dirOf = (projectId, runId) => liveRun(runId)?.worktree?.workDir || repo(projectId);
  const runFolderOf = (r) => r.worktree?.workDir || r.inputs?.docs_repo || r.inputs?.project_path || null;
  // #259 the documents folder: a run's own (where it started), else the project's
  const runDocsFolder = (r) => r?.inputs?.docs_folder || DOCS_FOLDER;
  const folderOf = (projectId, runId) => {
    const r = liveRun(runId);
    return r ? runDocsFolder(r) : location(projectId).folder;
  };
  const savedBase = (runId) => {
    try { return JSON.parse(fs.readFileSync(path.join(runDir(runId), BASE_FILE), 'utf8')); } catch { return null; }
  };

  // #319 a live run's state for the Documents card (DocModel.itemState): waiting at an open gate (its step),
  // else running (the step it is in, prevStepId); a status it does not have is left out, never guessed
  function runState(r) {
    const gate = r.pendingGates?.()?.[0];
    // the reviewer's score and how many notes (write-doc's review step), once it reviewed
    const review = r.ctx?.steps?.review?.output;
    const reviewed = Number.isFinite(review?.score) ? { review: { score: review.score, notes: Array.isArray(review.notes) ? review.notes.length : 0 } } : {};
    // #366 an edit gate that signs off (it opens after the review); a run started before #366 has Send to review there
    const signoff = gate?.step_id === 'edit' && (gate.choices || []).some((c) => c?.id === 'accept') ? { signoff: true } : {};
    if (gate?.step_id) return { runStatus: 'waiting', runStep: gate.step_id, gate: { step: gate.step_id, ...signoff }, ...reviewed };
    if (r.status !== 'running') return {};
    return { runStatus: 'running', ...(r.prevStepId ? { runStep: r.prevStepId } : {}) };
  }

  // the write-doc runs of the project in progress, with the item and the document each writes
  const docRuns = (projectId) => [...(ctx.active?.values?.() || [])]
    .filter((r) => isDocRun(r) && r.projectId === projectId && r.inputs?.item)
    .map((r) => ({ runId: r.runId, item: r.inputs.item, doc: r.inputs.document || 'intent', title: String(r.inputs.title || '').trim(), dir: runFolderOf(r), folder: runDocsFolder(r), state: runState(r) }));

  function listWithRuns(projectId) {
    const loc = location(projectId);
    if (loc.missing) return []; // #308 never the product's own docs/work
    const items = new Map(docs.listItems(loc.repo, { folder: loc.folder }).map((it) => [it.item, it]));
    for (const run of docRuns(projectId)) {
      const there = run.dir ? docs.listItems(run.dir, { folder: run.folder }).find((it) => it.item === run.item) : null;
      const date = DocModel.itemDate(run.item);
      const it = there || items.get(run.item) || { item: run.item, name: DocModel.itemLabel(run.item), ...(date ? { date } : {}), stage: run.doc, docs: [] };
      items.set(run.item, { ...it, ...(!it.title && run.title ? { title: run.title } : {}), runId: run.runId, runDoc: run.doc, ...run.state });
    }
    const synced = syncedBacklog(projectId);
    const listed = docs.withIssueStates([...items.values()].sort((a, b) => a.item.localeCompare(b.item)), synced);
    const onRoadmap = roadmapCheck(projectId);
    return withSignedOff(projectId, docs.withDelivery(listed, { backlog: synced, onRoadmap, releases: shippedReleases(projectId) }), synced, onRoadmap);
  }

  // #331 an accepted plan whose epic gave no issues: the ones its sign-off filed (<runDir>/plan-signoff.json,
  // channels/plan-signoff.js), so its card and editor never offer to create them again
  function withSignedOff(projectId, items, synced, onRoadmap) {
    const asked = items.filter((it) => !(Array.isArray(it.issues) && it.issues.length) && (it.docs || []).some((d) => d.doc === 'plan' && DocModel.isAcceptedStatus('plan', d.status)));
    if (!asked.length || !ctx.ws?.runs) return items;
    const placed = signoff.latestPlaced({ runsDir: ctx.ws.runs, runDir, projectId, items: asked.map((it) => it.item) });
    if (!placed.size) return items;
    const known = new Map((Array.isArray(synced?.issues) ? synced.issues : []).map((i) => [Number(i?.number), String(i?.state || '').toLowerCase() || null]));
    return signoff.withSignoffIssues(items, placed, { onRoadmap, stateOf: (n) => known.get(n) || null });
  }

  // #319 whether an issue number is on the project's Roadmap, null without a workspace Backlog folder
  function roadmapCheck(projectId) {
    if (!ctx.ws?.backlog) return null;
    try {
      const on = roadmaps.issueStages(roadmaps.readRoadmap(ctx.ws.backlog, projectId));
      return (n) => on.has(n) || on.has(String(n));
    } catch { return null; }
  }

  // #319 the project's shipped releases (releases.json), [] without them
  function shippedReleases(projectId) {
    if (!ctx.ws?.releases) return [];
    try { return releases.readReleases(ctx.ws.releases, projectId)?.releases || []; } catch { return []; }
  }

  // #12 the project's Backlog as last synced (closed issues included), null without one: the items' issue states
  const syncedBacklog = (projectId) => runFiles.syncedBacklog(ctx, projectId);

  // #580 how a new document of the project starts: with the pt-BR translation's skeleton only where the project keeps
  // one (docsTranslation: its manifest's docs.translation, or the item has one), else the source alone in the
  // project's language (pt-BR: the Portuguese section names)
  // (`wanted`: the write-doc run's docs_translation input, the person's documents language)
  function newDocShape(projectFolder, dir, { item, doc, folder, wanted = null }) {
    const project = projectFolder || dir;
    const translated = !!docsTranslation({ project, docs: dir, folder, item, wanted });
    const lang = Language.repositoryCode(contentLanguage(project) || contentLanguage(dir) || '') || 'en';
    return { translated, lang };
  }
  const projectFolderOf = (projectId) => {
    try { return projects.readProject(ctx.ws.projects, projectId)?.folder || null; } catch { return null; }
  };

  // the run's first step: its branch, the skeleton of a new document and its base commit
  function prepareRun(r) {
    const dir = runFolderOf(r);
    const item = r.inputs.item;
    const doc = r.inputs.document || 'intent';
    const folder = runDocsFolder(r);
    if (r.worktree) docs.ensureBranch(dir, `write-doc/${item}-${doc}-${r.runId}`);
    let fresh = false;
    try { docs.readDoc(dir, { item, doc, folder }); } catch {
      // #182 the run's prompts read <docs_folder>/<inputs.item>/: the folder is the item as given (whoever started the run dated it)
      docs.createDoc(dir, { item, doc, title: r.inputs.title || item, exact: true, folder, ...newDocShape(r.inputs.project_path, dir, { item, doc, folder, wanted: r.inputs.docs_translation }) });
      fresh = true;
    }
    const base = gitOut(dir, ['rev-parse', 'HEAD']);
    fs.mkdirSync(runDir(r.runId), { recursive: true });
    fs.writeFileSync(path.join(runDir(r.runId), BASE_FILE), JSON.stringify({ base, fresh }, null, 2));
  }

  // the writer's draft of a document the run created, kept by the service whoever watches the run (a
  // turn paid for); an existing document stays as it is and the edit goes on from it
  function writeDraft(r, output) {
    if (!savedBase(r.runId)?.fresh) return;
    const dir = runFolderOf(r);
    const { problems } = docs.applyDraft(dir, { item: r.inputs.item, doc: r.inputs.document || 'intent', source: output.source_text, translation: output.translation_text || null, folder: runDocsFolder(r) });
    // #580 a draft refused (e.g. no translation for a document that keeps one) is said, not dropped in silence
    if (problems?.length) console.error(`Documents: the draft of ${r.inputs.item} was not written: ${problems.join(' ')}`);
  }

  // #366 the reviewer's verdict kept with the commits it read (the document's live changes when it finished, one undone
  // before is not in its text): the editor shows it when the document is opened later and tells the changes made
  // after it (docs:changes' `review`)
  function writeReview(r, ev) {
    const dir = runFolderOf(r);
    const reviewed = docs.listChanges(dir, { base: savedBase(r.runId)?.base || null, item: r.inputs.item, doc: r.inputs.document || 'intent', folder: runDocsFolder(r) }).filter((c) => !c.undone).map((c) => c.commit);
    fs.mkdirSync(runDir(r.runId), { recursive: true });
    fs.writeFileSync(path.join(runDir(r.runId), REVIEW_FILE), JSON.stringify({ visit: ev.visit ?? null, output: ev.output, reviewed }, null, 2));
  }
  // the verdict docs:changes returns: the recorded one, else the live run's review step (no commits: not recorded)
  function savedReview(runId) {
    try { return JSON.parse(fs.readFileSync(path.join(runDir(runId), REVIEW_FILE), 'utf8')); } catch { /* not recorded */ }
    const st = liveRun(runId)?.ctx?.steps?.review;
    return st?.output ? { visit: st.visits ?? null, output: st.output } : null;
  }

  function onRunEvent(ev) {
    const r = ev && liveRun(ev.run_id);
    if (!isDocRun(r) || !r.inputs?.item || !runFolderOf(r)) return;
    try {
      if (ev.type === 'step.started' && !savedBase(r.runId)) prepareRun(r);
      else if (ev.type === 'step.finished' && ev.step_id === 'draft' && typeof ev.output?.source_text === 'string') writeDraft(r, ev.output);
      else if (ev.type === 'step.finished' && ev.step_id === 'review' && ev.output && !ev.error) writeReview(r, ev);
    } catch (e) { console.error('Documents:', e.message); }
  }
  ctx.events?.on?.('run:event', onRunEvent);

  return [
    // the project's work items with their documents' status and stage, and the runs writing them
    {
      channel: 'docs:list',
      method: 'listDocItems',
      params: ['projectId'],
      schema: { params: args({ projectId: PROJECT_ID }, ['projectId']), result: listOf(OBJECT) },
      fn: ({ projectId }) => listWithRuns(projectId),
    },
    // #650 every item's intent with its status and its link back (`from`, an incident's maintain.md): the
    // Documents' Intents tab; an intent a write-doc run writes is read from its worktree (accepted there
    // before the run merges it), with `runId`
    {
      channel: 'docs:intents',
      method: 'listDocIntents',
      params: ['projectId'],
      schema: { params: args({ projectId: PROJECT_ID }, ['projectId']), result: listOf(OBJECT) },
      fn: ({ projectId }) => {
        const loc = location(projectId);
        if (loc.missing) return [];
        const rows = new Map(docs.listIntents(loc.repo, { folder: loc.folder }).map((i) => [i.item, i]));
        for (const run of docRuns(projectId)) {
          const there = run.doc === 'intent' && run.dir ? docs.listIntents(run.dir, { folder: run.folder }).find((i) => i.item === run.item) : null;
          if (there) rows.set(run.item, { ...there, runId: run.runId });
        }
        return [...rows.values()].sort((a, b) => a.item.localeCompare(b.item));
      },
    },
    // #308 where the project's documents are (docs-location.js: source settings / manifest / default), with
    // `missing` and `missingRepo` when the manifest's documents repository is not a workspace project yet
    {
      channel: 'docs:location',
      method: 'docsLocation',
      params: ['projectId'],
      schema: { params: args({ projectId: PROJECT_ID }, ['projectId']), result: OBJECT },
      fn: ({ projectId }) => location(projectId),
    },
    // one document and its translation, as markdown (a run's: from its worktree)
    {
      channel: 'docs:read',
      method: 'readDoc',
      params: ['projectId', 'item', 'doc', 'runId'],
      schema: { params: onDoc(), result: OBJECT },
      fn: ({ projectId, item, doc, runId }) => docs.readDoc(dirOf(projectId, runId), { item, doc, folder: folderOf(projectId, runId) }),
    },
    // a new document from the playbook's skeleton (a new item: its intent), one commit
    {
      channel: 'docs:create',
      method: 'createDoc',
      params: ['projectId', 'item', 'doc', 'title', 'runId'],
      schema: { params: onDoc({ title: nullable(STRING) }), result: OBJECT },
      fn: ({ projectId, item, doc, title, runId }) => {
        const dir = dirOf(projectId, runId);
        const folder = folderOf(projectId, runId);
        return docs.createDoc(dir, { item, doc, title: title || item, folder, ...newDocShape(projectFolderOf(projectId), dir, { item, doc, folder }) });
      },
    },
    // the writer's whole draft, written only when it passes the machine lint
    {
      channel: 'docs:apply-draft',
      method: 'applyDocDraft',
      params: ['projectId', 'item', 'doc', 'source', 'translation', 'runId'],
      schema: { params: onDoc({ source: STRING, translation: nullable(STRING) }, ['source']), result: OBJECT },
      fn: ({ projectId, item, doc, source, translation, runId }) => docs.applyDraft(dirOf(projectId, runId), { item, doc, source, translation, folder: folderOf(projectId, runId) }),
    },
    // one request: the lines swapped in the source and its translation, one commit
    {
      channel: 'docs:apply-request',
      method: 'applyDocRequest',
      params: ['projectId', 'item', 'doc', 'messageId', 'request', 'source', 'translation', 'runId'],
      schema: { params: onDoc({ messageId: text(200), request: nullable(STRING), source: SWAP, translation: nullable(SWAP) }, ['messageId', 'source']), result: OBJECT },
      fn: ({ projectId, item, doc, messageId, request, source, translation, runId }) => docs.applyRequest(dirOf(projectId, runId), { item, doc, messageId, request, source, translation, folder: folderOf(projectId, runId) }),
    },
    // the changes by request, newest last; `base` the commit the run started from (the run's own by default)
    {
      channel: 'docs:changes',
      method: 'listDocChanges',
      params: ['projectId', 'item', 'doc', 'base', 'runId'],
      schema: { params: args({ projectId: PROJECT_ID, item: nullable(ITEM), doc: nullable(DOC), base: nullable(SHA), runId: RUN }, ['projectId']), result: OBJECT },
      fn: ({ projectId, item, doc, base, runId }) => {
        const dir = dirOf(projectId, runId);
        const folder = folderOf(projectId, runId);
        const from = base || (runId ? savedBase(runId)?.base : null) || null;
        const changes = docs.listChanges(dir, { base: from, item, doc, folder });
        const pending = runId ? docs.unreviewed(dir, runDir(runId), { base: from, item, doc, folder }).map((c) => c.commit) : [];
        const review = runId ? savedReview(runId) : null; // #366
        return { changes, unreviewed: pending, base: from, ...(review ? { review } : {}) };
      },
    },
    // undo one request: a revert commit, the later requests stay
    {
      channel: 'docs:undo',
      method: 'undoDocChange',
      params: ['projectId', 'commit', 'runId'],
      schema: { params: args({ projectId: PROJECT_ID, commit: SHA, runId: RUN }, ['projectId', 'commit']), result: OBJECT },
      fn: ({ projectId, commit, runId }) => docs.undoChange(dirOf(projectId, runId), { commit }),
    },
    // the reviewer saw this change: it leaves the run's unreviewed queue
    {
      channel: 'docs:mark-reviewed',
      method: 'markDocReviewed',
      params: ['runId', 'commit'],
      schema: { params: args({ runId: RUN_ID, commit: SHA }, ['runId', 'commit']), result: OBJECT },
      fn: ({ runId, commit }) => { docs.markReviewed(runDir(runId), commit); return { commit }; },
    },
    // #671 the source before a change by request and at it, for the Diff tab's sections
    {
      channel: 'docs:read-at',
      method: 'readDocAt',
      params: ['projectId', 'item', 'doc', 'commit', 'runId'],
      schema: { params: onDoc({ commit: SHA }, ['commit']), result: OBJECT },
      fn: ({ projectId, item, doc, commit, runId }) => docs.readAt(dirOf(projectId, runId), { item, doc, commit, folder: folderOf(projectId, runId) }),
    },
    // the SDLC gate: Accept intent / Sign off spec, the front matter of both languages, one commit
    {
      channel: 'docs:accept',
      method: 'acceptDoc',
      params: ['projectId', 'item', 'doc', 'runId'],
      schema: { params: onDoc(), result: OBJECT },
      // the approver: the repository's git identity, else the person at this machine
      fn: ({ projectId, item, doc, runId }) => {
        const dir = dirOf(projectId, runId);
        return docs.acceptDoc(dir, { item, doc, approver: gitName(dir) || owner(), folder: folderOf(projectId, runId) });
      },
    },
  ];
};
