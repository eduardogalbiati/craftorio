// #616 acceptance tests (written before the code): the platform adapters' side of the run's evidence in the PR/MR
// body. Where the images live:
// - GitHub has no endpoint to attach an image to a PR: the images go to a branch of their own in the same repository,
//   never merged, and the body links them by commit (`evidenceImageUrl(t, { commit, file })`), a link that shows to
//   a signed-in person on a private repository too (never raw.githubusercontent.com, which needs a token there),
//   GitHub Enterprise included (its own host);
// - GitLab uploads each image to the project (`evidenceUploadCommand(t, { file })`, `glab api` POST
//   projects/<path>/uploads, the company's GitLab through --hostname) and links what the upload answered
//   (`parseEvidenceUpload(out, t)`, null for an answer without a link).
// t is the request's target, as requestBodySaveCommand's: { host, repo }.
const test = require('node:test');
const assert = require('node:assert/strict');

const github = () => require('../platforms/github');
const gitlab = () => require('../platforms/gitlab');

const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

test('#616 GitHub links an evidence image by its commit, in the repository, viewable on a private repository', () => {
  const url = github().evidenceImageUrl({ host: 'github.com', repo: 'acme/app' }, { commit: SHA, file: '7/settings-general.modified.png' });
  assert.equal(typeof url, 'string');
  assert.equal(url.startsWith('https://github.com/acme/app/'), true, url);
  assert.equal(url.includes(SHA), true, url);
  assert.equal(url.includes('7/settings-general.modified.png'), true, url);
  assert.equal(url.includes('raw.githubusercontent.com'), false, url);
});

test('#616 GitHub Enterprise links an evidence image on its own host', () => {
  const url = github().evidenceImageUrl({ host: 'ghe.acme.com', repo: 'team/app' }, { commit: SHA, file: '12/a.png' });
  assert.equal(url.startsWith('https://ghe.acme.com/team/app/'), true, url);
  assert.equal(url.includes(SHA), true, url);
});

test('#616 GitLab uploads an evidence image to the project with glab api', () => {
  const c = gitlab().evidenceUploadCommand({ host: 'gitlab.com', repo: 'acme/app' }, { file: '/run/evidence/x.modified.png' });
  assert.equal(c.cli, 'glab');
  assert.equal(c.args[0], 'api');
  assert.equal(c.args.includes(`projects/${encodeURIComponent('acme/app')}/uploads`), true, c.args.join(' '));
  assert.equal(c.args.some((a) => /POST/.test(a)), true, c.args.join(' '));
  assert.equal(c.args.some((a) => a.includes('/run/evidence/x.modified.png')), true, c.args.join(' '));
  assert.equal(c.args.includes('--hostname'), false, 'gitlab.com needs no host');
});

test('#616 a company GitLab uploads to its own host', () => {
  const c = gitlab().evidenceUploadCommand({ host: 'gitlab.acme.com', repo: 'team/app' }, { file: '/run/a.png' });
  const at = c.args.indexOf('--hostname');
  assert.notEqual(at, -1, c.args.join(' '));
  assert.equal(c.args[at + 1], 'gitlab.acme.com');
});

test('#616 GitLab reads the link of an uploaded image, and nothing from an answer without one', () => {
  const out = JSON.stringify({ alt: 'x', url: '/uploads/0a1b2c/x.modified.png', full_path: '/-/project/42/uploads/0a1b2c/x.modified.png', markdown: '![x](/uploads/0a1b2c/x.modified.png)' });
  const link = gitlab().parseEvidenceUpload(out, { host: 'gitlab.acme.com', repo: 'team/app' });
  assert.equal(typeof link, 'string');
  assert.equal(link.includes('uploads/0a1b2c/x.modified.png'), true, link);
  assert.equal(gitlab().parseEvidenceUpload('{}', { host: 'gitlab.com', repo: 'acme/app' }), null);
  assert.equal(gitlab().parseEvidenceUpload('not json', { host: 'gitlab.com', repo: 'acme/app' }), null);
});
