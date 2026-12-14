// @ts-check
// Validates the plan-to-issues turn before any write and materializes bodies with real issue numbers.
const { withIssueLinks } = require('@craftorio/shared/issue-links');

const PHASES = ['base', 'behaviour', 'surfaces', 'integration', 'cleanup'];
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const lines = (value) => clean(value).replace(/\s+/g, ' ');
const unique = (items) => [...new Set(items)];
const list = (value) => Array.isArray(value) ? value : [];
const provisionalLabel = 'refine-on-pull';
const fileSection = /^## Expected files[ \t]*\r?$[\s\S]*?(?=^## |(?![\s\S]))/m;

function requirementsOf(spec) {
  const source = String(spec || '').split(/(?=^## )/m).find((part) => /^## (?:Requirements|Requisitos)\s*$/mi.test(part)) || '';
  return unique([...source.matchAll(/^(?:\s*[-*]\s+)?(?:\*\*)?\b(R\d+)\./gm)].map((match) => match[1]));
}

function normalizeDraft(value, { requirements, stamp, language }) {
  const fail = (reason) => { throw new Error(`Invalid plan-to-issues output: ${reason}`); };
  const stages = list(value?.stages);
  const positions = new Map();
  let lastPhase = -1;
  if (!stages.length || !stamp?.sha) fail('no stages or code revision');
  const cooked = stages.map((stage, at) => {
    const phase = PHASES.indexOf(stage?.phase);
    const name = lines(stage?.name);
    if (phase < 0 || phase < lastPhase || !name || !list(stage?.issues).length) fail('invalid or out-of-order stage');
    lastPhase = phase;
    const stageFiles = new Map();
    const issues = stage.issues.map((item) => {
      const key = clean(item?.key);
      const title = lines(item?.title).replace(/^(?:(?:plan|plano|intent|intenção|spec|especificação)\s*:\s*)+/i, '');
      const body = clean(item?.body).replace(/^Technical part provisional:.*\r?\n/im, '').replace(/^Refined against the code on .*$/gim, '').trim();
      const { complexity, impact } = item || {};
      if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(key) || positions.has(key)) fail('invalid or repeated issue key');
      if (!title || !body || !Number.isInteger(complexity) || complexity < 1 || complexity > 3 || !Number.isInteger(impact) || impact < 1 || impact > 5) fail(`invalid issue ${key}`);
      positions.set(key, at);
      const dependsOn = unique(list(item.depends_on).map(clean));
      const provisional = item.provisional && { dependency: clean(item.provisional.dependency), creates: lines(item.provisional.creates) };
      if (provisional && (!provisional.creates || !dependsOn.includes(provisional.dependency))) fail(`invalid provisional dependency for ${key}`);
      const assigned = unique(list(item.requirements).map(clean));
      if (assigned.some((id) => !requirements.includes(id) || !new RegExp(`\\b${id}\\b`).test(body))) fail(`invalid requirement coverage for ${key}`);
      const labels = unique(list(item.labels).map(clean).filter((label) => label && !/^(?:complexity:|impact:|refine-on-pull$|epic$)/i.test(label)));
      labels.push(`complexity:${complexity}`, `impact:${impact}`);
      if (provisional) labels.push(provisionalLabel);
      // A provisional draft can only name paths the turn identified as existing or certain to be created.
      const expected = unique(list(item.expected_files).filter((file) => file?.certainty === 'existing' || file?.certainty === 'certain')
        .map(({ path, certainty }) => {
          const name = clean(path).replace(/\\/g, '/');
          if (!name || /[\r\n`]|^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)/i.test(name)) fail(`invalid expected file for ${key}`);
          const previous = stageFiles.get(name);
          if (previous && previous !== key) fail(`shared file in parallel issues ${previous} and ${key}: ${name}`);
          stageFiles.set(name, key);
          return `- \`${name}\`${certainty === 'certain' ? ' (new)' : ''}`;
        }));
      const heading = `## Expected files\n\n${expected.join('\n')}\n\n`;
      if (!fileSection.test(body)) fail(`missing Expected files section for ${key}`);
      return { key, title, complexity, impact, body: body.replace(fileSection, () => heading).trim(), labels, requirements: assigned, dependsOn, provisional };
    });
    return { phase: stage.phase, name, issues };
  });
  for (const [at, stage] of cooked.entries()) {
    for (const issue of stage.issues) {
      if (issue.dependsOn.some((key) => !positions.has(key) || positions.get(key) >= at)) fail(`dependencies for ${issue.key} must be in earlier stages`);
    }
  }
  const questions = list(value.questions).map((item) => {
    const question = lines(item?.question);
    const assumption = lines(item?.recommendation);
    const issues = unique(list(item?.issues).map(clean));
    const alternatives = list(item?.alternatives).map(lines).filter(Boolean);
    if (!question || !assumption || !issues.length || issues.some((key) => !positions.has(key))) fail('invalid owner assumption');
    return { question, assumption, alternatives, issues };
  });
  return { stages: cooked, requirements, questions, stamp, language };
}

const footerOf = ({ stamp }) => `Refined against the code on ${stamp.date} (${stamp.base} ${stamp.sha})`;

function issueBody(draft, issue, numbers, blocks = []) {
  const reference = (key) => numbers[key].number;
  const assumptions = draft.questions.filter((item) => item.issues.includes(issue.key));
  const assumptionsHeading = draft.language === 'pt-BR' ? 'Suposições' : 'Assumptions';
  const assumptionsText = assumptions.length ? `\n\n## ${assumptionsHeading}\n\n${assumptions.map(({ question, assumption }) => `- **${question}** ${assumption}`).join('\n')}` : '';
  const note = issue.provisional ? `Technical part provisional: refine when #${reference(issue.provisional.dependency)} lands (it creates ${issue.provisional.creates}).\n\n` : '';
  return withIssueLinks(`${note}${issue.body}${assumptionsText}`, { dependsOn: issue.dependsOn.map(reference), blocks });
}

module.exports = {
  footerOf,
  issueBody,
  normalizeDraft,
  requirementsOf,
};
