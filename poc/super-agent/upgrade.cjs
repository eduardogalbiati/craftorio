// Opt-in adapter for the Super Agent pilot. Preserve the host's provider, retries and approval routes.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const history = [
  'Use the available delivery history below. Do not assume you remember an earlier session.',
  'Distinguish engine checks, tool output and developer reports. Report unknowns explicitly.',
  'A tool marker is not proof of final success. Never claim a skill was used from its listing alone.',
  '{{ steps.develop | delivery_history(trail) }}',
].join('\n');

function upgrade(source) {
  const wf = structuredClone(source);
  const steps = Object.fromEntries(wf.steps.map(step => [step.id, step]));
  const dev = steps.develop;
  if (!dev || dev.agent !== 'super_agent' || wf.agents.super_agent.session !== 'ephemeral') {
    throw Error('Expected the ephemeral Super Agent pilot');
  }
  wf.agents.super_agent.system_prompt = fs.readFileSync(path.join(__dirname, 'PROMPT.md'), 'utf8');
  if (!dev.prompt.includes('vars.last_note')) throw Error('Unexpected developer prompt');
  dev.prompt = dev.prompt.replaceAll('{{ vars.last_note }}', '{{ steps.develop | last_delivery }}')
    .replaceAll('vars.last_note', 'steps.develop.output');
  // Theme limits count only intentional splits. Return visits use the immediately preceding output.
  for (const step of [dev, steps.ci]) {
    for (const t of step.transitions) {
      if (!t.set) continue;
      delete t.set.last_note;
      delete t.set.notes;
    }
  }
  for (const id of ['retrospective', 'ci_failed', 'retrospective_stopped']) {
    const step = steps[id];
    if (step?.agent !== 'super_agent' || !step.prompt.includes('vars.notes')) {
      throw Error('Missing pilot handoff in ' + id);
    }
    step.prompt = step.prompt
      .replace(/^(?:Developer summary|Last handoff):.*\n/gm, '')
      .replace(/^## Your handoff notes[^\n]*\n.*vars\.notes.*$/m, history);
    if (step.prompt.includes('vars.notes') || !step.prompt.includes('| delivery_history')) {
      throw Error('Unexpected handoff template in ' + id);
    }
  }
  return wf;
}

module.exports = { upgrade };

if (require.main === module) {
  const wf = yaml.load(fs.readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(yaml.dump(upgrade(wf), { lineWidth: -1, noRefs: true }));
}
