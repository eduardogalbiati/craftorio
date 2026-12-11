// A project's Refactor tab (#357): its refactor proposals (packages/engine/domains/refactor/refactor-proposals.js: sent from the
// Architecture tab or written by the owner, refactor:add), each with its issue's open state and its
// roadmap item's status (planned, running, failed, done, skipped); the Product Owner's ranking
// (packages/engine/domains/refactor/refactor-priority.js: one read-only turn, simulated under `mock` or CRAFTORIO_SIMULATION_ONLY,
// one at a time per project) saved on the proposals; Dismiss with a reason; "File as issue"
// (packages/engine/domains/refactor/refactor-issues.js: the `refactor` label, a preview in simulation, never gh/glab; host.fileIssue
// stands in for gh/glab when given, #435); "Add to roadmap now" on the Refactor workflow, enabled, where
// the cadence puts it (#132, packages/engine/domains/refactor/refactor-cadence.js placeRefactor: a running roadmap
// reaches it in its turn; no disabled waiting stage any more), or with `runNow` after the stage in progress
// (placeRunNow), written through packages/engine/domains/roadmap/roadmap.js, the target's Danger Zone score kept on the proposal
// (`before`). ctx.planRefactor (#435) is the Architecture tab's Send to Refactor: it files the issue
// and plans it the same way (in a simulation without host.fileIssue, a simulated issue in the synced
// backlog); refactor:addToRoadmap with `file` (#642, the onboarding's review) files the same way first.
// #730: ctx.fileFinding / ctx.planFinding file a finding of the Oracle's report as an issue (no proposal) and
// plan it the same way (architecture:createIssue, the Health tab); the proposals made before stay.
// #105: a project with no repository files the finding as a local issue (the local backlog).
// The cadence ("Add a refactor to the roadmap every X runs", <workspace>/refactor/<project id>/
// cadence.json { on, every, since }) listens to run:event: after every X real finished runs of the
// project since it was turned on (or since its last item) the top ranked proposal with an issue and
// no unfinished item joins the roadmap where placeRefactor puts it. A finished refactor run records the proposal's
// `outcome` (packages/engine/fronts/analyser/domains/refactor-outcome.js). It never answers a gate: an item counts in the budget cap
// like any other. No model call outside refactor:prioritize and refactor:planPrioritized.
// #161: a finding's Create issue and prioritize (Quality: planFinding, Security: ctx.prioritizeSecurityIssue) queues
// its issue for the Product Owner (<workspace>/refactor/<project id>/prioritized.json) unless Settings ›
// prioritizeMode is 'quick' (placeRefactor, as before, with prioritizedAt). refactor:prioritizedQueue lists it with
// the turn's estimate; refactor:planPrioritized runs the Product Owner's turn (product-owner.js planPrioritized,
// by itself a few minutes after the last issue queued: an unref'd timer, armed again when a queue is read after a
// restart); refactor:applyPrioritized places its groups again on the roadmap of then and plans them.

const fs = require('fs');
const path = require('path');
const CityImpact = require('@craftorio/shared/city-impact');
const DefaultWorkflow = require('@craftorio/shared/default-workflow');
const RoadmapModel = require('@craftorio/shared/roadmap-model');
const agentsMod = require('@craftorio/engine/domains/agents/agents');
const arch = require('@craftorio/engine/domains/oracle/oracle-architecture');
const backlog = require('@craftorio/engine/domains/backlog/backlog');
const localBacklog = require('@craftorio/engine/domains/backlog/local-backlog');
const cadenceRules = require('@craftorio/engine/domains/refactor/refactor-cadence');
const commits = require('@craftorio/engine/domains/discovery/discovery-commit');
const conflictMaps = require('@craftorio/engine/domains/project/conflict-map');
const facts = require('@craftorio/engine/domains/project/architecture-facts');
const { securityRoot } = require('@craftorio/engine/domains/security-store/security-store');
const notifier = require('@craftorio/engine/domains/workspace/notifications');
const outcomes = require('../domains/refactor-outcome');
const priority = require('@craftorio/engine/domains/refactor/refactor-priority');
const productOwner = require('@craftorio/engine/domains/po/product-owner');
const {
  AUTO_PLAN_QUIET_MS,
  entryKey,
  entryRef,
  stageIndex,
} = require('@craftorio/engine/domains/po/po-prioritized');
const projects = require('@craftorio/engine/domains/project/projects');
const proposals = require('@craftorio/engine/domains/refactor/refactor-proposals');
const refactorIssues = require('@craftorio/engine/domains/refactor/refactor-issues');
const roadmaps = require('@craftorio/engine/domains/roadmap/roadmap');
const runs = require('@craftorio/engine/domains/run/runs');
const { LABEL: SECURITY_LABEL, SECURITY_WORKFLOW } = require('@craftorio/engine/domains/security');
const simulation = require('@craftorio/engine/engine/simulation');
const workspace = require('@craftorio/engine/domains/workspace/workspace');
const { clientError, requireId } = require('@craftorio/engine/service/common');
const {
  args,
  BOOL,
  FLAG,
  INT,
  ISSUE_NUMBER,
  listOf,
  nullable,
  NUMBER,
  OBJECT,
  PROJECT_ID,
  shape,
  STRING,
  text: textOf,
} = require('@craftorio/engine/service/schemas');

const { WORKFLOW } = refactorIssues;
const WORKFLOW_NAME = 'refactor';
// what a planned refactor runs on; #159: a Security finding's issue runs on the Security workflow instead
const REFACTOR_ITEM = { workflow: WORKFLOW, workflowName: 'Refactor', stageName: 'Refactor', inputs: null, score: true };
// a run's summary.json (what listRuns reads) is written right after its workflow.finished event
const AFTER_RUN_MS = 1500;
// #161: the prioritized queue's check, just past the Product Owner's quiet time
const AUTO_PLAN_AFTER_MS = AUTO_PLAN_QUIET_MS + 1000;

