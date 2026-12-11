// @ts-check
// #588 Two fixed branches per project: the work lands on the work branch, a version takes exactly the commit the
// release tested up to the production branch. The names come from the project's settings
// (domains/project/project-branches.js); nothing here looks for a branch by its name.
// - divergence: the commits on origin/<production> that origin/<work> lacks (a change made by hand on production),
//   said before anything and never overwritten;
// - whatGoesUp: what the person sees before Ship, the commits of origin/<work> not yet on origin/<production>;
// - landingMethod: a pull request when production is protected or the team works by pull request, else a merge;
// - shipToProduction: fetch, refuse a diverged pair (code `diverged`) or a work branch that moved since the check
//   (`moved`), push the tested commit to production (a fast-forward, or a merge with exactly its files when
//   production holds an earlier version's pull request merge; never forced; origin refusing it: a pull request when
//   one can be opened, else code `push_refused`, both branches as they were, no tag), then the tag, on production
//   once it landed. A restart finds production already there and only tags; a second call does nothing;
// - shipVersion: the release workflow's Ship (release-machine.js): divergence and tag checked first, the local work
//   branch pushed, then shipToProduction (`landing` pull_request: by pull request; code `pull_request` with its URL);
// - openProductionPullRequest: that pull request, opened with the platform's CLI (requestCreateCommand), a draft
//   (#621) the run marks ready once its checks passed (engine/run/pr-draft.js watchVersionDraft); a repository with
//   no draft gets it ready (`drafts_unavailable`), said in shipVersion's message;
// - bringBack: an urgent fix landed on production merged into the work branch on origin (mergeCommit, no checkout),
//   pushed as a fast-forward, never forced;
// - bringFix: a Local hotfix merged into the local production branch brought to the local work branch (mergeCommit,
//   then the branch moved as fastForwardBase moves a base; pushed when the run pushes), fix.yaml's push_main `bring_to`.
// A version's pull request merged with a squash counts as landed (landedAt: one commit on what production had, with
// exactly the tested commit's files).

const { git, identityArgs, tryGit } = require('../../engine/git-exec');
const { runText } = require('../../engine/probes');
const { classifyPushRefusal } = require('../../engine/push-refusal');
const { fastForwardBase } = require('../../engine/worktree');
const { findPlatform, parseRepoUrl, platformOfRepoUrl } = require('@craftorio/shared/platforms');
const { pushBase } = require('../local/local-push');
const { pushTag, tagName, tagsAt } = require('./releases');

const PUSH_TIMEOUT_MS = 120e3;

const fail = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

// both branches of origin as origin has them now (the clone may be behind: somebody else pushed)
async function fetchBranches(repo, names) {
  const specs = [...new Set(names)].map((b) => `+refs/heads/${b}:refs/remotes/origin/${b}`);
  await git(['fetch', '--quiet', '--no-tags', 'origin', ...specs], repo, { timeout: PUSH_TIMEOUT_MS, auth: true });
}

