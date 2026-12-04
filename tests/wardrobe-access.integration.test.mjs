import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import postgres from 'postgres'

test('wardrobe access is scoped to project members and their permissions', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated migrated test database.',
}, async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  process.env.BETTER_AUTH_SECRET = 'test-secret-not-for-production-1234567890'
  const sql = postgres(process.env.TEST_DATABASE_URL, { max: 1 })
  const suffix = randomUUID()
  const owner = `test-owner-${suffix}`
  const member = `test-member-${suffix}`
  const outsider = `test-outsider-${suffix}`
  const { auth } = await import('../api/_lib/better-auth.ts')
  const { getDatabase } = await import('../api/_lib/db.ts')
  const { ensurePersonalWorkspace } = await import('../api/_lib/workspaces.ts')
  const { default: projectAccess } = await import('../api/project-access.ts')
  const { default: wardrobe } = await import('../api/wardrobe.ts')
  const { default: wardrobeOutfits } = await import('../api/wardrobe-outfits.ts')
  const { default: sceneWardrobe } = await import('../api/scene-wardrobe.ts')
  const { default: script } = await import('../api/scripts/[scriptId].ts')
  const originalSession = auth.api.getSession

  function response() {
    return {
      code: 200,
      payload: undefined,
      status(code) { this.code = code; return this },
      json(payload) { this.payload = payload; return this },
      end() { return this },
      setHeader() {},
    }
  }
  async function call(handler, userId, method, query, body) {
    auth.api.getSession = async () => userId ? { user: { id: userId } } : null
    const res = response()
    await handler({ headers: {}, method, query, body }, res)
    return res
  }

  try {
    for (const id of [owner, member, outsider]) {
      await sql`INSERT INTO users (id, name, email) VALUES (${id}, 'Test user', ${`${id}@example.invalid`})`
    }
    const workspace = await ensurePersonalWorkspace(owner)
    await sql`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (${workspace.id}, ${member}, 'wardrobe')`
    const [project] = await sql`INSERT INTO scripts (workspace_id, owner_user_id, title, logline) VALUES (${workspace.id}, ${owner}, 'Test project', 'Private script') RETURNING id`
    const [act] = await sql`INSERT INTO acts (script_id, title, position) VALUES (${project.id}, 'Act', 0) RETURNING id`
    const [scene] = await sql`INSERT INTO scenes (act_id, title, action, position) VALUES (${act.id}, 'Scene name', 'Private action', 0) RETURNING id`
    const [character] = await sql`INSERT INTO characters (script_id, name, description, position) VALUES (${project.id}, 'Character name', 'Private description', 0) RETURNING id`
    await sql`INSERT INTO project_members (script_id, user_id) VALUES (${project.id}, ${member})`
    await sql`INSERT INTO project_member_roles (script_id, user_id, role) VALUES (${project.id}, ${member}, 'wardrobe')`

    const memberAccess = await call(projectAccess, member, 'GET', { scriptId: project.id })
    assert.equal(memberAccess.code, 200)
    assert.equal(memberAccess.payload.permissions.viewWardrobe, true)
    assert.equal(memberAccess.payload.permissions.viewScript, true)
    assert.equal(memberAccess.payload.permissions.viewCharacters, true)
    assert.equal((await call(projectAccess, owner, 'GET', { scriptId: project.id })).payload.permissions.editScript, true)
    assert.equal((await call(projectAccess, outsider, 'GET', { scriptId: project.id })).code, 404)
    assert.equal((await call(projectAccess, null, 'GET', { scriptId: project.id })).code, 401)

    const created = await call(wardrobe, member, 'POST', {}, { scriptId: project.id, name: 'Jacket' })
    assert.equal(created.code, 201)
    const second = await call(wardrobe, member, 'POST', {}, { scriptId: project.id, name: 'Hat' })
    assert.equal(second.code, 201)
    const listing = await call(wardrobe, member, 'GET', { scriptId: project.id })
    assert.equal(listing.code, 200)
    assert.deepEqual(listing.payload.sceneReferences, [{ id: scene.id, name: 'Scene name' }])
    assert.deepEqual(listing.payload.characterReferences, [{ id: character.id, name: 'Character name' }])
    assert.equal(JSON.stringify(listing.payload).includes('Private action'), false)
    assert.equal(JSON.stringify(listing.payload).includes('Private description'), false)
    assert.equal((await call(script, member, 'GET', { scriptId: project.id })).code, 200)
    assert.equal((await call(wardrobe, outsider, 'GET', { scriptId: project.id })).code, 404)
    assert.equal((await call(sceneWardrobe, member, 'PUT', {
      sceneId: scene.id, characterId: character.id,
    }, { wardrobeIds: [created.payload.id] })).code, 200)
    const outfit = await call(wardrobeOutfits, member, 'POST', {}, {
      sceneId: scene.id, name: 'Costume', wardrobeIds: [created.payload.id, second.payload.id],
    })
    assert.equal(outfit.code, 201)
    assert.equal((await call(wardrobeOutfits, outsider, 'DELETE', { id: outfit.payload.id })).code, 404)

    await sql`INSERT INTO workspace_role_permissions (workspace_id, role, permissions) VALUES (${workspace.id}, 'wardrobe', '{"viewScript":false,"editScript":false,"viewCharacters":false,"editCharacters":false,"viewWardrobe":true,"editWardrobe":false,"manageTeam":false}'::jsonb)`
    assert.equal((await call(wardrobe, member, 'GET', { scriptId: project.id })).code, 200)
    assert.equal((await call(wardrobeOutfits, member, 'DELETE', { id: outfit.payload.id })).code, 404)
    assert.equal((await call(wardrobe, member, 'DELETE', { id: created.payload.id })).code, 404)
    await sql`UPDATE workspace_role_permissions SET permissions = '{"viewScript":false,"editScript":false,"viewCharacters":false,"editCharacters":false,"viewWardrobe":false,"editWardrobe":true,"manageTeam":false}'::jsonb WHERE workspace_id = ${workspace.id} AND role = 'wardrobe'`
    assert.equal((await call(wardrobe, member, 'GET', { scriptId: project.id })).code, 200)
    assert.equal((await call(wardrobe, member, 'POST', {}, { scriptId: project.id, name: 'Allowed' })).code, 201)
    assert.equal((await call(sceneWardrobe, member, 'PUT', {
      sceneId: scene.id, characterId: character.id,
    }, { wardrobeIds: [] })).code, 200)
  } finally {
    auth.api.getSession = originalSession
    for (const id of [owner, member, outsider]) await sql`DELETE FROM workspaces WHERE created_by_user_id = ${id}`
    for (const id of [owner, member, outsider]) await sql`DELETE FROM users WHERE id = ${id}`
    await sql.end()
    await getDatabase().$client.end()
  }
})