const ON_PROJECT = args({ projectId: PROJECT_ID }, ['projectId']);
const ON_PROPOSAL = (more = {}, required = []) => args({ projectId: PROJECT_ID, id: STRING, ...more }, ['projectId', 'id', ...required]);
const PROPOSAL = shape({ id: STRING, status: STRING, source: STRING, issue: ISSUE_NUMBER }, ['id', 'status']);
const CADENCE = shape({
  on: BOOL, every: INT, since: nullable(STRING), nextIn: INT, ready: BOOL, rankedAt: nullable(STRING), rankCostUsd: nullable(NUMBER),
  left30: INT, left90: INT,
}, ['on', 'every', 'nextIn']);
const RANKING = shape({ at: STRING, costUsd: NUMBER, ranking: listOf(OBJECT) }, ['at', 'costUsd', 'ranking']);

const text = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const numbersOf = (issues) => (issues || []).map((i) => Number(typeof i === 'object' ? i?.number : i)).filter(Boolean);

module.exports = (ctx) => {
  const root = () => path.join(ctx.ws.root, 'refactor');
  const archRoot = () => path.join(ctx.ws.root, 'architecture');
  const cadenceFile = (id) => path.join(root(), path.basename(id), 'cadence.json');
  const prioritizing = new Set(); // the projects whose ranking is in progress

  function projectOf(projectId) {
    const id = requireId(projectId, 'project id');
    let p = null;
    try { p = projects.readProject(ctx.ws.projects, id); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (!p || !p.folder) throw clientError(`Unknown project: ${id}`);
    return p;
  }
  const proposalOf = (p, id) => {
    const found = proposals.listProposals(root(), p.id).find((x) => x.id === id);
    if (!found) throw clientError(`Unknown refactor proposal: ${id}`);
    return found;
  };
  // a refusal of the pure rules is the client's
  const asClient = (fn) => { try { return fn(); } catch (e) { throw e.status ? e : clientError(e.message); } };

  // ---- the cadence ----------------------------------------------------------------------------
  function readCadence(id) {
    try {
      const saved = JSON.parse(fs.readFileSync(cadenceFile(id), 'utf8'));
      return { ...cadenceRules.cleanCadence(saved), since: saved.since || null };
    } catch {
      return { ...cadenceRules.DEFAULT_CADENCE, since: null };
    }
  }
  function saveCadence(id, cadence) {
    fs.mkdirSync(path.dirname(cadenceFile(id)), { recursive: true });
    fs.writeFileSync(cadenceFile(id), `${JSON.stringify(cadence, null, 2)}\n`);
  }
  const projectRuns = (p) => runs.runsForProject(runs.listRuns(ctx.ws.runs), p);
  const roadmapOf = (id) => roadmaps.readRoadmap(ctx.ws.backlog, id);

  function cadenceView(p) {
    const c = readCadence(p.id);
    const list = proposals.listProposals(root(), p.id);
    const ranked = proposals.readRanking(root(), p.id);
    const now = new Date();
    return {
      ...c, nextIn: cadenceRules.runsUntilNext({ runs: projectRuns(p), project: p, every: c.every, since: c.since }),
      ready: !!cadenceRules.pickNext(list, roadmapOf(p.id)), rankedAt: ranked?.at || null, rankCostUsd: ranked?.costUsd ?? null,
      left30: outcomes.leftDangerZoneCount(list, now, 30), left90: outcomes.leftDangerZoneCount(list, now, 90),
    };
  }

  // ---- what the rules read ---------------------------------------------------------------------
  // the architecture facts' model (null for a folder that is not a git repository, or when git fails)
  async function modelOf(p, opts = {}) {
    try {
      const out = await facts.readFacts(p.folder, { ...opts, exclude: arch.readSettings(archRoot(), p.id).exclude });
      return out.state === 'ok' ? out.model : null;
    } catch { return null; }
  }
  // the files each planned issue will change (packages/engine/domains/refactor/refactor-priority.js plannedFiles)
  // and the findings filed as issues (#730, ctx.filedFiles of channels/architecture.js)
  const plannedFiles = (id) => {
    const out = priority.plannedFiles({ refactorRoot: root(), backlogDir: ctx.ws.backlog, projectId: id });
    for (const [n, files] of ctx.filedFiles?.(id) || []) if (!out.has(n)) out.set(n, files);
    // #132: an issue nobody planned files for changes what its body cites (CityImpact.citedPaths), so placeRefactor sees the clash
    for (const i of syncedIssues(id)) {
      const cited = out.has(Number(i.number)) ? [] : CityImpact.citedPaths(i.body);
      if (cited.length) out.set(Number(i.number), cited);
    }
    return out;
  };
  const { filesOf } = cadenceRules;
  const { withFiles } = priority;
  const syncedIssues = (id) => backlog.readBacklog(ctx.ws.backlog, id)?.issues || [];

  // ---- the roadmap item --------------------------------------------------------------------------
  /**
   * Adds `proposal` (with an issue) to the roadmap on the Refactor workflow; records its `before`.
   * `mode`: 'cadence' (#132, the default: Send to Refactor, Add to roadmap now, the cadence) where
   * placeRefactor puts it, enabled (a new 'Refactor' stage at the end, before a waiting stage saved
   * before #132); 'runNow' (#435) after the stage in progress (placeRunNow).
   */
  async function addToRoadmap(p, proposal, { mode = 'cadence' } = {}) {
    if (!proposal.issue) throw clientError('File the proposal as an issue first: a roadmap item runs an issue.');
    const reason = proposal.rankReason || `Refactor: ${proposal.title || proposal.improvement || proposal.target}`;
    const { stage, waiting, before, target } = await planIssue(p, { number: Number(proposal.issue), files: filesOf(proposal), reason }, { mode });
    const stored = proposals.updateProposal(root(), p.id, proposal.id, { roadmapAt: new Date().toISOString(), outcome: undefined, ...(before ? { before: { ...before, file: target, at: new Date().toISOString() } } : {}) });
    return { proposal: stored, stage, waiting };
  }

  /**
   * Plans issue `number` on the Refactor workflow (addToRoadmap's `mode`); the core of addToRoadmap, also
   * a finding's "Create issue and prioritize" (#730, no proposal): { stage, waiting, before, target }.
   * #159: `numbers` plans several issues as one item;
   * `findings` ([{ id, label }]) are kept on the item for its row.
   * #207: `local` plans local issues (the Security tab's private ones): never the platform's issue with the same number.
   */
  // #161: `prioritized` (Create issue and prioritize, the quick rule): the item records when (prioritizedAt) and
  // placeRefactor reads `now` (an issue prioritized within a few minutes joins the last one's stage); `stage`: the
  // 0-based stage the Product Owner's plan chose (past the last one: a new stage at the end), no rule
  async function planIssue(p, { number, numbers = [number], files, reason, findings = null, local = false }, { mode = 'cadence', on = REFACTOR_ITEM, prioritized = false, stage: chosen = null } = {}) {
    const keys = numbers.map((n) => RoadmapModel.issueKeyOf(n, { local, issues: syncedIssues(p.id) }));
    const inRoadmap = (roadmap) => {
      // unfinished as pickNext reads it: a failed and parked item is finished, so the cadence can add it again
      const unfinished = cadenceRules.unfinishedKeys(roadmap);
      const taken = keys.find((k) => unfinished.has(k));
      if (taken === undefined) return;
      const status = roadmaps.issueStages(roadmap).get(taken)?.status;
      throw clientError(`Issue ${RoadmapModel.keyLabel(taken)} is in the roadmap already (${status || 'unfinished'}).`);
    };
    inRoadmap(roadmapOf(p.id));
    // the before score first: reading the facts after the roadmap write raced its file on Windows (EPERM);
    // the roadmap is read again after it, so the write starts from the current stages
    const target = files[0];
    const before = on.score ? outcomes.fileScore(await modelOf(p), target) : null;
    const roadmap = roadmapOf(p.id);
    inRoadmap(roadmap);
    const enriched = withPlannedFiles(p.id, roadmap);
    const item = { workflow: on.workflow, workflowName: on.workflowName, ...(on.inputs ? { inputs: on.inputs } : {}), issues: numbers.map((n) => ({ number: n, ...(local ? { local: true } : {}) })), reason, ...(findings ? { findings } : {}), ...(prioritized ? { prioritizedAt: new Date().toISOString() } : {}) };
    const issues = syncedIssues(p.id);
    const write = { issues, alive: ctx.runAlive };
    asClient(() => {
      // #132: enabled, like any other item (placeRefactor skips disabled stages, a waiting one saved before too)
      const place = mode === 'runNow' ? cadenceRules.placeRunNow : cadenceRules.placeRefactor;
      const { stage } = Number.isInteger(chosen) ? { stage: chosen } : place({ roadmap: enriched, files, conflictMap: conflictMaps.readConflictMap(ctx.ws.backlog, p.id), ...(prioritized ? { now: Date.now() } : {}) });
      if (stage >= roadmap.stages.length) {
        roadmaps.propose(ctx.ws.backlog, p.id, { stages: [{ name: on.stageName, items: [item] }] }, write);
      } else {
        const stages = roadmap.stages.map((s, n) => (n === stage ? { ...s, items: [...s.items, item] } : s));
        roadmaps.saveStages(ctx.ws.backlog, p.id, stages, write);
      }
    });
    try { await ctx.dispatchRoadmaps?.(); } catch (e) { console.error('Refactor roadmap:', e.message); }
    const placed = roadmaps.issueStages(roadmapOf(p.id)).get(keys[0]);
    return { stage: placed?.stage || 0, waiting: cadenceRules.isWaitingStage(placed), before, target };
  }

  // ---- the issue (packages/engine/domains/refactor/refactor-issues.js) ------------------------------------------------------
  // #435: host.fileIssue(draft) → { number, url } stands in for gh/glab (tests, UI checks), in simulation too
  async function fileWithHost(p, proposal, draft, file = ctx.host.fileIssue) {
    const out = await file(draft);
    const number = Number(out?.number) || null;
    if (!number) throw new Error('The issue was filed but its number could not be read: sync the backlog and link it.');
    return proposals.updateProposal(root(), p.id, proposal.id, { issue: number, issueUrl: out.url || null });
  }

  async function fileIssue({ projectId, id, preview }) {
    const p = projectOf(projectId);
    const proposal = proposalOf(p, id);
    if (proposal.issue) throw clientError(`Already filed as #${proposal.issue}.`);
    const data = backlog.readBacklog(ctx.ws.backlog, p.id);
    if (!data) throw clientError('Sync the backlog first: the issue is filed in the synced repository.');
    const draft = asClient(() => refactorIssues.issueDraft({ root: root(), project: p, proposal, data }));
    if (!preview && ctx.host?.fileIssue) return { preview: false, command: draft.command.display, body: draft.body, proposal: await fileWithHost(p, proposal, draft) };
    if (preview || simulation.simulationOnly()) return { preview: true, command: draft.command.display, body: draft.body, proposal };
    const stored = await refactorIssues.createIssue({ root: root(), backlogDir: ctx.ws.backlog, project: p, proposal, draft });
    return { preview: false, command: draft.command.display, body: draft.body, proposal: stored };
  }

  // #435: a simulation without a host filer files into the synced backlog with the next free number
  // (packages/engine/domains/discovery/discovery-commit.js simulatedExec), never gh/glab
  function simulatedFiler(p) {
    const exec = commits.simulatedExec({ backlogDir: ctx.ws.backlog, projectId: p.id });
    return async (draft) => {
      fs.mkdirSync(path.dirname(draft.file), { recursive: true });
      fs.writeFileSync(draft.file, draft.body);
      const url = String(await exec(draft.command.cli, draft.command.args)).trim();
      return { number: Number(url.match(/\/(\d+)\/?$/)?.[1]) || null, url };
    };
  }

  /**
   * #435 Send to Refactor: files `proposal` as an issue when it has none (as File as issue does; a
   * simulation without a host filer files a simulated one) and plans it enabled (#132). Without
   * a synced backlog the proposal stays as it is (the tab files it later). The stored proposal.
   */
  async function planRefactor(projectId, proposal) {
    const p = projectOf(projectId);
    const stored = await fileFirst(p, proposal);
    if (!stored.issue) return stored;
    if (stored.status === 'dismissed' || cadenceRules.unfinishedNumbers(roadmapOf(p.id)).has(Number(stored.issue))) return stored;
    return (await addToRoadmap(p, stored)).proposal;
  }
  ctx.planRefactor = planRefactor;

  // #642 the onboarding's review files before any visit to the Backlog: a project just imported has no
  // cache, so it is synced first (a simulation reads no CLI: an empty backlog, as channels/backlog.js platformTarget;
  // a repository that is no platform URL, a local file:// one, is synced as a simulated <host>/local/<project>)
  async function syncedFirst(p) {
    if (backlog.readBacklog(ctx.ws.backlog, p.id)) return;
    const platform = workspace.readSettings(ctx.ws).backlogPlatform || backlog.DEFAULT_PLATFORM;
    const simulated = simulation.simulationOnly();
    const repo = simulated && p.repo && !backlog.parseRepoUrl(p.repo) ? `https://${backlog.PLATFORMS[platform]?.host || 'github.com'}/local/${path.basename(p.id)}` : p.repo;
    const exec = simulated ? { exec: async () => '' } : {};
    try { await backlog.syncBacklog({ dir: ctx.ws.backlog, project: { ...p, repo }, platform, ...exec }); } catch (e) { throw clientError(`Sync the backlog first: ${e.message}`); }
  }

  // files `proposal` as an issue when it has none (unchanged without a synced backlog); the stored proposal
  async function fileFirst(p, proposal) {
    if (proposal.issue) return proposal;
    const data = backlog.readBacklog(ctx.ws.backlog, p.id);
    if (!data) return proposal;
    if (ctx.host?.fileIssue || !simulation.simulationOnly()) return (await fileIssue({ projectId: p.id, id: proposal.id })).proposal;
    return fileWithHost(p, proposal, asClient(() => refactorIssues.issueDraft({ root: root(), project: p, proposal, data })), simulatedFiler(p));
  }

  /**
   * #730 a finding of the Oracle's report filed as a `refactor` issue (the Health tab's and the review's
   * Create issue), no proposal: its text, files, evidence and refactor in the issue. The backlog is synced
   * first; host.fileIssue, else a simulated issue in a simulation, else gh/glab. → { issue, issueUrl }
   */
  async function fileFinding(projectId, finding) {
    const { kind, title, files, evidence, refactor } = finding;
    return fileIssueOf(projectOf(projectId), { id: 'finding', kind, title, files, evidence, refactor });
  }
  // the core of fileFinding: `proposal` filed as an issue; `issue` ({ title, text, label }, #154): under its own
  // title, text and label instead of the refactor's, its draft kept under `draftsRoot`
  async function fileIssueOf(p, proposal, { issue = null, draftsRoot = root() } = {}) {
    await syncedFirst(p);
    const data = backlog.readBacklog(ctx.ws.backlog, p.id);
    // #105: a project with no repository (nor a synced one) files into its local backlog (po-draft-command.js's choice)
    if (!p.repo && !data?.repo) {
      const n = await backlog.localCreateCommand({ dir: ctx.ws.backlog, projectId: p.id, title: issue?.title || refactorIssues.issueTitle(proposal), labels: [issue?.label?.name || refactorIssues.LABEL], text: issue?.text || refactorIssues.issueText(proposal) }).run();
      return { issue: Number(n), issueUrl: null };
    }
    const draft = asClient(() => refactorIssues.issueDraft({ root: draftsRoot, project: p, proposal, data, issue }));
    const file = ctx.host?.fileIssue || (simulation.simulationOnly() ? simulatedFiler(p) : (d) => refactorIssues.runDraft({ backlogDir: ctx.ws.backlog, project: p, draft: d }));
    const out = await file(draft);
    const number = Number(out?.number) || null;
    if (!number) throw new Error('The issue was filed but its number could not be read: sync the backlog and link it.');
    return { issue: number, issueUrl: out.url || null };
  }
  ctx.fileFinding = fileFinding;

  // #154 a finding of the Security tab: filed under its own title, text and `security` label ({ issue, issueUrl }),
  // and planned on the Security workflow (#159, planSecurityIssue below), in a "Security" stage when no stage is open
  ctx.fileSecurityIssue = (projectId, { id, title, text: body, label }) => fileIssueOf(projectOf(projectId), { id: `security-${id}`, title }, { issue: { title, text: body, label }, draftsRoot: securityRoot(ctx.ws.root) });
  // #158: a finding of a public repository: a local issue (never pushed) ({ issue, issueUrl: null }); #207: it is
  // "L-n" everywhere (`local: true`), numbered past the synced ones still so a number alone is rarely ambiguous
  ctx.fileSecurityLocalIssue = async (projectId, { title, text: body, label }) => {
    const p = projectOf(projectId);
    await syncedFirst(p);
    const taken = (backlog.readBacklog(ctx.ws.backlog, p.id)?.issues || []).filter((i) => !i.local).map((i) => i.number);
    const issue = localBacklog.createLocalIssue(ctx.ws.backlog, p.id, { title, body, labels: [label?.name || SECURITY_LABEL], taken });
    return { issue: issue.number, issueUrl: null };
  };
  // #159: planned on workflows/security.yaml with the finding's data as `inputs` (security-workflow.js runInputsOf),
  // the project's way of working (#130: mode, platform, checks) taken from its Fix workflow's entry where the
  // Security workflow declares the same input; `numbers` several issues as one item, `findings` shown on its row
  // #207: `local` the issues are the project's local ones (a filed record's where: 'local')
  // #161: `prioritized` / `stage` as planIssue's
  ctx.planSecurityIssue = async (projectId, { number, numbers = [number], files, reason, inputs = {}, findings = null, local = false, prioritized = false, stage: chosen = null }) => {
    const p = projectOf(projectId);
    const listing = (ctx.listWorkflows?.({ projectId: p.id }) || []).filter((w) => !w.error);
    const security = listing.find((w) => path.basename(String(w.file)) === SECURITY_WORKFLOW);
    if (!security) throw clientError(`The Security workflow (${SECURITY_WORKFLOW}) is not installed: restore it in the Workflows screen.`);
    const fix = DefaultWorkflow.kindTarget(projects.workflowForKind(p, 'fix'), listing.map((w) => w.file));
    const declared = new Set(Object.keys(security.inputs || {}));
    const way = Object.fromEntries(Object.entries(fix.inputs || {}).filter(([k]) => declared.has(k)));
    const on = { workflow: SECURITY_WORKFLOW, workflowName: security.name || SECURITY_WORKFLOW, stageName: 'Security', inputs: { ...way, ...inputs }, score: false };
    const { stage, waiting } = await planIssue(p, { numbers: numbers.map(Number), files, reason, findings, local }, { on, prioritized, stage: chosen });
    return { stage, waiting };
  };
  // #170: a new finding joins a prioritized Security package: the item of issue `number` takes the package's new
  // inputs, files' findings and labels, only while it is planned and its run never started → whether it changed.
  // #207: `local` a local issue's item, never the platform's issue with the same number
  // the Security item of issue `number` while it is planned and its run never started, else null (#170, #208)
  const plannedSecurityItem = (p, roadmap, number, local) => {
    const key = RoadmapModel.issueKeyOf(number, { local, issues: syncedIssues(p.id) });
    const held = (x) => x.workflow === SECURITY_WORKFLOW && RoadmapModel.itemIssues(x).some((i) => RoadmapModel.issueKey(i) === key);
    const item = roadmap.stages.flatMap((s) => s.items || []).find(held);
    return !item || item.status !== 'planned' || item.runId || (item.runs || []).length ? null : item;
  };
  ctx.joinSecurityItem = (projectId, { number, inputs, findings, local = false }) => {
    const p = projectOf(projectId);
    const roadmap = roadmapOf(p.id);
    const item = plannedSecurityItem(p, roadmap, number, local);
    if (!item) return false;
    const stages = roadmap.stages.map((s) => (!s.items ? s : { ...s, items: s.items.map((x) => (x.id === item.id ? { ...x, inputs: { ...x.inputs, ...inputs }, findings } : x)) }));
    // (the edited item keeps its id, so cleanItem keeps its run state)
    asClient(() => roadmaps.saveStages(ctx.ws.backlog, p.id, stages, { issues: syncedIssues(p.id), alive: ctx.runAlive }));
    return true;
  };
  // #208: every finding of a prioritized Security package is gone at a later scan (another change fixed it on the
  // base): the item of issue `number` is skipped, saying so, only while it is planned and its run never started
  // (joinSecurityItem's search and guard) → whether it changed
  ctx.finishFixedSecurityItem = (projectId, { number, local = false }) => {
    const p = projectOf(projectId);
    const item = plannedSecurityItem(p, roadmapOf(p.id), number, local);
    if (!item) return false;
    roadmaps.skipItem(ctx.ws.backlog, p.id, item.id, 'Already fixed on the base: no tool reports its findings any more.', 'already_fixed_on_the_base');
    return true;
  };

  // #730 Create issue and prioritize: the finding's issue planned as addToRoadmap plans a proposal, enabled
  // where the cadence puts it (#132) → { stage, waiting } (waiting: only a stage saved so before #132)
  // #161: by default queued for the Product Owner instead (→ { queued: true }); the quick rule (Settings) plans it
  async function planFinding(projectId, finding, issue) {
    const p = projectOf(projectId);
    const reason = `Refactor: ${finding.title || finding.kind}`;
    if (!quickRule()) return queueForProductOwner(p,{ number: Number(issue), source: 'quality', title: finding.title || finding.kind || '', files: filesOf(finding), reason });
    const { stage, waiting } = await planIssue(p, { number: Number(issue), files: filesOf(finding), reason }, { prioritized: true });
    return { stage, waiting };
  }
  ctx.planFinding = planFinding;
  // #161 a Security finding's Create issue and prioritize: queued for the Product Owner (`plan`: security.js planOf,
  // `group` its findings, kept to plan the item later), or planned by the quick rule
  ctx.prioritizeSecurityIssue = async (projectId, plan, { title = '', group = [] } = {}) => {
    const p = projectOf(projectId);
    if (quickRule()) return ctx.planSecurityIssue(p.id, { ...plan, prioritized: true });
    // `kind`: the run's kind (security-workflow.js runInputsOf), what the Product Owner's groups keep apart
    return queueForProductOwner(p,{ number: Number(plan.numbers[0]), ...(plan.local ? { local: true } : {}), source: 'security', kind: plan.inputs?.kind || '', title, files: plan.files || [], reason: plan.reason, findings: plan.findings || null, group });
  };

  // ---- the prioritized queue (#161) ---------------------------------------------------------------
  // <workspace>/refactor/<project id>/prioritized.json: the issues prioritized and waiting for the Product Owner,
  // [{ number, local?, source: 'security' | 'quality', title, files, prioritizedAt, reason, findings?, group? }]
  const queueFile = (id) => path.join(root(), path.basename(id), 'prioritized.json');
  const quickRule = () => workspace.readSettings(ctx.ws).prioritizeMode === 'quick';
  function readQueue(id) {
    try {
      const list = JSON.parse(fs.readFileSync(queueFile(id), 'utf8'));
      return Array.isArray(list) ? list.filter((e) => e && Number(e.number)) : [];
    } catch { return []; }
  }
  function saveQueue(id, list) {
    fs.mkdirSync(path.dirname(queueFile(id)), { recursive: true });
    fs.writeFileSync(queueFile(id), `${JSON.stringify(list, null, 2)}\n`);
  }
  // the queue without the issues planned since (by hand, an earlier plan): a roadmap item not finished holds them
  function liveQueue(id) {
    const list = readQueue(id);
    const unfinished = cadenceRules.unfinishedKeys(roadmapOf(id));
    const live = list.filter((e) => !unfinished.has(entryKey(e)));
    if (live.length !== list.length) saveQueue(id, live);
    return live;
  }
  // an issue queued already is not queued again
  function queueForProductOwner(p, entry) {
    const list = liveQueue(p.id);
    if (!list.some((e) => entryKey(e) === entryKey(entry))) saveQueue(p.id, [...list, { ...entry, prioritizedAt: new Date().toISOString() }]);
    scheduleAutoPlan(p.id);
    return { queued: true };
  }
  // what architecture.js filedAt reads: the issue keys waiting for the Product Owner
  ctx.prioritizedQueued = (projectId) => new Set(readQueue(projectId).map(entryKey));
  // the roadmap with each item's planned files (what placeRefactor and the Product Owner read)
  const withPlannedFiles = (id, roadmap = roadmapOf(id)) => {
    const planned = plannedFiles(id);
    return { ...roadmap, stages: roadmap.stages.map((s) => ({ ...s, items: (s.items || []).map((x) => withFiles(x, planned)) })) };
  };

  function queueView(p) {
    const list = liveQueue(p.id);
    // a queue read after a restart (or a workspace opened again) still plans by itself: its timer armed once
    if (list.length && !autoTimers.has(p.id)) scheduleAutoPlan(p.id);
    const own = productOwner.usageLines(ctx.ws.backlog).filter((u) => u.projectId === p.id);
    const estimate = productOwner.prioritizedPlanEstimate({ usage: own, count: list.length });
    return { count: list.length, issues: list.map(({ number, local, source, title, files, prioritizedAt }) => ({ number, ...(local ? { local } : {}), source, title, files, prioritizedAt })), estimate };
  }

  // one Product Owner turn on the queue (simulated under `mock` or CRAFTORIO_SIMULATION_ONLY), one at a time per
  // project (the ranking's lock): its plan recorded in the PO's conversation → { plan, message }
  async function planPrioritized({ projectId, mock }) {
    const p = projectOf(projectId);
    const queue = liveQueue(p.id);
    if (!queue.length) throw clientError('No prioritized issue is waiting for the Product Owner.');
    if (prioritizing.has(p.id)) throw clientError('The Product Owner is already planning for this project.');
    prioritizing.add(p.id);
    try {
      const simulated = !!mock || simulation.simulationOnly();
      const out = await productOwner.planPrioritized({ ...(simulated ? {} : realOptions(p)), backlogDir: ctx.ws.backlog, projectId: p.id, queue, roadmap: withPlannedFiles(p.id), mock: simulated });
      autoPlanned.set(p.id, Date.now());
      if (!simulated) ctx.notify?.(notifier.productOwnerNotice({ project: { id: p.id, name: p.name }, message: out.message }), { projectId: p.id });
      return { plan: out.plan, message: out.message };
    } finally {
      prioritizing.delete(p.id);
    }
  }

  // Apply: the plan's groups placed again on the roadmap of now (po-prioritized.js normalize, `rest: false`: an
  // issue the plan does not name stays queued), so a stage finished, disabled or turned into a release since the
  // plan is never joined; each group becomes one item in its "Stage N" (stageNumber, past the last one: a new
  // stage), on the workflow normalize picked (the Security one with its findings' inputs); its issues leave the
  // queue → { stages: [the stage number of each item] }
  async function applyPrioritized({ projectId, groups }) {
    const p = projectOf(projectId);
    const queue = liveQueue(p.id);
    const byKey = new Map(queue.map((e) => [entryKey(e), e]));
    const asked = (Array.isArray(groups) ? groups : []).map((g) => ({ name: text(g?.name, 200), issues: Array.isArray(g?.issues) ? g.issues : [], stage: g?.stage, reason: text(g?.reason, 500) }));
    const plan = productOwner.normalizePrioritizedPlan({ groups: asked }, { queue, roadmap: withPlannedFiles(p.id), rest: false });
    if (!plan.groups.length) throw clientError('No issue of this plan is waiting for the Product Owner any more: plan the queue again.');
    const placedAt = [];
    for (const g of plan.groups) {
      const entries = g.issues.map((k) => byKey.get(k));
      const numbers = entries.map((e) => Number(e.number));
      const local = !!entries[0].local;
      const reason = g.reason || entries.map((e) => e.reason || e.title).filter(Boolean).join('; ');
      // the stage number on the roadmap as the earlier groups left it (normalize placed them in this order)
      const at = stageIndex(roadmapOf(p.id), g.stage);
      const out = g.workflow === SECURITY_WORKFLOW
        ? await ctx.planSecurityIssue(p.id, { ...ctx.securityPlanOf(p.id, numbers, entries.flatMap((e) => e.group || []), reason), local, stage: at })
        : await planIssue(p, { numbers, files: g.files, reason, local }, { stage: at });
      placedAt.push(out.stage);
      const done = new Set(g.issues);
      saveQueue(p.id, readQueue(p.id).filter((e) => !done.has(entryKey(e))));
    }
    return { stages: placedAt };
  }

  // planning by itself: a few minutes after the last issue prioritized (po-prioritized.js autoPlanDue), once per queue
  const autoTimers = new Map(); // project id → its timer
  const autoPlanned = new Map(); // project id → when its queue was last planned
  function scheduleAutoPlan(id) {
    clearTimeout(autoTimers.get(id));
    const t = setTimeout(() => {
      autoTimers.delete(id);
      if (!ctx.ws) return; // the workspace closed meanwhile
      const queue = liveQueue(id);
      const newest = Math.max(0, ...queue.map((e) => Date.parse(e.prioritizedAt) || 0));
      if (!productOwner.prioritizedAutoPlanDue({ queue }) || newest <= (autoPlanned.get(id) || 0) || prioritizing.has(id)) return;
      planPrioritized({ projectId: id }).catch((e) => console.error('Prioritized queue:', e.message));
    }, AUTO_PLAN_AFTER_MS);
    t.unref?.();
    autoTimers.set(id, t);
  }

  // ---- the ranking -------------------------------------------------------------------------------
  async function prioritize({ projectId, mock }) {
    const p = projectOf(projectId);
    if (prioritizing.has(p.id)) throw clientError('The Product Owner is already prioritizing the proposals of this project.');
    prioritizing.add(p.id);
    try {
      const simulated = !!mock || simulation.simulationOnly();
      const { saved } = await priority.rankProject({ refactorRoot: root(), backlogDir: ctx.ws.backlog, projectId: p.id, model: await modelOf(p), mock: simulated, options: () => realOptions(p) });
      return saved;
    } finally {
      prioritizing.delete(p.id);
    }
  }
  // what a real turn reads: the Product Owner's agent, folder, skills and budget (channels/product-owner.js),
  // without the synced backlog: the ranking reads no issue
  function realOptions(p) {
    const o = asClient(() => ctx.productOwnerAgentOptions(p.id, false));
    return { mock: false, backlogDir: o.backlogDir, projectId: p.id, folder: o.folder, agent: o.agent || agentsMod.readAgent(ctx.ws.agents, agentsMod.PRODUCT_OWNER_ID), skillsDirs: o.skillsDirs, resolveCommand: o.resolveCommand, budget: o.budget, language: o.language };
  }
  // #378: the Refactor proposals workflow's prioritize step ranks with the same Product Owner (runs.js)
  ctx.refactorPriorityOptions = (projectId) => realOptions(projectOf(projectId));

  // ---- after a run -------------------------------------------------------------------------------
  // a finished refactor run: the proposal of its issue gets the target's score after it
  async function recordOutcome(p, summary) {
    if (summary.workflow !== WORKFLOW_NAME || summary.status !== 'success') return;
    const numbers = new Set(numbersOf(summary.issues));
    const open = proposals.listProposals(root(), p.id).filter((x) => x.before && !x.outcome && numbers.has(Number(x.issue)));
    if (!open.length) return;
    const model = await modelOf(p, { refresh: true });
    for (const x of open) {
      const after = outcomes.fileScore(model, x.before.file || filesOf(x)[0]);
      if (after) proposals.updateProposal(root(), p.id, x.id, { outcome: { ...outcomes.refactorOutcome(x.before, after), after, runId: summary.run_id || null, at: new Date().toISOString() } });
    }
  }

  // the project's runs, with the finished one counted even when the run index does not list it yet
  function runsWith(p, summary) {
    const list = projectRuns(p);
    if (!summary.run_id || list.some((r) => r.runId === summary.run_id)) return list;
    return [...list, { runId: summary.run_id, projectId: p.id, mock: false, status: summary.status || 'success', finishedAt: summary.finished_at || new Date().toISOString() }];
  }

  async function afterRun(summary) {
    if (!ctx.ws) return; // the workspace closed meanwhile
    let p;
    try { p = projectOf(summary.project_id); } catch { return; }
    await recordOutcome(p, summary);
    if (!ctx.ws) return;
    const c = readCadence(p.id);
    if (!c.on || cadenceRules.runsUntilNext({ runs: runsWith(p, summary), project: p, every: c.every, since: c.since }) > 0) return;
    const next = cadenceRules.pickNext(proposals.listProposals(root(), p.id), roadmapOf(p.id));
    if (!next) return; // nothing ready: the tab says so, the next run tries again
    await addToRoadmap(p, next, { mode: 'cadence' });
    saveCadence(p.id, { on: c.on, every: c.every, since: new Date().toISOString() });
  }

  function onRunFinished(ev) {
    const summary = ev?.type === 'workflow.finished' ? ev.summary : null;
    if (!summary || summary.mock || !summary.project_id || !ctx.ws) return;
    const t = setTimeout(() => afterRun(summary).catch((e) => console.error('Refactor cadence:', e.message)), AFTER_RUN_MS);
    t.unref?.();
  }
  ctx.events?.on?.('run:event', onRunFinished);

  return [
    {
      channel: 'refactor:proposals',
      method: 'refactorProposals',
      params: ['projectId'],
      schema: { params: ON_PROJECT, result: listOf(OBJECT) },
      fn: ({ projectId }) => {
        const p = projectOf(projectId);
        const roadmap = roadmapOf(p.id);
        return cadenceRules.withIssueStatus(proposals.listProposals(root(), p.id), roadmaps.issueStages(roadmap), syncedIssues(p.id), cadenceRules.unfinishedNumbers(roadmap));
      },
    },
    {
      channel: 'refactor:add',
      method: 'addRefactorProposal',
      params: ['projectId', '...opts'],
      schema: { params: args({ projectId: PROJECT_ID, target: STRING, improvement: STRING, evidence: STRING }, ['projectId', 'target', 'improvement']), result: PROPOSAL },
      fn: ({ projectId, target, improvement, evidence }) => {
        const p = projectOf(projectId);
        const t = text(target, 500);
        const what = text(improvement, 500);
        if (!t || !what) throw clientError('A proposal needs its target (a file or a folder) and the improvement expected.');
        const key = `owner-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        return proposals.addProposal(root(), p.id, { source: 'owner', key, title: what, target: t, improvement: what, evidence: text(evidence), files: [t] });
      },
    },
    {
      channel: 'refactor:dismiss',
      method: 'dismissRefactorProposal',
      params: ['projectId', 'id', 'reason'],
      schema: { params: ON_PROPOSAL({ reason: textOf(2000,'Why the proposal is dismissed (kept on the proposal).') }, ['reason']), result: PROPOSAL },
      fn: ({ projectId, id, reason }) => {
        const p = projectOf(projectId);
        proposalOf(p, id);
        return asClient(() => proposals.dismissProposal(root(), p.id, id, reason));
      },
    },
    {
      channel: 'refactor:prioritize',
      method: 'prioritizeRefactors',
      params: ['projectId', '...opts'],
      schema: { params: args({ projectId: PROJECT_ID, mock: FLAG }, ['projectId']), result: RANKING },
      fn: prioritize,
    },
    {
      channel: 'refactor:file',
      method: 'fileRefactorIssue',
      params: ['projectId', 'id', '...opts'],
      schema: { params: ON_PROPOSAL({ preview: FLAG }), result: shape({ preview: BOOL, command: STRING, body: STRING, proposal: PROPOSAL }, ['preview', 'proposal']) },
      fn: fileIssue,
    },
    {
      channel: 'refactor:addToRoadmap',
      method: 'addRefactorToRoadmap',
      params: ['projectId', 'id', '...opts'],
      schema: { params: ON_PROPOSAL({ runNow: FLAG, file: FLAG }), result: shape({ proposal: PROPOSAL, stage: INT, waiting: BOOL }, ['proposal', 'stage']) },
      // #642 `file`: a proposal without an issue is filed first, as Send to Refactor does (the onboarding's review)
      fn: async ({ projectId, id, runNow, file }) => {
        const p = projectOf(projectId);
        if (file && !proposalOf(p, id).issue) await syncedFirst(p);
        const proposal = file ? await fileFirst(p, proposalOf(p, id)) : proposalOf(p, id);
        if (file && !proposal.issue) throw clientError('Sync the backlog first: the issue is filed in the synced repository.');
        return addToRoadmap(p, proposal, { mode: runNow ? 'runNow' : 'cadence' });
      },
    },
    {
      channel: 'refactor:cadence',
      method: 'refactorCadence',
      params: ['projectId'],
      schema: { params: ON_PROJECT, result: CADENCE },
      fn: ({ projectId }) => cadenceView(projectOf(projectId)),
    },
    {
      channel: 'refactor:prioritizedQueue',
      method: 'prioritizedQueue',
      params: ['projectId'],
      schema: { params: ON_PROJECT, result: shape({ count: INT, issues: listOf(OBJECT), estimate: OBJECT }, ['count', 'issues', 'estimate']) },
      fn: ({ projectId }) => queueView(projectOf(projectId)),
    },
    {
      channel: 'refactor:planPrioritized',
      method: 'planPrioritized',
      params: ['projectId', '...opts'],
      schema: { params: args({ projectId: PROJECT_ID, mock: FLAG }, ['projectId']), result: shape({ plan: OBJECT, message: OBJECT }, ['plan']) },
      fn: planPrioritized,
    },
    {
      channel: 'refactor:applyPrioritized',
      method: 'applyPrioritized',
      params: ['projectId', 'groups'],
      schema: { params: args({ projectId: PROJECT_ID, groups: listOf(OBJECT) }, ['projectId', 'groups']), result: shape({ stages: listOf(INT) }, ['stages']) },
      fn: applyPrioritized,
    },
    {
      channel: 'refactor:setCadence',
      method: 'setRefactorCadence',
      params: ['projectId', 'on', 'every'],
      schema: { params: args({ projectId: PROJECT_ID, on: BOOL, every: INT }, ['projectId', 'on', 'every']), result: CADENCE },
      fn: ({ projectId, on, every }) => {
        const p = projectOf(projectId);
        const next = asClient(() => cadenceRules.cleanCadence({ on, every }));
        const was = readCadence(p.id);
        // the count starts when the cadence is turned on
        saveCadence(p.id, { ...next, since: next.on && !was.on ? new Date().toISOString() : was.since });
        return cadenceView(p);
      },
    },
  ];
};
