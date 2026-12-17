import assert from 'node:assert/strict'
import test from 'node:test'
import { aiSkillConfigSchema } from '../shared/ai-agents.js'
import { directingSkillTemplates } from '../shared/direction-skills.js'

test('directing starter templates use the matching crew roles and valid skill schema', () => {
  const expectedRoles = ['Director', 'Production designer', 'Cinematographer', 'Editor']

  assert.deepEqual(directingSkillTemplates.map((template) => template.role), expectedRoles)
  for (const template of directingSkillTemplates) {
    assert.equal(aiSkillConfigSchema.safeParse(template).success, true, template.role)
    assert.ok(template.name.length <= 100)
    assert.ok(template.role.length <= 80)
    assert.ok(template.description.length <= 1000)
    assert.ok(template.instructions.length <= 6000)
  }
})
