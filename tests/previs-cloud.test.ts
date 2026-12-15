import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { PreviewStore, getPreviewStore, previewObjectPrefix, PreviewStorageError } from '../api/_lib/previs-storage'
import { createPrevisDocument, previsMessageSchema, splitPrevisShot, type PrevisScene, type SavedPrevis } from '../shared/previs'
import { builtInPrevisShapes } from '../shared/previs-shapes'
import { chooseMp4MimeType, recordingDimensions } from '../microfrontends/scene-preview/src/record-camera'

const scene: PrevisScene = {
  id: 'scene', title: 'Arrival', location: 'Studio', action: 'Alex walks to the chair.', duration: 60,
  cameraLabel: '', lensLabel: '', focalLength: 35, aspect: 16 / 9, cast: [{ id: 'alex', name: 'Alex' }], props: [], dialogue: [],
}
const saved: SavedPrevis = { version: 1, document: splitPrevisShot(createPrevisDocument(scene), 30, 'shot-2'), notes: ['Approximate blocking.'], savedAt: '2026-12-12T00:00:00.000Z' }
const prefix = previewObjectPrefix('owner', 'project', 'scene', 'episode')
const videoKey = `${prefix}/exports/11111111-1111-4111-8111-111111111111.mp4`
const client = () => new S3Client({ region: 'auto', endpoint: 'https://fixture.r2.cloudflarestorage.com', credentials: { accessKeyId: 'fixture-access', secretAccessKey: 'fixture-secret' } })
const stored = (record = saved, etag = '"original"') => ({
  ETag: etag, ContentLength: Buffer.byteLength(JSON.stringify(record)), Body: { transformToString: async () => JSON.stringify(record) },
})
const conflict = (error: unknown) => error instanceof PreviewStorageError && error.status === 409

test('R2 saves use private scene scopes and conditional creation, preserving editable JSON', async (t) => {
  assert.notEqual(prefix, previewObjectPrefix('other-owner', 'project', 'scene', 'episode'))
  assert.notEqual(prefix, previewObjectPrefix('owner', 'project', 'scene', 'other-episode'))
  assert.match(previewObjectPrefix('a/b', 'project', 'scene'), /a%2Fb/)
  const storage = client()
  t.mock.method(storage, 'send', async (command) => {
    if (command instanceof GetObjectCommand) throw Object.assign(new Error('Missing'), { name: 'NoSuchKey' })
    assert.ok(command instanceof PutObjectCommand)
    assert.equal(command.input.Key, `${prefix}/scene.json`)
    assert.equal(command.input.IfNoneMatch, '*')
    assert.equal(command.input.IfMatch, undefined)
    assert.deepEqual(JSON.parse(String(command.input.Body)).document, saved.document)
    return { ETag: '"created"' }
  })
  const result = await new PreviewStore(storage, 'private-fixture').operate(prefix, {
    action: 'save', document: saved.document, notes: saved.notes, expectedETag: null,
  })
  assert.equal(result.kind, 'saved')
  if (result.kind === 'saved') assert.equal(result.etag, '"created"')
})

test('cloud saves reject stale revisions and atomic write conflicts rather than overwriting edits', async (t) => {
  const storage = client()
  let puts = 0
  t.mock.method(storage, 'send', async (command) => {
    if (command instanceof GetObjectCommand) return stored()
    assert.ok(command instanceof PutObjectCommand)
    puts++
    assert.equal(command.input.IfMatch, '"original"')
    throw Object.assign(new Error('Conflict'), { $metadata: { httpStatusCode: 412 } })
  })
  const store = new PreviewStore(storage, 'private-fixture')
  await assert.rejects(store.operate(prefix, { action: 'save', document: saved.document, notes: [], expectedETag: null }), conflict)
  assert.equal(puts, 0)
  await assert.rejects(store.operate(prefix, { action: 'save', document: saved.document, notes: [], expectedETag: '"original"' }), conflict)
  assert.equal(puts, 1)
})

