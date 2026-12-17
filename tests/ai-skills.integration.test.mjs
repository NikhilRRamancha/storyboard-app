import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import postgres from 'postgres'

test('crew skills remain owner-scoped, reusable and role-specific', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated migrated test database.',
}, async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  process.env.BETTER_AUTH_SECRET = 'test-secret-not-for-production-1234567890'
  const sql = postgres(process.env.TEST_DATABASE_URL, { max: 1 })
  const owner = `skill-owner-${randomUUID()}`
  const outsider = `skill-outsider-${randomUUID()}`
  const { auth } = await import('../api/_lib/better-auth.ts')
  const { getDatabase } = await import('../api/_lib/db.ts')
  const { resolveAgentSkills } = await import('../api/_lib/ai-skills.ts')
  const { default: skills } = await import('../api/ai-skills.ts')
  const { default: agents } = await import('../api/ai-agents.ts')
  const { default: playground } = await import('../api/ai-agent-playground.ts')
  const originalSession = auth.api.getSession

  async function call(handler, userId, method, body, query = {}) {
    auth.api.getSession = async () => userId ? { user: { id: userId } } : null
    const res = {
      code: 200, payload: undefined,
      status(code) { this.code = code; return this },
      json(payload) { this.payload = payload; return this },
      end() { return this },
      setHeader() {},
    }
    await handler({ headers: {}, method, body, query }, res)
    return res
  }

  try {
    for (const id of [owner, outsider]) {
      await sql`INSERT INTO users (id, name, email) VALUES (${id}, 'Test user', ${`${id}@example.invalid`})`
    }
    assert.equal((await call(skills, null, 'GET')).code, 401)
    const config = { name: 'Available light', role: 'Cinematographer', instructions: 'Prefer practical light.' }
    const created = await call(skills, owner, 'POST', config)
    assert.equal(created.code, 201)
    assert.equal('ownerUserId' in created.payload, false)
    const id = created.payload.id
    assert.deepEqual((await call(skills, outsider, 'GET')).payload, [])
    assert.equal((await call(skills, owner, 'GET')).payload[0].id, id)
    assert.equal((await call(skills, outsider, 'PUT', config, { id })).code, 404)
    assert.equal((await call(skills, owner, 'PUT', { ...config, role: 'Director' }, { id })).code, 400)

    const profile = { name: 'Naturalistic', role: 'Cinematographer', skillIds: [id] }
    assert.equal((await call(agents, outsider, 'POST', profile)).code, 400)
    assert.equal((await call(agents, owner, 'POST', { ...profile, role: 'Editor' })).code, 400)
    const saved = await call(agents, owner, 'POST', profile)
    assert.equal(saved.code, 201)
    assert.deepEqual(saved.payload.skillIds, [id])
    assert.equal((await call(agents, owner, 'POST', { ...profile, name: 'Second style' })).code, 201)
    assert.equal((await call(playground, outsider, 'POST', { agent: profile, prompt: 'Try a shot.' })).code, 400)
    assert.equal((await call(playground, outsider, 'POST', { agentId: saved.payload.id, prompt: 'Try a shot.' })).code, 404)

    const instructions = 'Use soft light from windows and practical fixtures.'
    assert.equal((await call(skills, owner, 'PUT', { ...config, instructions }, { id })).code, 200)
    assert.equal((await resolveAgentSkills(owner, profile.role, [id]))[0].instructions, instructions)
    const listed = await call(agents, owner, 'GET')
    assert.equal(listed.payload.length, 2)
    assert.ok(listed.payload.every((agent) => agent.skillIds[0] === id))
  } finally {
    auth.api.getSession = originalSession
    for (const id of [owner, outsider]) await sql`DELETE FROM users WHERE id = ${id}`
    await sql.end()
    await getDatabase().$client.end()
  }
})
