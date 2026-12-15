import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { directionCrewSchema, directionJobSchema } from '../shared/direction-workflow'
import { directingRoles, directionPlanSchema } from '../shared/scene-direction'

test('direction API guards scope, source revisions and job versions before mutation', async (t) => {
  const keys = ['DATABASE_URL', 'BETTER_AUTH_SECRET'] as const
  const environment = keys.map((key) => [key, process.env[key]] as const)
  process.env.DATABASE_URL = 'postgres://fixture:fixture@127.0.0.1:1/fixture'
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  t.after(() => {
    for (const [key, value] of environment) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  const { auth } = await import('../api/_lib/better-auth')
  const { getDatabase } = await import('../api/_lib/db')
  const tables = await import('../api/_lib/schema')
  const { default: handler } = await import('../api/scene-direction')
  const scriptId = '11111111-1111-4111-8111-111111111111'
  const sceneId = '22222222-2222-4222-8222-222222222222'
  const jobId = '33333333-3333-4333-8333-333333333333'
  const now = new Date()
  t.mock.method(auth.api, 'getSession', async () => ({
    user: { id: 'owner', name: 'Fixture', email: 'fixture@example.invalid', emailVerified: true, image: null, createdAt: now, updatedAt: now },
    session: { id: 'fixture', userId: 'owner', token: 'fixture', createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + 60000) },
  }))
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Tests must not contact a database or AI provider.') })
  const project = {
    id: scriptId, title: 'Fixture', projectType: 'movie', aiVideo: true, workspaceId: 'workspace',
    workspaceUserId: 'owner', ownerUserId: 'owner', camera: 'Camera', lens: '35mm', pictureFormat: 'Widescreen (16:9)',
  }
  const scene = { id: sceneId, actId: 'act', title: 'Hall', action: 'The light goes out.', location: 'Hall', durationSeconds: 30, startSeconds: 0, props: [], camera: '' }
  const crew = directingRoles.map((role, index) => directionCrewSchema.parse({
    id: `00000000-0000-4000-8000-00000000000${index}`, name: role, role, instructions: '', preferences: {},
    skills: [{ id: `10000000-0000-4000-8000-00000000000${index}`, name: 'Skill', instructions: 'Be deliberate.' }],
  }))
  const plan = directionPlanSchema.parse({
    version: 1, tone: 'Tense', objective: 'Anticipation', viewpoint: 'The hall', rationale: 'Withhold.', notes: [],
    beats: [{ id: 'light', sourceIds: ['scene:action'], description: scene.action, essential: true, locked: false }],
    locations: [{ id: 'hall', name: 'Hall', center: [0, 0, 0], inferred: false }], blocking: [], props: [],
    shots: [{ id: 'hold', beatIds: ['light'], subjectId: 'hall', description: 'Hold.', purpose: 'Anticipation.', framing: 'wide', angle: 'eye', movement: 'static', duration: 8, lens: 24, locked: false }],
  })
  let fingerprint = ''
  let row: typeof tables.sceneDirectionJobs.$inferSelect | undefined
  let editsAllowed = true
  let writes = 0
  const db = getDatabase()
  t.mock.method(db, 'select', (selection?: object) => {
    let table: unknown
    const values = () => {
      if (table === tables.scripts) return [{ ...project, workspaceUserId: editsAllowed ? 'owner' : null }]
      if (table === tables.scenes) return selection && 'scene' in selection ? [{ scene, episodeId: null }] : [scene]
      if (table === tables.sceneDirectionJobs) return row ? [row] : []
      return []
    }
    const query = {
      from(value: unknown) { table = value; return query },
      leftJoin() { return query }, innerJoin() { return query }, where() { return query },
      orderBy() { return query }, async limit() { return values() },
      then(resolve: (value: object[]) => unknown) { return Promise.resolve(values()).then(resolve) },
    }
    return query
  })
  t.mock.method(db, 'update', () => { writes++; throw new Error('No rejected request may update persistence.') })
  t.mock.method(db, 'insert', () => {
    writes++
    return {
      values(value: object) {
        return { async returning() { return [{ ...row, ...value, id: '44444444-4444-4444-8444-444444444444', version: 1, error: '', updatedAt: now }] } }
      },
    }
  })
  const invoke = async (method: string, body?: unknown, episodeId?: string) => {
    let status = 200
    let result: unknown
    const req = Object.assign(new EventEmitter(), { method, body, query: { scriptId, sceneId, episodeId }, headers: {} }) as VercelRequest
    const res = Object.assign(new EventEmitter(), {
      status(value: number) { status = value; return this },
      json(value: unknown) { result = value; return this }, setHeader() { return this },
    }) as VercelResponse
    await handler(req, res)
    return { status, result }
  }
  await t.test('rejects unauthorized and non-AI projects and mismatched episodes without writes', async () => {
    editsAllowed = false
    assert.equal((await invoke('GET')).status, 403)
    editsAllowed = true
    project.aiVideo = false
    assert.equal((await invoke('GET')).status, 403)
    project.aiVideo = true
    assert.equal((await invoke('GET', undefined, jobId)).status, 404)
    assert.equal(writes, 0)
  })
  await t.test('loads an authoritative snapshot, not client screenplay text', async () => {
    const response = await invoke('GET')
    assert.equal(response.status, 200)
    const state = z.object({ fingerprint: z.string().length(64), source: z.object({ action: z.string() }) }).parse(response.result)
    fingerprint = state.fingerprint
    assert.equal(state.source.action, scene.action)
    row = {
      id: jobId, sceneId, userId: 'owner', sourceFingerprint: fingerprint, source: {
        id: sceneId, title: scene.title, location: scene.location, action: scene.action, duration: 30,
        cameraLabel: 'Camera', lensLabel: '35mm', focalLength: 35, aspect: 16 / 9, cast: [], props: [], dialogue: [],
      },
      crew, plan, work: plan, status: 'draft', stage: 4, attempts: 0, version: 3, error: '', createdAt: now, updatedAt: now,
    }
  })
  await t.test('blocks stale start, approval, resume and compilation without mutating the screenplay', async () => {
    const before = structuredClone(scene)
    assert.equal((await invoke('POST', { action: 'start', profileIds: crew.map((member) => member.id), fingerprint: '0'.repeat(64), expectedRevision: 0 })).status, 409)
    assert.equal((await invoke('POST', { action: 'approve', jobId, version: 2, plan, expectedRevision: 0 })).status, 409)
    assert.equal((await invoke('POST', { action: 'step', jobId, version: 2 })).status, 409)
    assert.equal((await invoke('POST', { action: 'compile', jobId })).status, 409)
    assert.deepEqual(scene, before)
    scene.action += ' A footstep echoes.'
    assert.equal((await invoke('POST', { action: 'approve', jobId, version: 3, plan, expectedRevision: 0 })).status, 409)
    assert.equal(writes, 0)
    scene.action = before.action
  })
  await t.test('forks an approved version into an independent draft without changing approval', async () => {
    assert.ok(row)
    row.status = 'approved'
    const response = await invoke('POST', { action: 'fork', jobId, version: 3 })
    assert.equal(response.status, 201)
    const result = z.object({ job: directionJobSchema }).parse(response.result)
    assert.equal(result.job.status, 'draft')
    assert.notEqual(result.job.id, row.id)
    assert.deepEqual(result.job.plan, row.plan)
    assert.equal(row.status, 'approved')
    assert.equal(writes, 1)
  })
  assert.equal(network.mock.callCount(), 0)
})
