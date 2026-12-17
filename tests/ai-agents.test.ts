import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aiAgentConfigSchema,
  aiAgentPlaygroundSchema,
  projectAiAgentsSchema,
  aiSkillConfigSchema,
  selectAgentSkills,
} from '../shared/ai-agents.js'

test('agent configuration fills in optional visual preferences', () => {
  const parsed = aiAgentConfigSchema.parse({ name: 'Camera', role: 'Cinematographer' })

  assert.deepEqual(parsed.preferences, {
    cameraPosition: '',
    lens: '',
    framing: '',
    cameraMovement: '',
    lighting: '',
    composition: '',
  })
  assert.deepEqual(parsed.skills, [])
  assert.deepEqual(parsed.skillIds, [])
})

test('reusable skills require instructions and unique profile selections', () => {
  assert.equal(aiSkillConfigSchema.safeParse({ name: 'Lighting', role: 'Cinematographer', instructions: ' ' }).success, false)
  assert.equal(aiSkillConfigSchema.safeParse({
    name: 'Lighting', role: 'Cinematographer', instructions: 'Prefer motivated practical lights.',
  }).success, true)
  const skillId = 'c65c3812-08c4-4b79-bc3d-15dc23929b3f'
  assert.equal(aiAgentConfigSchema.safeParse({
    name: 'Naturalistic', role: 'Cinematographer', skillIds: [skillId, skillId],
  }).success, false)
})

test('skill resolution rejects inaccessible and wrong-role skills and preserves selection order', () => {
  const available = [
    { id: 'one', role: 'Cinematographer', instructions: 'Wide lens.' },
    { id: 'two', role: 'Cinematographer', instructions: 'Natural light.' },
    { id: 'three', role: 'Editor', instructions: 'Match cuts.' },
  ]
  assert.deepEqual(selectAgentSkills(' cinematographer ', ['two', 'one'], available), [available[1], available[0]])
  assert.throws(() => selectAgentSkills('Cinematographer', ['private'], available), /unavailable/)
  assert.throws(() => selectAgentSkills('Cinematographer', ['three'], available), /unavailable/)
})

test('playground request requires exactly one saved or unsaved agent', () => {
  const agentId = 'c65c3812-08c4-4b79-bc3d-15dc23929b3f'
  assert.equal(aiAgentPlaygroundSchema.safeParse({ agentId, prompt: 'Try a shot.' }).success, true)
  assert.equal(aiAgentPlaygroundSchema.safeParse({
    agent: { name: 'Camera', role: 'Cinematographer' },
    prompt: 'Try a shot.',
  }).success, true)
  assert.equal(aiAgentPlaygroundSchema.safeParse({ prompt: 'Try a shot.' }).success, false)
  assert.equal(aiAgentPlaygroundSchema.safeParse({
    agentId,
    agent: { name: 'Camera', role: 'Cinematographer' },
    prompt: 'Try a shot.',
  }).success, false)
})

test('project agent assignments reject duplicate agent ids', () => {
  const agentId = 'c65c3812-08c4-4b79-bc3d-15dc23929b3f'
  assert.equal(projectAiAgentsSchema.safeParse({ agentIds: [agentId] }).success, true)
  assert.equal(projectAiAgentsSchema.safeParse({ agentIds: [agentId, agentId] }).success, false)
})
