import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import postgres from 'postgres'
import type { VercelRequest, VercelResponse } from '@vercel/node'

const databaseUrl = process.env.IMPORT_TEST_DATABASE_URL

test('import jobs are owner-scoped and can be retried or dismissed', { skip: !databaseUrl, timeout: 30000 }, async () => {
  assert.ok(databaseUrl)
  process.env.DATABASE_URL = databaseUrl
  process.env.BETTER_AUTH_SECRET = 'test-only-auth-secret-at-least-32-characters'
  const { auth } = await import('../api/_lib/better-auth')
  const { getDatabase } = await import('../api/_lib/db')
  const { default: handler } = await import('../api/import-jobs')
  const sql = postgres(databaseUrl)
  const ids: string[] = []
  async function signUp() {
    const response = await auth.api.signUpEmail({
      body: { name: 'Test user', email: `${randomUUID()}@example.test`, password: 'test-only-password-123' },
      asResponse: true,
    })
    assert.equal(response.status, 200)
    const payload = await response.json() as { user: { id: string } }
    ids.push(payload.user.id)
    return response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ')
  }
  async function call(cookie: string, method: string, body?: unknown, id?: string, completedOnly = false) {
    let status = 200
    let payload: unknown
    const response = {
      status(value: number) { status = value; return this },
      json(value: unknown) { payload = value; return this },
      end() { return this },
      setHeader() { return this },
    }
    await handler({ method, headers: { cookie }, query: id ? { id, ...(completedOnly ? { completedOnly: 'true' } : {}) } : {}, body } as VercelRequest, response as unknown as VercelResponse)
    return { status, payload }
  }
  try {
    const owner = await signUp()
    const other = await signUp()
    const created = await call(owner, 'POST', {
      projectTitle: 'Test project', projectType: 'movie', sourceText: 'INT. LAB - DAY\n\nMara waits.',
    })
    assert.equal(created.status, 201)
    const job = created.payload as { id: string }
    const list = await call(owner, 'GET')
    assert.equal(list.status, 200)
    assert.equal((list.payload as object[]).length, 1)
    assert.equal('sourceText' in (list.payload as object[])[0], false)
    assert.deepEqual((await call(other, 'GET')).payload, [])
    assert.equal((await call(other, 'DELETE', undefined, job.id)).status, 404)
    assert.equal((await call(other, 'PATCH', {}, job.id)).status, 404)
    await sql`update script_import_jobs set status = 'failed' where id = ${job.id}`
    assert.equal((await call(owner, 'PATCH', { withoutAi: true }, job.id)).status, 200)
    const [retried] = await sql`select status, use_ai from script_import_jobs where id = ${job.id}`
    assert.equal(retried.status, 'queued')
    assert.equal(retried.use_ai, false)
    assert.equal((await call(owner, 'DELETE', undefined, job.id, true)).status, 409)
    const [stillQueued] = await sql`select status from script_import_jobs where id = ${job.id}`
    assert.equal(stillQueued.status, 'queued')
    await sql`update script_import_jobs set status = 'completed' where id = ${job.id}`
    assert.equal((await call(other, 'DELETE', undefined, job.id, true)).status, 204)
    const [remaining] = await sql`select id from script_import_jobs where id = ${job.id}`
    assert.equal(remaining.id, job.id)
    assert.equal((await call(owner, 'DELETE', undefined, job.id, true)).status, 204)
    assert.equal((await sql`select id from script_import_jobs where id = ${job.id}`).length, 0)
    assert.equal((await call(owner, 'DELETE', undefined, job.id, true)).status, 204)
    assert.equal((await call(owner, 'POST', {
      projectTitle: 'Bad', projectType: 'movie', sourceText: 'No scene heading',
    })).status, 422)
    const dramaId = randomUUID()
    await sql`insert into scripts (id, owner_user_id, title, project_type) values (${dramaId}, ${ids[0]}, 'Drama', 'drama')`
    const episode = { targetScriptId: dramaId, projectTitle: 'Drama', projectType: 'drama', episodeSubtitle: 'Pilot', sourceText: 'INT. ROOM - DAY' }
    assert.equal((await call(other, 'POST', episode)).status, 404)
    assert.equal((await call(owner, 'POST', episode)).status, 201)
    const longScript = Array.from({ length: 201 }, (_, index) => `INT. ROOM ${index} - DAY\n\nMara waits.`).join('\n\n')
    assert.equal((await call(owner, 'POST', { projectTitle: 'Long', projectType: 'movie', sourceText: longScript })).status, 422)
    assert.equal((await call(owner, 'POST', { projectTitle: 'Long', projectType: 'movie', sourceText: longScript, useAi: false })).status, 201)
  } finally {
    if (ids.length > 0) await sql`delete from users where id in ${sql(ids)}`
    await sql.end()
    await getDatabase().$client.end()
  }
})