test('R2 reads surface corrupt data, unavailable buckets and missing configuration', async (t) => {
  const storage = client()
  t.mock.method(storage, 'send', async () => ({ ETag: '"bad"', ContentLength: 10, Body: { transformToString: async () => 'not-json' } }))
  await assert.rejects(new PreviewStore(storage, 'private-fixture').read(prefix), /could not be read/)
  const original = Object.fromEntries(['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].map((key) => [key, process.env[key]]))
  delete process.env.R2_ACCOUNT_ID
  t.after(() => { for (const [key, value] of Object.entries(original)) { if (value === undefined) delete process.env[key]; else process.env[key] = value } })
  assert.throws(() => getPreviewStore(), (error: unknown) => error instanceof PreviewStorageError && error.status === 503)
})

test('MP4 upload URLs are private, scene-scoped and require a saved matching duration', async (t) => {
  const storage = client()
  t.mock.method(storage, 'send', async () => stored())
  const store = new PreviewStore(storage, 'private-fixture')
  await assert.rejects(store.operate(prefix, { action: 'upload', expectedETag: '"original"', size: 16, duration: 30 }), /Save the current scene/)
  const upload = await store.operate(prefix, { action: 'upload', expectedETag: '"original"', size: 16, duration: 60 })
  assert.equal(upload.kind, 'upload')
  if (upload.kind === 'upload') {
    assert.ok(upload.key.startsWith(`${prefix}/exports/`))
    assert.match(upload.key, /\.mp4$/)
    assert.ok(new URL(upload.url).searchParams.has('X-Amz-Signature'))
  }
})

test('MP4 completion rejects other scene keys and non-MP4 bytes before updating the preview', async (t) => {
  const storage = client()
  let puts = 0
  t.mock.method(storage, 'send', async (command) => {
    if (command instanceof HeadObjectCommand) return { ContentLength: 16, ContentType: 'video/mp4' }
    if (command instanceof GetObjectCommand) return command.input.Range
      ? { Body: { transformToByteArray: async () => Buffer.from('not an mp4 file') } } : stored()
    puts++
    throw new Error('Unexpected write')
  })
  const store = new PreviewStore(storage, 'private-fixture')
  await assert.rejects(store.operate(prefix, { action: 'complete', key: videoKey.replace('/scene/', '/other-scene/'), expectedETag: '"original"', size: 16, duration: 60 }), /does not belong/)
  await assert.rejects(store.operate(prefix, { action: 'complete', key: videoKey, expectedETag: '"original"', size: 16, duration: 60 }), /not an MP4/)
  assert.equal(puts, 0)
})

test('completed exports are attached atomically and retrying an acknowledged export is idempotent', async (t) => {
  const storage = client()
  let current = saved
  let etag = '"original"'
  let puts = 0
  t.mock.method(storage, 'send', async (command) => {
    if (command instanceof GetObjectCommand) return command.input.Range
      ? { Body: { transformToByteArray: async () => Buffer.from('0000ftypisom0000') } } : stored(current, etag)
    if (command instanceof HeadObjectCommand) return { ContentLength: 16, ContentType: 'video/mp4' }
    assert.ok(command instanceof PutObjectCommand)
    puts++; current = JSON.parse(String(command.input.Body)); etag = '"exported"'
    return { ETag: etag }
  })
  const store = new PreviewStore(storage, 'private-fixture')
  const operation = { action: 'complete' as const, key: videoKey, expectedETag: '"original"', size: 16, duration: 60 }
  const result = await store.operate(prefix, operation)
  assert.equal(result.kind, 'saved')
  assert.equal(current.video?.key, videoKey)
  const retry = await store.operate(prefix, operation)
  assert.equal(retry.kind, 'saved')
  if (retry.kind === 'saved' && result.kind === 'saved') {
    assert.deepEqual(retry.preview, result.preview)
    assert.equal(retry.etag, result.etag)
  }
  assert.equal(puts, 1)
})

test('iframe cloud operations validate editable data, bounded uploads and acknowledgement IDs', () => {
  const message = {
    type: 'previs:request', version: 1, sessionId: '11111111-1111-4111-8111-111111111111',
    requestId: '22222222-2222-4222-8222-222222222222',
    operation: { action: 'save', document: saved.document, notes: [], expectedETag: null },
  }
  assert.ok(previsMessageSchema.safeParse(message).success)
  assert.equal(previsMessageSchema.safeParse({ ...message, operation: { ...message.operation, document: {} } }).success, false)
  assert.equal(previsMessageSchema.safeParse({ ...message, operation: { action: 'upload', expectedETag: 'etag', size: 251 * 1024 * 1024, duration: 60 } }).success, false)
  assert.ok(previsMessageSchema.safeParse({
    ...message,
    operation: {
      action: 'ai-edit', document: saved.document, prompt: 'Build a bar.', history: [], playheadTime: 0,
      referenceImage: 'data:image/jpeg;base64,Zm9v',
    },
  }).success)
  assert.equal(previsMessageSchema.safeParse({ ...message, requestId: 'not-a-uuid' }).success, false)
  assert.ok(previsMessageSchema.safeParse({ ...message, operation: { action: 'list-shapes' } }).success)
  assert.ok(previsMessageSchema.safeParse({
    ...message,
    operation: {
      action: 'save-shape',
      shape: { name: 'Saved shuttle', category: 'starship', parts: builtInPrevisShapes[0].parts },
    },
  }).success)
  assert.ok(previsMessageSchema.safeParse({
    ...message, operation: { action: 'delete-shape', id: '33333333-3333-4333-8333-333333333333' },
  }).success)
  const shape = { name: '', category: 'prop', parts: builtInPrevisShapes[0].parts }
  assert.ok(previsMessageSchema.safeParse({
    ...message, operation: { action: 'ai-shape-edit', draft: shape, prompt: 'Build a coconut tree.', history: [] },
  }).success)
  assert.equal(previsMessageSchema.safeParse({
    ...message, operation: { action: 'ai-shape-edit', draft: shape, prompt: 'Build a tree.', history: Array(13).fill({ role: 'user', content: 'More leaves.' }) },
  }).success, false)
  assert.ok(previsMessageSchema.safeParse({
    type: 'previs:response', version: 1, sessionId: message.sessionId, requestId: message.requestId,
    result: { kind: 'ai-shape-edit', shape: { ...shape, name: 'Tree' }, reply: 'Built a tree.' },
  }).success)
})

test('MP4 recording keeps landscape, portrait and square frames bounded and never substitutes WebM', () => {
  for (const aspect of [16 / 9, 9 / 16, 1, 0.4, 3]) {
    const { width, height } = recordingDimensions(aspect)
    assert.ok(width <= 1280 && height <= 720 && width > 0 && height > 0)
    assert.equal(width % 2, 0); assert.equal(height % 2, 0)
    assert.ok(Math.abs(width / height - aspect) < 0.01)
  }
  assert.equal(chooseMp4MimeType((mime) => mime === 'video/mp4'), 'video/mp4')
  assert.throws(() => chooseMp4MimeType((mime) => mime === 'video/webm'), /cannot record MP4/)
})

test('preview APIs reject regular formats before AI or storage access while admitting AI formats', async (t) => {
  const keys = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'R2_ACCOUNT_ID'] as const
  const environment = keys.map((key) => [key, process.env[key]] as const)
  process.env.DATABASE_URL = 'postgres://fixture:fixture@127.0.0.1:1/fixture'
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  delete process.env.R2_ACCOUNT_ID
  t.after(() => {
    for (const [key, value] of environment) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  const { auth } = await import('../api/_lib/better-auth')
  const { getDatabase } = await import('../api/_lib/db')
  const { scripts, scenes } = await import('../api/_lib/schema')
  const { default: generate } = await import('../api/ai-scene-previs')
  const { default: edit } = await import('../api/ai-previs-edit')
  const { default: previews } = await import('../api/scene-previews')
  const now = new Date()
  t.mock.method(auth.api, 'getSession', async () => ({
    user: { id: 'owner', name: 'Fixture', email: 'fixture@example.invalid', emailVerified: true, image: null, createdAt: now, updatedAt: now },
    session: { id: 'fixture', userId: 'owner', token: 'fixture', createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + 60000) },
  }))
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Preview access checks must not call external services.') })
  const scriptId = '11111111-1111-4111-8111-111111111111'
  const sceneId = '22222222-2222-4222-8222-222222222222'
  let project: { id: string; projectType: string; aiVideo?: boolean } | null = null
  let sceneScriptId = scriptId
  const tables: unknown[] = []
  t.mock.method(getDatabase(), 'select', () => {
    let table: unknown
    const query = {
      from(value: unknown) { table = value; tables.push(value); return query },
      innerJoin() { return query },
      where() { return query },
      async limit() {
        if (table === scripts) return project ? [project] : []
        if (table === scenes) return [{ scene: { id: sceneId }, scriptId: sceneScriptId, episodeId: null }]
        return []
      },
      async orderBy() { return [] },
    }
    return query
  })
  const scope = { scriptId, sceneId }
  const aiEditOperation = { action: 'ai-edit', document: saved.document, prompt: 'Add a bar counter.', history: [], playheadTime: 0 }
  const invoke = async (handler: typeof generate, method: string, body?: unknown) => {
    let status = 200
    let result: unknown
    const req = Object.assign(new EventEmitter(), { method, body, query: scope, headers: {} }) as VercelRequest
    const res = Object.assign(new EventEmitter(), {
      status(value: number) { status = value; return this },
      json(value: unknown) { result = value; return this },
      setHeader() { return this },
    }) as VercelResponse
    tables.length = 0
    await handler(req, res)
    return { status, result, tables: [...tables] }
  }
  const requests = [
    () => invoke(generate, 'POST', { ...scope, scene: { ...scene, id: sceneId } }),
    () => invoke(edit, 'POST', { ...scope, scene: { ...scene, id: sceneId }, operation: aiEditOperation }),
    () => invoke(edit, 'POST', {
      ...scope, scene: { ...scene, id: sceneId },
      operation: { action: 'ai-shape-edit', draft: builtInPrevisShapes[0], prompt: 'Build a coconut tree.', history: [] },
    }),
    () => invoke(previews, 'GET'),
    () => invoke(previews, 'POST', { ...scope, operation: { action: 'save', document: saved.document, notes: [], expectedETag: null } }),
  ]
  for (const projectType of ['movie', 'reel', 'drama']) {
    for (const aiVideo of [undefined, false, true]) {
      project = { id: scriptId, projectType, aiVideo }
      for (const request of requests) {
        const response = await request()
        assert.equal(response.status, aiVideo ? 503 : 403)
        if (!aiVideo) {
          assert.deepEqual(response.result, { error: '3D previews are only available for AI Movie, AI Reel, and AI Drama projects.' })
          assert.deepEqual(response.tables, [scripts])
        }
      }
    }
  }
  project = null
  for (const request of requests) assert.equal((await request()).status, 404)
  project = { id: scriptId, projectType: 'movie', aiVideo: true }
  sceneScriptId = '33333333-3333-4333-8333-333333333333'
  for (const request of requests) assert.equal((await request()).status, 404)
})
