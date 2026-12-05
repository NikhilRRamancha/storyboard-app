import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import postgres from 'postgres'

test('call sheets enforce project membership, edit permission, scope and concurrent saves', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated migrated test database.',
}, async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  process.env.BETTER_AUTH_SECRET = 'test-secret-not-for-production-1234567890'
  const sql = postgres(process.env.TEST_DATABASE_URL, { max: 1 })
  const suffix = randomUUID()
  const owner = `test-owner-${suffix}`, member = `test-member-${suffix}`, outsider = `test-outsider-${suffix}`, manager = `test-manager-${suffix}`
  const { auth } = await import('../api/_lib/better-auth.ts')
  const { getDatabase } = await import('../api/_lib/db.ts')
  const { ensurePersonalWorkspace } = await import('../api/_lib/workspaces.ts')
  const { default: handler } = await import('../api/call-sheets.ts')
  const { emptyCallSheet } = await import('../shared/call-sheet.ts')
  const { permissionsForRole } = await import('../shared/production-permissions.ts')
  const originalSession = auth.api.getSession
  async function call(userId, method, query, body) {
    auth.api.getSession = async () => userId ? { user: { id: userId } } : null
    const res = { code: 200, payload: undefined, status(code) { this.code = code; return this }, json(payload) { this.payload = payload; return this }, end() { return this }, setHeader() {} }
    await handler({ headers: {}, method, query, body }, res)
    return res
  }
  try {
    for (const id of [owner, member, outsider, manager]) await sql`INSERT INTO users (id, name, email) VALUES (${id}, 'Test', ${`${id}@example.invalid`})`
    const workspace = await ensurePersonalWorkspace(owner)
    await sql`INSERT INTO workspace_members (workspace_id, user_id, is_admin) VALUES (${workspace.id}, ${member}, false), (${workspace.id}, ${manager}, true)`
    const [project] = await sql`INSERT INTO scripts (workspace_id, owner_user_id, title, project_type) VALUES (${workspace.id}, ${owner}, 'Project', 'drama') RETURNING id`
    const [other] = await sql`INSERT INTO scripts (workspace_id, owner_user_id, title) VALUES (${workspace.id}, ${owner}, 'Other') RETURNING id`
    const [aiProject] = await sql`INSERT INTO scripts (workspace_id, owner_user_id, title, project_type, ai_video) VALUES (${workspace.id}, ${owner}, 'AI project', 'drama', true) RETURNING id`
    const [aiEpisode] = await sql`INSERT INTO episodes (script_id, title, position) VALUES (${aiProject.id}, 'AI episode', 0) RETURNING id`
    const [episode] = await sql`INSERT INTO episodes (script_id, title, position) VALUES (${project.id}, 'Episode', 0) RETURNING id`
    const [nextEpisode] = await sql`INSERT INTO episodes (script_id, title, position) VALUES (${project.id}, 'Next episode', 1) RETURNING id`
    const [otherEpisode] = await sql`INSERT INTO episodes (script_id, title, position) VALUES (${other.id}, 'Other episode', 0) RETURNING id`
    const [act] = await sql`INSERT INTO acts (script_id, episode_id, title, position) VALUES (${project.id}, ${episode.id}, 'Act', 0) RETURNING id`
    const [scene] = await sql`INSERT INTO scenes (act_id, title, position) VALUES (${act.id}, 'Scene', 0) RETURNING id`
    const [nextAct] = await sql`INSERT INTO acts (script_id, episode_id, title, position) VALUES (${project.id}, ${nextEpisode.id}, 'Next act', 0) RETURNING id`
    const [nextScene] = await sql`INSERT INTO scenes (act_id, title, position) VALUES (${nextAct.id}, 'Next scene', 0) RETURNING id`
    const [otherAct] = await sql`INSERT INTO acts (script_id, title, position) VALUES (${other.id}, 'Other act', 0) RETURNING id`
    const [otherScene] = await sql`INSERT INTO scenes (act_id, title, position) VALUES (${otherAct.id}, 'Other scene', 0) RETURNING id`
    await sql`INSERT INTO project_members (script_id, user_id) VALUES (${project.id}, ${member})`
    await sql`INSERT INTO project_member_roles (script_id, user_id, role) VALUES (${project.id}, ${member}, 'viewer')`
    const scope = { scriptId: project.id }, episodeScope = { ...scope, episodeId: episode.id }
    assert.equal((await call(null, 'GET', scope)).code, 401)
    assert.equal((await call(outsider, 'GET', scope)).code, 404)
    assert.equal((await call(manager, 'GET', scope)).code, 404)
    assert.equal((await call(member, 'GET', { ...scope, episodeId: otherEpisode.id })).code, 404)
    const listing = await call(member, 'GET', episodeScope)
    assert.equal(listing.code, 200)
    assert.deepEqual(listing.payload.scenes.map((item) => item.id), [scene.id])
    const data = { ...emptyCallSheet(), shootDate: '2026-06-27', generalCallTime: '08:30', schedule: [{ sceneId: scene.id, startTime: '09:00', endTime: '10:00', description: 'First setup', location: 'Studio' }], people: [{ name: 'Crew member', department: 'Camera', callTime: '08:00' }] }
    for (const aiScope of [{ scriptId: aiProject.id }, { scriptId: aiProject.id, episodeId: aiEpisode.id }]) {
      assert.equal((await call(owner, 'GET', aiScope)).code, 404)
      assert.equal((await call(owner, 'PUT', aiScope, { revision: null, data })).code, 404)
    }
    assert.equal((await call(member, 'PUT', scope, { revision: null, data })).code, 404)
    assert.equal((await call(owner, 'PUT', scope, { revision: null, data: { ...data, schedule: [{ ...data.schedule[0], sceneId: otherScene.id }] } })).code, 400)
    assert.equal((await call(owner, 'PUT', episodeScope, { revision: null, data: { ...data, schedule: [{ ...data.schedule[0], sceneId: nextScene.id }] } })).code, 400)
    assert.equal((await call(owner, 'PUT', scope, { revision: null, data: { ...data, schedule: [...data.schedule, ...data.schedule] } })).code, 400)
    const created = await call(owner, 'PUT', episodeScope, { revision: null, data })
    assert.equal(created.code, 200)
    assert.equal(created.payload.sheet.revision, 1)
    assert.equal((await call(member, 'GET', episodeScope)).payload.sheet.data.schedule[0].sceneId, scene.id)
    assert.equal((await call(owner, 'PUT', episodeScope, { revision: null, data })).code, 409)
    assert.equal((await call(owner, 'GET', scope)).payload.sheet, null)
    assert.deepEqual((await call(owner, 'GET', scope)).payload.scenes.map((item) => item.id), [scene.id, nextScene.id])
    const permissions = { ...permissionsForRole('viewer'), editCallSheet: true }
    await sql`INSERT INTO workspace_role_permissions (workspace_id, role, permissions) VALUES (${workspace.id}, 'viewer', ${sql.json(permissions)})`
    const saved = await call(member, 'PUT', episodeScope, { revision: 1, data: { ...data, productionNotes: 'Updated' } })
    assert.equal(saved.code, 200)
    assert.equal(saved.payload.sheet.revision, 2)
    assert.equal((await call(owner, 'PUT', episodeScope, { revision: 1, data })).code, 409)
    await sql`UPDATE workspace_role_permissions SET permissions = ${sql.json(permissionsForRole('viewer'))} WHERE workspace_id = ${workspace.id} AND role = 'viewer'`
    assert.equal((await call(member, 'PUT', episodeScope, { revision: 2, data })).code, 404)
  } finally {
    auth.api.getSession = originalSession
    for (const id of [owner, member, outsider, manager]) await sql`DELETE FROM workspaces WHERE created_by_user_id = ${id}`
    for (const id of [owner, member, outsider, manager]) await sql`DELETE FROM users WHERE id = ${id}`
    await sql.end()
    await getDatabase().$client.end()
  }
})
