// @ts-check
// #841 Decide when the PO must refresh an issue and validate the replacement technical section.
'use strict';
const { expectedEntries, present } = require('../../engine/expected-files');
const { parseIssueLinks } = require('@craftorio/shared/issue-links');
const IssueModel = require('@craftorio/shared/issue-model');
const TimeZone = require('../analytics/time-zone');
const { taskProgress } = require('../backlog/issues');
const MARK = 'refine-on-pull';
const STAMP = /^Refined against the code on (\d{4}-\d\d-\d\d) \((.+) ([a-f0-9]{7,64})\)\.?\s*$/im;
// #940: new issues use "Technical part" / "Parte técnica"; the other headings are the ones older issues have
const TECH = /^(?:#{1,3}\s+|\*\*)(?:technical part|technical details|technical notes|parte técnica|implementação técnica|notas técnicas|expected files|arquivos esperados)(?:\*\*)?\s*$/im;
const LINKS = /^(?:## (?:Assumptions|Suposições|Depends on|Blocks|Owner decisions|Decisões)|Related:)\s*/im;
const DECISION = /^(?:[-*] )?\*\*(?:Decision|Decisão|Owner decision)\b/im;
// #891: the day is the owner's (settings.timeZone), UTC with no zone; the sha says how fresh the issue is
const stampLine = (base, sha, timeZone) => 'Refined against the code on ' + TimeZone.dayKey(Date.now(), timeZone || 'UTC') + ' (' + base + ' ' + sha + ')';
const marked = issue => (issue.labels || []).some(l => (l.name || l) === MARK);
const removed = body => body.replace(STAMP, '').replace(/^Technical part provisional:.*(?:\r?\n)*/gmi, '');
/** @param {{issue:any, tree:Set<string>, sha?:string, dependencies?:Array<{number:number, mergedAt:string, afterStamp?:boolean}>}} options */
function reasonFor({issue, tree, sha, dependencies = []}) {
  if (marked(issue)) return MARK;
  const stamp = STAMP.exec(issue.body || '');
  if (!stamp) return '';
  const newer = !sha?.startsWith(stamp[3]) && dependencies.find(d => d.afterStamp ?? (Date.parse(d.mergedAt) > Date.parse(stamp[1])));
  if (newer) return 'dependency #' + newer.number;
  const missing = expectedEntries(issue.body).find(e => !e.isNew && !present(e.path, tree));
  return missing ? 'missing ' + missing.path : '';
}

function combine({issue, tree, base, sha, decision, timeZone}, technical) {
  const clean = removed(issue.body);
  const start = clean.search(TECH);
  if (start < 0) throw Error('No safe boundary between product and technical text.');
  const offset = clean.slice(start).search(LINKS);
  const links = offset < 0 ? -1 : start + offset;
  if (DECISION.test(clean.slice(start, links < 0 ? undefined : links))) {
    throw Error('The technical section contains a protected owner decision.');
  }
  const updated = String(technical || '').trim();
  if (updated.search(TECH) !== 0 || LINKS.test(updated) || STAMP.test(updated) || !/^- \[ \]/m.test(updated)) {
    throw Error('Expected technical instructions and verifiable tasks without new dependencies.');
  }
  const entries = expectedEntries(updated);
  if (!entries.length || entries.some(e => e.isNew ? present(e.path, tree) : !present(e.path, tree))) throw Error('Check the expected files on the base.');
  const tail = links > start ? clean.slice(links).trimEnd() : '';
  const choice = decision ? ['**Owner decision**', decision.question, decision.answer]
    .map(line => line.replace(/\r?\n/g, '\n> ')).join('\n> ') : '';
  const body = [clean.slice(0,start).trimEnd(),choice,updated,tail,stampLine(base,sha,timeZone)].filter(Boolean).join('\n\n');
  const labels = (issue.labels || []).filter(l => (l.name || l) !== MARK);
  return {...issue,body,labels,links:parseIssueLinks(body),tasks:taskProgress(body)};
}

async function refreshIssue(options) {
  const {issue, ask} = options;
  const reason = reasonFor(options);
  if (!reason) return {state:'fresh',issue};
  try {
    const answer = await ask({...options,reason});
    if (answer?.question && answer.recommendation) {
      return {state:'question',issue,question:answer.question,recommendation:answer.recommendation};
    }
    if (!answer?.technical || answer.question) throw Error('The Product Owner returned no usable proposal.');
    return {state:'updated',issue:combine(options,answer.technical)};
  } catch (e) {
    return {state:'failed',issue,error:e.message};
  }
}

const ISSUE_AGENT = IssueModel.DEFAULT;

// Preserve the base that was actually inspected, including through filing-time link edits.
function stampDraft(draft, folder, mock = false, timeZone = null) {
  if (mock || !folder || !draft?.body) return;
  const {gitSync} = require('../../engine/engine-git');
  try {
    const sha = gitSync(folder,['rev-parse','--verify','HEAD'],{timeout:5000}).trim();
    const base = gitSync(folder,['rev-parse','--abbrev-ref','HEAD'],{timeout:5000}).trim();
    if (base && /^[a-f0-9]{40,64}$/.test(sha)) {
      draft.body = draft.body.replace(STAMP,'').trimEnd() + '\n\n' + stampLine(base,sha,timeZone);
    }
  } catch { /* No revision exists for a project outside Git. */ }
}
function stampSpec(spec, folder, mock, timeZone) {
  for (const draft of spec?.issues || []) stampDraft(draft, folder, mock, timeZone);
}
// #885: what writes an issue runs on the configured model (agent.issueModel: the project's, else the workspace
// agent's, joined by service/channels/product-owner.js agentOptions), else ISSUE_AGENT; the rest on the agent's.
function issueModel(issueMode, spec, agent) {
  return issueMode || spec ? IssueModel.chosen(null, agent) : agent;
}
function stampLast(body) {
  const stamp = STAMP.exec(body);
  return stamp ? body.replace(STAMP,'').trimEnd() + '\n\n' + stamp[0].trim() : body;
}
module.exports = {
  ISSUE_AGENT,
  issueModel,
  marked,
  reasonFor,
  refreshIssue,
  STAMP,
  stampDraft,
  stampLast,
  stampSpec,
};
