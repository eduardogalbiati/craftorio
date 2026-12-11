// @ts-check
// #588 Two fixed branches per project: the work lands on the work branch, a version takes exactly the commit the
// release tested up to the production branch. The names come from the project's settings
// (domains/project/project-branches.js); nothing here looks for a branch by its name.
// - divergence: the commits on origin/<production> that origin/<work> lacks (a change made by hand on production),
//   said before anything and never overwritten;
// - whatGoesUp: what the person sees before Ship, the commits of origin/<work> not yet on origin/<production>;
// - landingMethod: a pull request when production is protected or the team works by pull request, else a merge;
// - shipToProduction: fetch, refuse a diverged pair (code `diverged`) or a work branch that moved since the check
//   (`moved`), push the tested commit to production as a fast-forward (never forced; origin refusing it: code
//   `push_refused`, both branches as they were, no tag), then the tag, on production once it landed. A restart
//   finds production already there and only tags; a second call does nothing;
// - shipVersion: the release workflow's Ship (release-machine.js): the local work branch pushed, then shipToProduction;
// - bringBack: an urgent fix landed on production merged into the work branch (merge-tree + commit-tree, no
//   checkout), pushed as a fast-forward, never forced.

const { git, identityArgs, tryGit } = require('../../engine/git-exec');
const { classifyPushRefusal } = require('../../engine/push-refusal');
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

// production already holds the tested commit: at it, or a pull request's merge of it with the same files
async function landedAt(repo, production, expect) {
  const head = await remoteHead(repo, production);
  if (!head) return null;
  if (head === expect) return head;
  const ancestor = await tryGit(['merge-base', '--is-ancestor', expect, head], repo) !== null;
  if (!ancestor) return null;
  const [a, b] = await Promise.all([tryGit(['rev-parse', `${head}^{tree}`], repo), tryGit(['rev-parse', `${expect}^{tree}`], repo)]);
  return a && a === b ? head : null;
}

/**
 * Takes the tested commit of the work branch to production, then tags it there.
 * @param {{ repo: string, work: string, production: string, tag: string, expect?: string|null,
 *   method?: 'pull_request'|'merge', openPullRequest?: ((o: { repo: string, head: string, base: string, title: string }) => Promise<any>)|null }} o
 *   openPullRequest: with method pull_request, opens the pull request instead of pushing (the version lands when it is merged)
 * @returns {Promise<{ landed: boolean, tagged: boolean, resumed: boolean, commit: string, tag: string, from: string, to: string, pullRequest?: any }>}
 */
async function shipToProduction({ repo, work, production, tag, expect = null, method = 'merge', openPullRequest = null }) {
  const name = tagName(tag);
  if (!name) throw new Error('A release needs a name or version to tag.');
  await git(['check-ref-format', `refs/tags/${name}`], repo).catch(() => { throw new Error(`"${name}" is not a valid tag name.`); });
  await fetchBranches(repo, [work, production]);
  const diverged = await divergence({ repo, work, production, fetch: false });
  if (diverged.diverged) {
    const list = diverged.commits.map((c) => `${c.sha.slice(0, 8)} ${c.subject}`).join('; ');
    throw fail(`${production} has ${diverged.commits.length} commit(s) ${work} has not (${list}): bring them to ${work} first. Nothing was pushed.`, 'diverged', { commits: diverged.commits });
  }
  const workHead = await remoteHead(repo, work);
  if (!workHead) throw new Error(`origin has no branch ${work}.`);
  const commit = expect || workHead;
  if (workHead !== commit) throw fail(`origin/${work} is at ${workHead.slice(0, 8)}, not at the commit the release was checked on (${commit.slice(0, 8)}): check the release again. Nothing was pushed.`, 'moved');
  const already = await landedAt(repo, production, commit);
  // the tag is checked before anything goes out: one that names another commit ships nothing
  const target = already || commit;
  const tags = await tagsAt(repo, name, target);
  if (!already) {
    if (method === 'pull_request' && openPullRequest) {
      const pullRequest = await openPullRequest({ repo, head: work, base: production, title: `Release ${name}` });
      return { landed: false, tagged: false, resumed: false, commit, tag: name, from: work, to: production, pullRequest };
    }
    try {
      await git(['push', 'origin', `${commit}:refs/heads/${production}`], repo, { timeout: PUSH_TIMEOUT_MS, auth: true });
    } catch (e) {
      const why = classifyPushRefusal(e.message);
      if (why.moved) throw fail(`origin/${production} moved while shipping: check the release again. Nothing was tagged.`, 'moved');
      if (why.refused) throw fail(`origin refused the push to ${production} (${[why.line, ...why.remote].filter(Boolean).join(' ')}): it may be protected, open a pull request from ${work} to ${production}. ${production} and ${work} are as they were; nothing was tagged.`, 'push_refused');
      throw e;
    }
  }
  const hadTag = !!tags.remote;
  await pushTag(repo, name, target, tags);
  return { landed: true, tagged: true, resumed: !!already, commit: target, tag: name, from: work, to: production, ...(hadTag ? { alreadyTagged: true } : {}) };
}

/**
 * The release workflow's Ship of a two-branch project (release-machine.js): pushes the local work branch as a
 * one-branch Ship does (pushBase, never forced), then takes that same commit up to production and tags it there.
 * @param {{ repo: string, base: string, production: string, tag: string, expect?: string|null }} o
 *   expect: the commit the release was checked on; a local work branch at another commit ships nothing
 */
async function shipVersion({ repo, base, production, tag, expect = null }) {
  const local = await tryGit(['rev-parse', '--verify', '--quiet', `refs/heads/${base}^{commit}`], repo);
  if (!local) throw new Error(`The local branch ${base} does not exist.`);
  if (expect && local !== expect) throw fail(`The local ${base} is at ${local.slice(0, 8)}, not at the commit the release was checked on (${String(expect).slice(0, 8)}): check the release again. Nothing was pushed.`, 'moved');
  const pushed = await pushBase({ repo, base });
  if (pushed.noRemote) throw new Error(`${pushed.reason} Nothing was tagged.`);
  if (pushed.rejected) throw fail(`origin/${base} has commits the local ${base} has not: update the local ${base}, then ship again. ${production} and the tag were not touched.`, 'moved');
  if (!pushed.pushed && pushed.commands?.length) throw new Error(`${pushed.reason} Nothing was tagged.`);
  const out = await shipToProduction({ repo, work: base, production, tag, expect: local });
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
  if (await tryGit(['merge-base', '--is-ancestor', src, dst], repo) !== null) return { brought: false, commit: dst };
  let commit = src; // <to> has nothing of its own: a fast-forward
  if (await tryGit(['merge-base', '--is-ancestor', dst, src], repo) === null) {
    const tree = await git(['merge-tree', '--write-tree', dst, src], repo).catch((e) => {
      throw fail(`${from} and ${to} change the same lines: merge ${from} into ${to} by hand. Nothing was pushed. (${e.message.split('\n')[0]})`, 'conflict');
    });
    const ids = await identityArgs(repo);
    commit = await git([...ids, 'commit-tree', tree.split('\n')[0], '-p', dst, '-p', src, '-m', `Merge ${from} into ${to}`], repo);
  }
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

module.exports = {
  bringBack,
  divergence,
  landingMethod,
  shipToProduction,
  shipVersion,
  whatGoesUp,
};