const remoteHead = (repo, branch) => tryGit(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`], repo);

// commits on <a> not on <b>, merges left out (a pull request's merge commit carries nothing of its own), oldest first
async function onlyOn(repo, a, b) {
  const out = await git(['log', '--no-merges', '--reverse', '--format=%H %s', `refs/remotes/origin/${a}`, `^refs/remotes/origin/${b}`], repo);
  return out.split('\n').filter(Boolean).map((line) => ({ sha: line.slice(0, 40), subject: line.slice(41) }));
}

/**
 * What production has that the work branch has not (somebody changed production by hand).
 * @param {{ repo: string, work: string, production: string, fetch?: boolean }} o
 * @returns {Promise<{ diverged: boolean, commits: { sha: string, subject: string }[] }>}
 */
async function divergence({ repo, work, production, fetch = true }) {
  if (fetch) await fetchBranches(repo, [work, production]);
  const commits = await onlyOn(repo, production, work);
  return { diverged: commits.length > 0, commits };
}

/**
 * What a version takes up: the commits of the work branch not yet on production, and to which branch.
 * @param {{ repo: string, work: string, production: string, fetch?: boolean }} o
 * @returns {Promise<{ from: string, to: string, commits: { sha: string, subject: string }[] }>}
 */
async function whatGoesUp({ repo, work, production, fetch = true }) {
  if (fetch) await fetchBranches(repo, [work, production]);
  return { from: work, to: production, commits: await onlyOn(repo, work, production) };
}

/**
 * How a version lands on production, by the project's way of working.
 * @param {{ productionProtected?: boolean, byPullRequest?: boolean }} o
 * @returns {'pull_request'|'merge'}
 */
function landingMethod({ productionProtected = false, byPullRequest = false } = {}) {
  return productionProtected || byPullRequest ? 'pull_request' : 'merge';
}

const isAncestor = async (repo, a, b) => (await tryGit(['merge-base', '--is-ancestor', a, b], repo)) !== null;

// production already holds the tested commit, with exactly its files: at it, a pull request's merge of it, or its
// squash (one commit on what production had, which the tested commit holds; never one production was already at)
async function landedAt(repo, production, expect) {
  const head = await remoteHead(repo, production);
  if (!head) return null;
  if (head === expect) return head;
  const merged = await isAncestor(repo, expect, head);
  const squashed = !merged && !(await isAncestor(repo, head, expect))
    && !!(await tryGit(['rev-parse', '--verify', '--quiet', `${head}^1`], repo)) && await isAncestor(repo, `${head}^1`, expect);
  if (!merged && !squashed) return null;
  const [a, b] = await Promise.all([tryGit(['rev-parse', `${head}^{tree}`], repo), tryGit(['rev-parse', `${expect}^{tree}`], repo)]);
  return a && a === b ? head : null;
}

// a merge commit of <ours> and <theirs> written without a checkout (merge-tree + commit-tree); null when they change
// the same lines, or when `tree` is given and the merge would not hold exactly those files
async function mergeCommit(repo, ours, theirs, message, { tree: want = null } = {}) {
  const tree = await git(['merge-tree', '--write-tree', ours, theirs], repo).then((s) => s.split('\n')[0], () => null);
  if (!tree || (want && tree !== want)) return null;
  const ids = await identityArgs(repo);
  return git([...ids, 'commit-tree', tree, '-p', ours, '-p', theirs, '-m', message], repo);
}

const divergedError = (work, production, commits) => {
  const list = commits.map((c) => `${c.sha.slice(0, 8)} ${c.subject}`).join('; ');
  return fail(`${production} has ${commits.length} commit(s) ${work} has not (${list}): bring them to ${work} first. Nothing was pushed.`, 'diverged', { commits });
};

// what lands on production for <commit>: the commit itself (a fast-forward), or, when production holds merges the
// work branch lacks (an earlier version's pull request), a merge of both whose files are exactly <commit>'s; a
// production with changes of its own is never merged over (code `diverged`)
async function landingCommit(repo, work, production, commit) {
  const head = await remoteHead(repo, production);
  if (!head || await isAncestor(repo, head, commit)) return commit;
  const own = await tryGit(['rev-parse', `${commit}^{tree}`], repo);
  const merge = own ? await mergeCommit(repo, head, commit, `Merge ${work} into ${production}`, { tree: own }) : null;
  if (!merge) {
    throw fail(`${production} has merges ${work} has not, with changes of their own: bring ${production} to ${work} first (or open a pull request from ${work} to ${production}). Nothing was pushed.`, 'diverged', { commits: [] });
  }
  return merge;
}

/**
 * Takes the tested commit of the work branch to production, then tags it there.
 * @param {{ repo: string, work: string, production: string, tag: string, expect?: string|null,
 *   method?: 'pull_request'|'merge', openPullRequest?: ((o: { repo: string, head: string, base: string, title: string }) => Promise<any>)|null }} o
 *   openPullRequest: with method pull_request, opens the pull request instead of pushing (the version lands when it
 *   is merged); with method merge, a push origin refuses (a protected production) opens it too
 * @returns {Promise<{ landed: boolean, tagged: boolean, resumed: boolean, commit: string, tag: string, from: string, to: string, pullRequest?: any, why?: string, alreadyTagged?: boolean }>}
 */
async function shipToProduction({ repo, work, production, tag, expect = null, method = 'merge', openPullRequest = null }) {
  const name = tagName(tag);
  if (!name) throw new Error('A release needs a name or version to tag.');
  await git(['check-ref-format', `refs/tags/${name}`], repo).catch(() => { throw new Error(`"${name}" is not a valid tag name.`); });
  await fetchBranches(repo, [work, production]);
  const workHead = await remoteHead(repo, work);
  if (!workHead) throw new Error(`origin has no branch ${work}.`);
  const commit = expect || workHead;
  // landed already (a restart, a merged or squashed pull request): what production has more is that landing
  const already = await landedAt(repo, production, commit);
  const diverged = already ? null : await divergence({ repo, work, production, fetch: false });
  if (diverged?.diverged) throw divergedError(work, production, diverged.commits);
  // a version that landed already only gets its tag: the work branch may have moved on since
  if (!already && workHead !== commit) throw fail(`origin/${work} is at ${workHead.slice(0, 8)}, not at the commit the release was checked on (${commit.slice(0, 8)}): check the release again. Nothing was pushed.`, 'moved');
  // the tag is checked before anything goes out: one that names another commit ships nothing
  const tags = await tagsAt(repo, name, already || commit);
  /** @param {string|null} [why] */
  const byPullRequest = async (why = null) => {
    if (!openPullRequest) throw new Error(`No way to open a pull request from ${work} to ${production}.`);
    const pullRequest = await openPullRequest({ repo, head: work, base: production, title: `Release ${name}` });
    return { landed: false, tagged: false, resumed: false, commit, tag: name, from: work, to: production, pullRequest, ...(why ? { why } : {}) };
  };
  let target = already;
  if (!already) {
    if (method === 'pull_request' && openPullRequest) return byPullRequest();
    target = await landingCommit(repo, work, production, commit);
    // the tag goes on what lands: the commit itself, or the merge holding exactly its files
    if (target !== commit && !tags.remote && !tags.local) Object.assign(tags, await tagsAt(repo, name, target));
    try {
      await git(['push', 'origin', `${target}:refs/heads/${production}`], repo, { timeout: PUSH_TIMEOUT_MS, auth: true });
    } catch (e) {
      const why = classifyPushRefusal(e.message);
      if (why.moved) throw fail(`origin/${production} moved while shipping: check the release again. Nothing was tagged.`, 'moved');
      if (why.refused && openPullRequest) return byPullRequest('push_refused');
      if (why.refused) throw fail(`origin refused the push to ${production} (${[why.line, ...why.remote].filter(Boolean).join(' ')}): it may be protected, open a pull request from ${work} to ${production}. ${production} and ${work} are as they were; nothing was tagged.`, 'push_refused');
      throw e;
    }
  }
  const hadTag = !!tags.remote;
  await pushTag(repo, name, target, tags);
  return { landed: true, tagged: true, resumed: !!already, commit: target, tag: name, from: work, to: production, ...(hadTag ? { alreadyTagged: true } : {}) };
}

const URL_RE = /https?:\/\/\S+/g;
const PR_URL_RE = /\/(pull|merge_requests)\/\d+/;

/**
 * Opens the version's pull request (GitHub) or merge request (GitLab) with the platform's CLI, in the clone; one that
 * is open already is reused (the CLI names it in its refusal).
 * @param {{ repo: string, head: string, base: string, title: string, body?: string }} o
 * @returns {Promise<{ url: string, drafts_unavailable?: true }>}
 */
async function openProductionPullRequest({ repo, head, base, title, body = '' }) {
  const origin = await tryGit(['remote', 'get-url', 'origin'], repo);
  const platform = platformOfRepoUrl(origin) || findPlatform((parseRepoUrl(origin)?.host || '').split('.').find((p) => findPlatform(p)));
  if (!platform?.requestCreateCommand) throw fail(`The platform of origin is unknown: open a pull request from ${head} to ${base} by hand, merge it, then ship again.`, 'pull_request_failed');
  const pr = { head, base, title, body: body || `${title}: ${head} up to ${base} (Craftorio).` };
  // #621: opened as a draft; where the repository has no draft (draftsUnavailable) it opens ready (the release's own
  // suites ran whole on this commit before Ship)
  let c = platform.requestCreateCommand(pr);
  let r = await runText(c.cli, c.args, { cwd: repo, timeout: PUSH_TIMEOUT_MS, keep: 4000 });
  const noDrafts = r.exit_code !== 0 && !!platform.draftsUnavailable?.(String(r.output || ''));
  if (noDrafts) {
    c = platform.requestCreateCommand({ ...pr, draft: false });
    r = await runText(c.cli, c.args, { cwd: repo, timeout: PUSH_TIMEOUT_MS, keep: 4000 });
  }
  // a refusal only counts when it names a pull or merge request (one already open); any other link is not one
  const urls = String(r.output || '').match(URL_RE) || [];
  const url = (r.exit_code === 0 ? urls : urls.filter((u) => PR_URL_RE.test(u))).pop();
  if (!url) throw fail(`Could not open the pull request from ${head} to ${base}: ${String(r.output || `${c.cli} exited with ${r.exit_code}`).trim().slice(0, 400)}`, 'pull_request_failed');
  return { url, ...(noDrafts ? { drafts_unavailable: /** @type {true} */ (true) } : {}) };
}

/**
 * The release workflow's Ship of a two-branch project (release-machine.js). Before anything goes out: production as
 * origin has it (a change by hand: code `diverged`, nothing pushed) and the tag. Then the local work branch is pushed
 * as a one-branch Ship does (pushBase, never forced) and that same commit goes up to production: a merge, or a pull
 * request (`landing` pull_request, or a protected production refusing the push). A pull request opened: code
 * `pull_request` with its URL; once merged, shipping again only tags.
 * @param {{ repo: string, base: string, production: string, tag: string, expect?: string|null, landing?: string,
 *   openPullRequest?: ((o: any) => Promise<any>)|null }} o
 *   expect: the commit the release was checked on; a local work branch at another commit ships nothing
 */
async function shipVersion({ repo, base, production, tag, expect = null, landing = '', openPullRequest = openProductionPullRequest }) {
  const local = await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${base}^{commit}`], repo);
  if (!local) throw new Error(`The local branch ${base} does not exist.`);
  if (expect && local !== expect) throw fail(`The local ${base} is at ${local.slice(0, 8)}, not at the commit the release was checked on (${String(expect).slice(0, 8)}): check the release again. Nothing was pushed.`, 'moved');
  const name = tagName(tag);
  if (!name) throw new Error('A release needs a name or version to tag.');
  // said before the push: production changed by hand, or a tag naming another commit
  await fetchBranches(repo, [base, production]).catch(() => null);
  if (await remoteHead(repo, production)) {
    const landed = await landedAt(repo, production, local);
    const before = landed ? [] : await onlyOn(repo, production, base).catch(() => []);
    if (before.length && !(await isAncestor(repo, `refs/remotes/origin/${production}`, local))) throw divergedError(base, production, before);
    await tagsAt(repo, name, landed || local);
  }
  const pushed = await pushBase({ repo, base });
  if (pushed.noRemote) throw new Error(`${pushed.reason} Nothing was tagged.`);
  if (pushed.rejected) throw fail(`origin/${base} has commits the local ${base} has not: update the local ${base}, then ship again. ${production} and the tag were not touched.`, 'moved');
  if (!pushed.pushed && pushed.commands?.length) throw new Error(`${pushed.reason} Nothing was tagged.`);
  const method = landingMethod({ byPullRequest: landing === 'pull_request' });
  const out = await shipToProduction({ repo, work: base, production, tag, expect: local, method, openPullRequest });
  if (out.pullRequest) {
    const url = out.pullRequest.url || '';
    const draft = out.pullRequest.drafts_unavailable ? 'The repository has no draft pull requests: it opened ready for review.' : 'It is a draft until its checks pass; the run then marks it ready for review.';
    throw fail(`${out.why ? `origin refused the push to ${production} (protected): ` : ''}the version waits for its pull request from ${base} to ${production}${url ? `: ${url}` : ''}. ${draft} Merge it once it is ready, then Try again: the tag goes on ${production} once it landed. ${base} is pushed; nothing was tagged.`, 'pull_request', { url });
  }
  return { tag: out.tag, base, production, commit: out.commit, pushed: !!pushed.pushed, landed: out.landed, resumed: out.resumed, commits: pushed.commits || [], issues: pushed.issues || [] };
}

