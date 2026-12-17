// #1048 filing a new issue from the Product Owner keeps its triage labels (complexity:n, impact:n, area:*): the ones
// the repository lacks are created first, with the look issues.js triageLabel gives them, and the issue carries them.
// A free label the repository lacks is still left out. Driven through productOwner.fileDraft with the platform's CLI
// faked at `exec`: like gh, the fake refuses an issue with a label the repository does not have. No platform is called.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { triageLabel } = require('../../domains/backlog/issues');
const productOwner = require('../../domains/po/product-owner');

const P = 'demo';
const REPO = 'https://github.com/example/repo';
const TRIAGE = ['complexity:2', 'impact:3', 'area:engine'];
const AT = '2026-12-17T10:00:00.000Z';

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-triage-1048-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

// the values of each `flag` in a command's arguments
const valuesOf = (args, flag) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));

// a GitHub repository that remembers its labels and the issues filed in it
function fakeGitHub(labels) {
  const repo = { labels: [...labels], created: [], issues: [] };
  const exec = async (cli, args) => {
    const call = `${args[0]} ${args[1]}`;
    if (call === 'label list') return JSON.stringify(repo.labels.map((name) => ({ name })));
    if (call === 'label create') {
      repo.created.push({ name: args[2], color: valuesOf(args, '--color')[0], description: valuesOf(args, '--description')[0] });
      repo.labels.push(args[2]);
      return '';
    }
    if (call === 'issue create') {
      const wanted = valuesOf(args, '--label');
      const missing = wanted.find((name) => !repo.labels.includes(name));
      if (missing) throw new Error(`could not add label: '${missing}' not found`);
      repo.issues.push({ number: 42, title: valuesOf(args, '--title')[0], labels: wanted });
      return `${REPO}/issues/42\n`;
    }
    if (call === 'issue view') {
      const issue = repo.issues.find((i) => String(i.number) === args[2]);
      return JSON.stringify({ ...issue, state: 'OPEN', url: `${REPO}/issues/42`, body: '', author: null, assignees: [], labels: issue.labels.map((name) => ({ name })), createdAt: AT, updatedAt: AT });
    }
    return '';
  };
  return { repo, exec };
}

// files a draft that carries `labels` as a new issue
async function file(t, { exec, labels }) {
  const dir = tmp(t);
  const draft = { title: 'Export the notes', body: 'The owner exports every note.', labels, related: [] };
  const message = { ts: AT, role: 'po', mode: 'issue', thread: 'po-demo-1', text: 'Here it is.', issue: { draft } };
  fs.writeFileSync(path.join(dir, `${P}.po.jsonl`), `${JSON.stringify(message)}\n`);
  return productOwner.fileDraft({ backlogDir: dir, projectId: P, runsDir: path.join(dir, 'runs'), at: AT, action: 'create', platform: 'github', repo: REPO, exec });
}

test('#1048 GitHub, a repository with no triage labels: each one is created with its look and the issue carries it, a free label is left out', async (t) => {
  const { repo, exec } = fakeGitHub(['enhancement']);
  const { filed, skippedLabels } = await file(t, { exec, labels: ['enhancement', 'customer-x', ...TRIAGE] });
  assert.deepEqual({ onIssue: repo.issues.map((i) => i.labels), created: repo.created, filed: filed.labels, skippedLabels }, {
    onIssue: [['enhancement', ...TRIAGE]],
    created: TRIAGE.map(triageLabel),
    filed: ['enhancement', ...TRIAGE],
    skippedLabels: ['customer-x'],
  });
});
