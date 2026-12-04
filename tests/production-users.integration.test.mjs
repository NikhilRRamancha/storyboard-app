import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import postgres from 'postgres'

test('workspaces isolate users, invitations, project assignments and roles', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated migrated test database.',
}, async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  process.env.BETTER_AUTH_SECRET = 'test-secret-not-for-production-1234567890'
  const sql = postgres(process.env.TEST_DATABASE_URL, { max: 1 })
  const suffix = randomUUID()
  const owner = `test-owner-${suffix}`
  const member = `test-member-${suffix}`
  const outsider = `test-outsider-${suffix}`
  const manager = `test-manager-${suffix}`
  const email = (id) => `${id}@example.invalid`
  const { auth } = await import('../api/_lib/better-auth.ts')
  const { getDatabase } = await import('../api/_lib/db.ts')
  const { default: workspaces } = await import('../api/workspaces.ts')
  const { default: team } = await import('../api/workspace-team.ts')
  const { default: users } = await import('../api/production-users.ts')
  const { default: scripts } = await import('../api/scripts.ts')
  const { default: projectAccess } = await import('../api/project-access.ts')
  const { default: projectTeam } = await import('../api/project-team.ts')
  const { default: roles } = await import('../api/workspace-roles.ts')
  const { default: scriptDetail } = await import('../api/scripts/[scriptId].ts')
  const { default: characters } = await import('../api/characters.ts')
  const originalSession = auth.api.getSession

  async function call(handler, userId, method, query = {}, body = {}) {
    auth.api.getSession = async () => userId ? { user: { id: userId } } : null
    const res = {
      code: 200, payload: undefined,
      status(code) { this.code = code; return this },
      json(payload) { this.payload = payload; return this },
      end() { return this },
      setHeader() {},
    }
    await handler({ headers: {}, method, query, body }, res)
    return res
  }

  try {
    for (const id of [owner, member, outsider, manager]) {
      await sql`INSERT INTO users (id, name, email) VALUES (${id}, 'Test user', ${email(id)})`
    }
    const ownerList = await call(workspaces, owner, 'GET')
    const memberList = await call(workspaces, member, 'GET')
    const outsiderList = await call(workspaces, outsider, 'GET')
    const workspaceId = ownerList.payload.workspaces[0].id
    const memberWorkspaceId = memberList.payload.workspaces[0].id
    const outsiderWorkspaceId = outsiderList.payload.workspaces[0].id
    assert.notEqual(workspaceId, memberWorkspaceId)
    const create = (userId, id, title) => call(scripts, userId, 'POST', {}, { workspaceId: id, title })
    const project = await create(owner, workspaceId, 'Test project')
    const second = await create(owner, workspaceId, 'Second project')
    const other = await create(outsider, outsiderWorkspaceId, 'Other project')
    assert.equal(project.code, 201)
    assert.equal(other.code, 201)
    await sql`INSERT INTO workspace_members (workspace_id, user_id, is_admin) VALUES (${workspaceId}, ${manager}, true)`
    const managerAccess = await call(projectAccess, manager, 'GET', { scriptId: project.payload.id })
    assert.equal(managerAccess.payload.canManageProject, true)
    assert.equal(managerAccess.payload.permissions.viewWardrobe, false)
    assert.equal((await call(scriptDetail, manager, 'GET', { scriptId: project.payload.id })).code, 404)
    assert.equal((await call(projectTeam, manager, 'GET', { projectId: project.payload.id })).code, 200)
    await sql`UPDATE scripts SET logline = 'Private details' WHERE id = ${project.payload.id}`
    const scope = { workspaceId, page: '1', pageSize: '1' }
    assert.equal((await call(users, null, 'GET', scope)).code, 401)
    assert.equal((await call(users, outsider, 'GET', scope)).code, 403)
    assert.equal((await call(users, owner, 'GET', { ...scope, page: '0' })).code, 400)
    assert.equal((await call(users, owner, 'GET', scope)).payload.total, 1)
    assert.equal((await call(team, owner, 'POST', { workspaceId }, { email: email(member) })).code, 201)
    assert.equal((await call(team, owner, 'POST', { workspaceId }, { email: email(member) })).code, 409)
    assert.equal((await call(users, owner, 'GET', scope)).payload.total, 1)
    assert.equal((await call(workspaces, outsider, 'PATCH', {}, { workspaceId, action: 'accept' })).code, 404)
    assert.equal((await call(workspaces, member, 'GET')).payload.invitations.some((item) => item.id === workspaceId), true)
    assert.equal((await call(workspaces, member, 'PATCH', {}, { workspaceId, action: 'accept' })).code, 204)
    assert.equal((await call(users, owner, 'GET', scope)).payload.total, 1)
    assert.equal((await call(projectTeam, owner, 'PUT', { projectId: project.payload.id }, { userId: outsider, roles: ['viewer'] })).code, 404)
    assert.equal((await call(projectTeam, owner, 'GET', { projectId: other.payload.id })).code, 403)
    assert.equal((await call(projectTeam, member, 'PUT', { projectId: project.payload.id }, { userId: member, roles: ['project-admin'] })).code, 403)
    assert.equal((await call(projectTeam, owner, 'PUT', { projectId: project.payload.id }, { userId: member, roles: ['wardrobe', 'wardrobe'] })).code, 400)
    for (const id of [project.payload.id, second.payload.id]) {
      assert.equal((await call(projectTeam, owner, 'PUT', { projectId: id }, { userId: member, roles: ['wardrobe'] })).code, 204)
    }
    const first = await call(users, owner, 'GET', scope)
    const last = await call(users, owner, 'GET', { ...scope, page: '99' })
    assert.equal(first.payload.total, 2)
    assert.equal(last.payload.page, 2)
    assert.notEqual(first.payload.items[0].id, last.payload.items[0].id)
    assert.equal((await call(users, owner, 'PATCH', { workspaceId }, { userId: member, role: 'wardrobe', overrides: {} })).code, 400)
    assert.equal((await call(users, owner, 'PATCH', { workspaceId }, { userId: owner, isAdmin: false })).code, 400)
    const access = await call(projectAccess, member, 'GET', { scriptId: project.payload.id })
    assert.equal(access.payload.permissions.editWardrobe, true)
    assert.equal(access.payload.permissions.viewScript, true)
    assert.equal((await call(projectTeam, member, 'GET', { projectId: project.payload.id })).code, 403)
    assert.equal((await call(projectTeam, owner, 'PUT', { projectId: second.payload.id }, { userId: member, roles: ['script-writer', 'project-admin'] })).code, 204)
    const secondAccess = await call(projectAccess, member, 'GET', { scriptId: second.payload.id })
    assert.equal(secondAccess.payload.permissions.editScript, true)
    assert.equal(secondAccess.payload.canManageProject, true)
    assert.equal((await call(projectTeam, member, 'GET', { projectId: second.payload.id })).code, 200)
    assert.equal((await call(roles, member, 'GET', { workspaceId })).code, 403)
    const definitions = await call(roles, owner, 'GET', { workspaceId })
    assert.equal((await call(roles, member, 'POST', { workspaceId }, { name: 'Lighting' })).code, 403)
    assert.equal((await call(roles, owner, 'POST', { workspaceId }, { name: 'Viewer' })).code, 409)
    const custom = await call(roles, owner, 'POST', { workspaceId }, { name: 'Lighting' })
    assert.equal(custom.code, 201)
    assert.equal((await call(roles, owner, 'POST', { workspaceId }, { name: 'lighting' })).code, 409)
    assert.equal((await call(projectTeam, owner, 'GET', { projectId: project.payload.id })).payload.roles.find((item) => item.role === custom.payload.role).name, 'Lighting')
    assert.equal((await call(projectTeam, outsider, 'PUT', { projectId: other.payload.id }, { userId: outsider, roles: [custom.payload.role] })).code, 400)
    assert.equal((await call(projectTeam, owner, 'PUT', { projectId: project.payload.id }, { userId: member, roles: [custom.payload.role] })).code, 204)
    const customPermissions = { ...custom.payload.permissions, viewScript: false, viewCharacters: false, viewWardrobe: false, editWardrobe: true }
    assert.equal((await call(roles, owner, 'PUT', { workspaceId }, { role: custom.payload.role, permissions: customPermissions })).code, 204)
    const customAccess = await call(projectAccess, member, 'GET', { scriptId: project.payload.id })
    assert.equal(customAccess.payload.permissions.viewScript, true)
    assert.equal(customAccess.payload.permissions.viewCharacters, true)
    assert.equal(customAccess.payload.permissions.viewWardrobe, true)
    assert.equal(customAccess.payload.permissions.editWardrobe, true)
    assert.equal((await call(scriptDetail, member, 'GET', { scriptId: project.payload.id })).payload.logline, 'Private details')
    assert.equal((await call(scriptDetail, outsider, 'GET', { scriptId: project.payload.id })).code, 404)
    assert.equal((await call(scriptDetail, member, 'PATCH', { scriptId: project.payload.id }, { title: 'Denied' })).code, 404)
    assert.equal((await call(characters, member, 'GET', { scriptId: project.payload.id })).code, 200)
    assert.equal((await call(characters, outsider, 'GET', { scriptId: project.payload.id })).code, 404)
    assert.equal((await call(characters, member, 'GET', { scriptId: project.payload.id, episodeId: randomUUID() })).code, 404)
    assert.equal((await call(projectTeam, owner, 'PUT', { projectId: project.payload.id }, { userId: member, roles: ['wardrobe'] })).code, 204)
    const wardrobePermissions = definitions.payload.find((item) => item.role === 'wardrobe').permissions
    wardrobePermissions.editWardrobe = false
    assert.equal((await call(roles, owner, 'PUT', { workspaceId }, { role: 'wardrobe', permissions: wardrobePermissions })).code, 204)
    assert.equal((await call(projectAccess, member, 'GET', { scriptId: project.payload.id })).payload.permissions.editWardrobe, false)
    assert.equal((await call(roles, member, 'PUT', { workspaceId }, { role: 'wardrobe', permissions: wardrobePermissions })).code, 403)
    assert.equal((await call(users, owner, 'PATCH', { workspaceId }, { userId: member, isAdmin: true })).code, 204)
    assert.equal((await call(roles, member, 'GET', { workspaceId })).code, 200)
    assert.equal((await call(users, owner, 'PATCH', { workspaceId }, { userId: member, isAdmin: false })).code, 204)
    assert.equal((await call(users, member, 'GET', { workspaceId: memberWorkspaceId })).payload.length, 0)
    const shared = await call(scripts, member, 'GET', { workspaceId })
    assert.equal(shared.payload.length, 2)
    assert.equal(shared.payload[0].isOwner, false)
    assert.equal(shared.payload.find((item) => item.id === project.payload.id).logline, 'Private details')
    assert.equal((await call(scripts, outsider, 'GET', { workspaceId })).code, 403)
    assert.equal((await call(projectTeam, owner, 'DELETE', { projectId: project.payload.id }, { userId: member })).code, 204)
    assert.equal((await call(projectAccess, member, 'GET', { scriptId: project.payload.id })).code, 404)
    assert.equal((await call(users, owner, 'GET', scope)).payload.total, 2)
    assert.equal((await call(projectTeam, owner, 'DELETE', { projectId: second.payload.id }, { userId: member })).code, 204)
    assert.equal((await call(users, owner, 'GET', scope)).payload.total, 1)
  } finally {
    auth.api.getSession = originalSession
    for (const id of [owner, member, outsider, manager]) await sql`DELETE FROM workspaces WHERE created_by_user_id = ${id}`
    for (const id of [owner, member, outsider, manager]) await sql`DELETE FROM users WHERE id = ${id}`
    await sql.end()
    await getDatabase().$client.end()
  }
})