/**
 * Brings what landed on <from> (an urgent fix on production) to <to> (the work branch): a merge pushed as a
 * fast-forward, never forced. Nothing to bring: nothing pushed.
 * @param {{ repo: string, from: string, to: string }} o
 * @returns {Promise<{ brought: boolean, commit: string|null }>}
 */
async function bringBack({ repo, from, to }) {
  await fetchBranches(repo, [from, to]);
  const src = await remoteHead(repo, from);
  const dst = await remoteHead(repo, to);
  if (!src || !dst) throw new Error(`origin needs both ${from} and ${to}.`);
  if (await isAncestor(repo, src, dst)) return { brought: false, commit: dst };
  // <to> has nothing of its own: a fast-forward; else a merge
  const commit = await isAncestor(repo, dst, src) ? src : await mergeCommit(repo, dst, src, `Merge ${from} into ${to}`);
  if (!commit) throw fail(`${from} and ${to} change the same lines: merge ${from} into ${to} by hand. Nothing was pushed.`, 'conflict');
  try {
    await git(['push', 'origin', `${commit}:refs/heads/${to}`], repo, { timeout: PUSH_TIMEOUT_MS, auth: true });
  } catch (e) {
    const why = classifyPushRefusal(e.message);
    if (why.moved) throw fail(`origin/${to} moved meanwhile: bring ${from} again. Nothing was pushed.`, 'moved');
    if (why.refused) throw fail(`origin refused the push to ${to}: open a pull request from ${from} to ${to}.`, 'push_refused');
    throw e;
  }
  return { brought: true, commit };
}

