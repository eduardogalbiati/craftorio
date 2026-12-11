// #381 issue dependency links written to the platform (native when the API is there, else in the body) and read
// back on sync. Acceptance test, written before the code.
// Seam: packages/engine/domains/backlog/issue-links.js writeIssueLinks, and issues.js fetchIssues / issueFields.
// The CLI is the boundary: a fake exec(cli, args) records each call and answers it (or rejects).
// The interface this test assumes: writeIssueLinks({ platform, repo, number, body, links, exec }) async ->
// { method: 'native' | 'body', body }; each synced issue carries `links: { dependsOn, blocks }` from its body.
const test = require('node:test');
const assert = require('node:assert/strict');

const issues = require('../../domains/backlog/issues');

const backlogLinks = () => require('../../domains/backlog/issue-links');
const sharedLinks = () => require('@craftorio/shared/issue-links');

const LINKS = { dependsOn: [328], blocks: [] };
const API_ANSWER = '{"id": 9328, "number": 328, "iid": 328}';

// #612: on GitHub the issue's body is replaced through the REST API (`gh api --method PATCH repos/<repo>/issues/<n>
// -F body=@<file>`), so that call is the body edit, not the dependencies API
const isBodyPatch = (args) => args[0] === 'api' && args.includes('PATCH') && args.some((a) => /^body=@/.test(a));

// one call as the fake records it; a REST body field's file is read at once (the caller may remove it afterwards)
function recorded(cli, args) {
  const call = { cli, args: args.map(String) };
  const field = call.args.find((a) => /^body=@/.test(a));
  if (field) call.text = require('node:fs').readFileSync(field.slice('body=@'.length), 'utf8');
  return call;
}

// `failApi`: every `<cli> api` call of the dependencies API rejects (it is not available)
function fakeCli({ failApi = false } = {}) {
  const calls = [];
  const exec = async (cli, args) => {
    calls.push(recorded(cli, args));
    if (args[0] === 'api' && !isBodyPatch(args.map(String))) {
      if (failApi) throw new Error('HTTP 404: Not Found');
      return API_ANSWER;
    }
    return '';
  };
  return { exec, calls };
}
const joined = (call) => call.args.join(' ');
const isEdit = (number) => (c) => (isBodyPatch(c.args) && c.args.some((a) => a.endsWith(`/issues/${number}`)))
  || (c.args.includes('issue') && (c.args.includes('edit') || c.args.includes('update')) && c.args.includes(String(number)));
// the text an edit call sets: inline (--body <text>), from a file (--body-file <path>, -F) or a REST field (body=@<path>)
function editedText(edit) {
  const fs = require('node:fs');
  if (typeof edit.text === 'string') return edit.text;
  const i = edit.args.findIndex((a) => a === '--body' || a === '-b' || a === '--body-file' || a === '-F');
  if (i < 0) return '';
  return edit.args[i] === '--body-file' || edit.args[i] === '-F' ? fs.readFileSync(edit.args[i + 1], 'utf8') : edit.args[i + 1];
}

test('#381 GitHub: the issue dependencies API is used when it answers: method native', async () => {
  const cli = fakeCli();
  const got = await backlogLinks().writeIssueLinks({ platform: 'github', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: cli.exec });
  assert.deepEqual([got.method, cli.calls.some((c) => c.cli === 'gh' && joined(c).includes('dependencies/blocked_by'))], ['native', true]);
});

test('#381 GitHub: when the API call fails the links go into the issue body: method body', async () => {
  const cli = fakeCli({ failApi: true });
  const got = await backlogLinks().writeIssueLinks({ platform: 'github', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: cli.exec });
  assert.deepEqual([got.method, cli.calls.filter(isEdit(362)).length > 0], ['body', true]);
});

test('#381 GitHub fallback: the edited body has the Depends on section', async () => {
  const cli = fakeCli({ failApi: true });
  await backlogLinks().writeIssueLinks({ platform: 'github', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: cli.exec });
  const edit = cli.calls.find(isEdit(362));
  assert.equal(editedText(edit).includes('## Depends on\n- #328'), true);
});

// added after the review: with no body given, the fallback reads the issue's current body and keeps it
test('#381 GitHub fallback without a body keeps the issue\'s current text', async () => {
  const calls = [];
  const exec = async (cli, args) => {
    calls.push(recorded(cli, args));
    if (args[0] === 'api' && !isBodyPatch(args.map(String))) throw new Error('HTTP 404: Not Found');
    if (args.includes('view')) return JSON.stringify({ number: 362, body: 'Existing text of the issue.' });
    return '';
  };
  await backlogLinks().writeIssueLinks({ platform: 'github', repo: 'o/r', number: 362, links: LINKS, exec });
  const edit = calls.find(isEdit(362));
  const text = edit ? editedText(edit) : '';
  assert.deepEqual([text.includes('Existing text of the issue.'), text.includes('## Depends on\n- #328')], [true, true]);
});

test('#381 the returned body is always withIssueLinks(body, links)', async () => {
  const expected = sharedLinks().withIssueLinks('Intro.', LINKS);
  const native = await backlogLinks().writeIssueLinks({ platform: 'github', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: fakeCli().exec });
  const body = await backlogLinks().writeIssueLinks({ platform: 'github', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: fakeCli({ failApi: true }).exec });
  assert.deepEqual([native.body, body.body], [expected, expected]);
});

test('#381 GitLab: the issue links endpoint is used when it answers: method native', async () => {
  const cli = fakeCli();
  const got = await backlogLinks().writeIssueLinks({ platform: 'gitlab', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: cli.exec });
  assert.deepEqual([got.method, cli.calls.some((c) => c.cli === 'glab' && joined(c).includes('/links'))], ['native', true]);
});

test('#381 GitLab: when the links endpoint fails the issue body is updated: method body', async () => {
  const cli = fakeCli({ failApi: true });
  const got = await backlogLinks().writeIssueLinks({ platform: 'gitlab', repo: 'o/r', number: 362, body: 'Intro.', links: LINKS, exec: cli.exec });
  assert.deepEqual([got.method, cli.calls.filter((c) => c.cli === 'glab' && isEdit(362)(c)).length > 0], ['body', true]);
});

// sync read back: fake gh as issue-type-sync-277
const REPO = 'https://github.com/o/r';
const ghIssue = (number, body) => ({
  number, title: `Issue ${number}`, state: 'OPEN', labels: [], url: `${REPO}/issues/${number}`,
  author: { login: 'ana' }, assignees: [], body, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
});
function fakeGh(list) {
  return async (cli, args) => {
    if (args[0] === 'api' && args[1] === 'graphql') return JSON.stringify(list.map((i) => ({ number: i.number, authorAssociation: 'OWNER' })));
    return JSON.stringify(list);
  };
}

test('#381 a GitHub sync gives each issue its links from the body sections', async () => {
  const exec = fakeGh([ghIssue(362, 'Intro.\n\n## Depends on\n- #328\n\n## Blocks\n- #364'), ghIssue(363, 'No links. Related: #379')]);
  const got = await issues.fetchIssues({ platform: 'github', repo: REPO, exec });
  assert.deepEqual(got.map((i) => [i.number, i.links]), [[362, { dependsOn: [328], blocks: [364] }], [363, { dependsOn: [], blocks: [] }]]);
});

test('#381 an item copy of an issue (issueFields) keeps its links', () => {
  const copy = issues.issueFields({ number: 362, title: 'T', body: '', links: { dependsOn: [328], blocks: [364] } });
  assert.deepEqual(copy.links, { dependsOn: [328], blocks: [364] });
});
