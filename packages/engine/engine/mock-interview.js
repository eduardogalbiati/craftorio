// @ts-check
// The simulated provider's interview answers (#333), apart from providers.js (code-health.md, 'File size
// ratchet'), like mock-plan.js: write-doc's `interview` step restates the idea and asks six questions (its
// understanding differs on each visit, so an adjustment visibly rewrites it), and the first draft of an intent
// after the interview (its prompt: "went through a short interview") is an intent DocModel's lint accepts, its
// Open questions holding open decisions (**D<n>.**, **Recommended:**, - Alternatives:) the decision cards read.
// Applied by providers.js mockAnswer.

/** @type {Array<[string, string, string, string[], string]>} id, question, why, option labels (the first
 * recommended), the intent's section the answer goes to (the draft beside the interview) */
const QUESTIONS = [
  ['scope', 'Which runs go into the export?', 'The runs list already filters by project.', ['The selected project only', 'Every project'], 'affected'],
  ['format', 'Which columns does the file hold?', 'A run record has many fields; most are technical.', ['Title, status, cost and dates', 'Every field of the record'], 'outcome'],
  ['where', 'Where does the export start?', 'The runs screen has a toolbar with room for one more action.', ['A button in the runs toolbar', 'A menu item in Settings'], 'outcome'],
  ['period', 'Which period does it cover?', 'The runs index keeps every run since the workspace was created.', ['The filter shown on the screen', 'Always every run', 'The last 30 days'], 'constraints'],
  ['cost', 'How is the cost written?', 'Costs are stored in dollars with four decimals.', ['Dollars with two decimals', 'The raw value'], 'constraints'],
  ['name', 'How is the file named?', 'Other exports name their file after the screen and the day.', ['runs-<date>.csv', 'Ask every time'], 'outcome'],
];

const UNDERSTANDING = [
  'You want to export the runs as a CSV file, so they can be read in a spreadsheet. The runs screen stays as it is; only an export action is added (simulated).',
  'You want the finance team to export the runs of the selected project as a CSV file, to read them in a spreadsheet. The runs screen stays as it is; only an export action is added (simulated).',
];

// write-doc's interview: the understanding of this visit (the last one repeats) and the six questions
function mockInterview(visit) {
  const questions = QUESTIONS.map(([id, q, why, labels, section]) => ({
    id, q, why, section, options: labels.map((label, i) => ({ id: `${id}-${i + 1}`, label, recommended: i === 0 })),
  }));
  return { understanding: UNDERSTANDING[Math.min(Math.max(1, visit || 1), UNDERSTANDING.length) - 1], questions };
}

// write-doc's first draft of an intent after the interview: the item's title from its folder's name (the
// prompt does not carry it), the last questions left open as decisions with their recommendation. The
// interview's "Answer more questions" request on the edit gate (its prompt: "new interview answers into the
// draft", naming "the intent of `<item>`") gets the whole draft again, one question fewer left open (so the
// document changes)
function mockInterviewDraft(prompt) {
  const text = String(prompt ?? '');
  const m = /(?:first draft of )?the intent of `([^`]+)`/.exec(text);
  const more = /new interview answers into the draft/.test(text);
  if (!m || !(more || /went through a short interview/.test(text))) return null;
  const name = m[1].replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/-/g, ' ');
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  const date = new Date().toISOString().slice(0, 10);
  const left = QUESTIONS.slice(more ? 2 : 1, 3);
  const open = left.flatMap(([, q, , labels], i) => [`**D${i + 1}. ${q}**`, `**Recommended:** ${labels[0]}.`,
    '- Alternatives:', ...labels.slice(1).map((l) => `  - ${l}.`), '']);
  const aberto = left.flatMap(([, , , labels], i) => [`**D${i + 1}. Pergunta em aberto ${i + 1} (simulado).**`,
    `**Recomendado:** ${labels[0]}.`, '- Alternativas:', ...labels.slice(1).map((l) => `  - ${l}.`), '']);
  const doc = (link, head, sections) => ['---', `item: ${m[1]}`, 'stage: intent', 'status: draft', `date: ${date}`, link, '---', '',
    head, '', ...sections.flatMap(([heading, ...body]) => [`## ${heading}`, '', ...body, '']), ''].join('\n');
  return {
    source_text: doc('translation: intent.pt-BR.md', `# Intent: ${title}`, [
      ['Problem', 'The runs can only be read on the screen (simulated).'],
      ['Proposed outcome', 'The runs of the selected project export as a CSV file (simulated).'],
      ['Affected users and systems', 'The finance team; the runs screen (simulated).'],
      ['Constraints', 'No change to the run records (simulated).'],
      ['Open questions', '', ...open],
    ]),
    translation_text: doc('source: intent.md', `# Intenção: ${title}`, [
      ['Problema', 'As execuções só podem ser lidas na tela (simulado).'],
      ['Resultado proposto', 'As execuções do projeto selecionado são exportadas como CSV (simulado).'],
      ['Usuários e sistemas afetados', 'O time financeiro; a tela de execuções (simulado).'],
      ['Restrições', 'Nenhuma mudança nos registros das execuções (simulado).'],
      ['Perguntas em aberto', '', ...aberto],
    ]),
  };
}

// Overlays the interview answers on a schema's mock answer `out` (in place)
function applyMockInterview(out, prompt, visit) {
  if (!out || typeof out !== 'object') return;
  if ('understanding' in out && 'questions' in out) Object.assign(out, mockInterview(visit));
  if ('source_text' in out) Object.assign(out, mockInterviewDraft(prompt));
}

module.exports = {
  applyMockInterview,
  mockInterview,
  mockInterviewDraft,
};
