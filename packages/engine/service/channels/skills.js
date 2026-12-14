// Skills screen: the workspace's skills (<workspace>/skills/<id>/SKILL.md).

const path = require('path');
const learnings = require('../../domains/agents/learnings-inbox');
const skills = require('../../domains/agents/skills');
const {
  requireId,
  requireObject,
  requireText,
} = require('../common');
const {
  ANY,
  args,
  BOOL,
  listOf,
  OBJECT,
  shape,
  SKILL_ID,
  STRING,
  text,
} = require('../schemas');

// a path given for a skill is reduced to its folder's name; '', '.' or '..' (the skills folder
// itself, or above it) is refused
const skillName = (id) => requireId(path.basename(requireText(id, 'skill id', 200)), 'skill id');

// a skill's fields ({ name, description, body, ... }), checked by packages/engine/domains/agents/skills.js
const SKILL_DATA = OBJECT;
const LEARNING_ID = args({ id: text(64) }, ['id']);
const LEARNING = shape({
  id: STRING,
  file: STRING,
  diff: STRING,
  evidence: shape({ runId: STRING, lines: listOf(STRING) }, ['runId', 'lines']),
  trigger: shape({ kind: STRING, workflow: STRING, step: STRING, runId: STRING, focus: STRING }),
  // #785: partial, the analysis (`text`) of a retrospective cut twice by the output limit
  state: { type: 'string', enum: ['proposed', 'applied', 'dismissed', 'partial'] },
  text: STRING,
  stale: BOOL,
  // #785: base, the hash of the file the diff was filed for; invalid, a diff that never applied to it (not stale)
  base: STRING,
  invalid: BOOL,
  weakensChecks: BOOL,
  appliedBy: STRING,
  appliedAt: STRING,
}, ['id', 'file', 'diff', 'evidence', 'trigger', 'state', 'weakensChecks']);

module.exports = (ctx) => [
  { channel: 'skills:learnings', method: 'listLearnings', schema: { result: listOf(LEARNING) }, fn: () => learnings.listLearnings(ctx.ws.root) },
  { channel: 'skills:applyLearning', method: 'applyLearning', params: ['id'], schema: { params: LEARNING_ID, result: LEARNING }, fn: ({ id }) => learnings.applyLearning(ctx.ws.root, requireId(id, 'learning id')) },
  { channel: 'skills:dismissLearning', method: 'dismissLearning', params: ['id'], schema: { params: LEARNING_ID, result: LEARNING }, fn: ({ id }) => learnings.dismissLearning(ctx.ws.root, requireId(id, 'learning id')) },
  { channel: 'skills:list', method: 'listSkills', schema: { result: listOf(OBJECT) }, fn: () => skills.listSkills(ctx.ws.skills) },
  { channel: 'skills:create', method: 'createSkill', params: 'data', schema: { params: SKILL_DATA, result: OBJECT }, fn: (data) => skills.createSkill(ctx.ws.skills, requireObject(data, 'skill')) },
  { channel: 'skills:save', method: 'saveSkill', params: ['id', 'data'], schema: { params: args({ id: SKILL_ID, data: SKILL_DATA }, ['id']), result: OBJECT }, fn: ({ id, data }) => skills.saveSkill(ctx.ws.skills, requireId(id, 'skill id'), requireObject(data, 'skill')) },
  // Moves to the trash (recoverable), does not delete permanently. id: the skill's id or its folder's
  // path (reduced to its name); the result is the host's trashItem's.
  { channel: 'skills:remove', method: 'removeSkill', params: 'id', schema: { params: text(200), result: ANY }, fn: (id) => ctx.host.trashItem(path.join(ctx.ws.skills, skillName(id))) },
];