/**
 * Brings a Local hotfix merged into the local <from> (production) to the local <to> (the work branch): a
 * fast-forward or a merge, never forced, the branch moved as fastForwardBase moves a base (worktree.js: checked out
 * with changes not committed, it stays); a conflict or a branch not moved: nothing changes and the reason says what
 * to run. `push`: the work branch is then pushed as push_main pushes (pushBase).
 * @param {{ repo: string, from: string, to: string, push?: boolean }} o
 * @returns {Promise<{ brought: boolean, commit: string|null, pushed?: boolean, reason?: string }>}
 */
async function bringFix({ repo, from, to, push = false }) {
  const src = await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${from}^{commit}`], repo);
  const dst = await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${to}^{commit}`], repo);
  if (!src || !dst) throw new Error(`The local branches ${from} and ${to} must both exist.`);
  const by = `run: git switch ${to} && git merge ${from}`;
  let commit = dst;
  if (!(await isAncestor(repo, src, dst))) {
    commit = await isAncestor(repo, dst, src) ? src : await mergeCommit(repo, dst, src, `Merge ${from} into ${to}`);
    if (!commit) throw fail(`${from} and ${to} change the same lines: nothing was brought; ${by}.`, 'conflict');
    const moved = await fastForwardBase({ repo, base: to, target: commit });
    if (!moved.moved) throw fail(`${to} was not moved (${moved.reason}): nothing was brought; ${by}.`, 'not_moved');
  }
  if (!push) return { brought: commit !== dst, commit };
  const pushed = await pushBase({ repo, base: to });
  return { brought: commit !== dst, commit, pushed: !!pushed.pushed, ...(pushed.pushed || pushed.noRemote ? {} : { reason: pushed.reason || `origin/${to} moved: push ${to} from the Backlog.` }) };
}

module.exports = {
  bringBack,
  bringFix,
  divergence,
  landingMethod,
  openProductionPullRequest,
  shipToProduction,
  shipVersion,
  whatGoesUp,
};
