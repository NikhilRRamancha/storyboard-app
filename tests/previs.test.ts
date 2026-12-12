import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createPrevisDocument, loadPrevisDraft, previsDocumentSchema, previsMessageSchema, previsStorageKey,
  previewFov, sampleActor, sampleCamera, savePrevisDraft, upsertFrame,
  type ActorFrame, type CameraFrame, type PrevisScene,
} from '../shared/previs'
import { resolvePrevisUrl, toPrevisScene } from '../src/lib/previs'
import { generatePrevis, parsePrevisGeneration } from '../api/_lib/ai-previs'
import { AiError, type AiConfig } from '../api/_lib/ai-config'
import type { SceneView, ScriptRecord } from '../src/types/script'

const scene: PrevisScene = {
  id: 'scene', title: 'Arrival', location: 'Studio', action: 'A door opens.', duration: 240,
  cameraLabel: '', lensLabel: '', focalLength: 35, aspect: 16 / 9,
  cast: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }], props: ['Bag'], dialogue: [],
}
const sourceScene: SceneView = {
  id: 'scene', actId: 'act', act: 'Act I', position: 0, startSeconds: 60, durationSeconds: 240,
  title: 'Arrival', location: 'Studio', locationDescription: '', action: 'A door opens.',
  emotion: '', shot: '', camera: 'Scene camera', props: ['Bag'], imageUrl: '',
  dialogueCues: [
    { id: 'cue-2', sceneId: 'scene', position: 1, timecode: '01:00', seconds: 60, speaker: 'Sam', characterId: null, line: 'Hello.', delivery: '', audioUrl: null, overlapGroupId: null, overlapStart: null },
    { id: 'cue-1', sceneId: 'scene', position: 0, timecode: '01:00', seconds: 60, speaker: 'Alex', characterId: null, line: 'Anyone here?', delivery: '', audioUrl: null, overlapGroupId: null, overlapStart: null },
  ],
}
const project: ScriptRecord = {
  id: 'project', ownerUserId: 'owner', title: 'Project', logline: '', projectType: 'movie',
  runtimeSeconds: 7200, camera: 'Project camera', lens: 'Cooke S7/i 35mm T2',
  pictureFormat: '1080 x 1920 (9:16)', episodes: [], acts: [],
}

test('actor and camera motion are deterministic when scrubbing, including shortest-angle rotation', () => {
  const frames: ActorFrame[] = [
    { time: 0, position: [0, 0, 0], rotation: 170 * Math.PI / 180, pose: 'walk' },
    { time: 10, position: [10, 2, -4], rotation: -170 * Math.PI / 180, pose: 'sit' },
  ]
  assert.deepEqual(sampleActor(frames, 5).position, [5, 1, -2])
  assert.ok(Math.abs(sampleActor(frames, 5).rotation - Math.PI) < 0.0001)
  assert.equal(sampleActor(frames, 10).pose, 'sit')
  assert.deepEqual(sampleActor(frames, -1).position, frames[0].position)
  assert.deepEqual(sampleActor(frames, 12).position, frames[1].position)
  assert.deepEqual(sampleActor(frames, 5), sampleActor(frames, 5))
  const cameras: CameraFrame[] = [
    { time: 0, position: [0, 2, 8], target: [0, 1, 0], focalLength: 35 },
    { time: 10, position: [10, 4, 4], target: [2, 1, 0], focalLength: 85 },
  ]
  assert.deepEqual(sampleCamera(cameras, 5), { time: 5, position: [5, 3, 6], target: [1, 1, 0], focalLength: 60 })
  assert.ok(previewFov(35, 9 / 16) > previewFov(35, 16 / 9))
  assert.ok(previewFov(85, 16 / 9) < previewFov(35, 16 / 9))
})

test('keyframe edits replace a time without mutation and drafts reject invalid motion data', () => {
  const frames = [{ time: 0, value: 'first' }, { time: 10, value: 'last' }]
  assert.deepEqual(upsertFrame(frames, { time: 5, value: 'middle' }).map((frame) => frame.time), [0, 5, 10])
  assert.deepEqual(upsertFrame(frames, { time: 10, value: 'updated' }), [{ time: 0, value: 'first' }, { time: 10, value: 'updated' }])
  assert.equal(frames[1].value, 'last')
  const document = createPrevisDocument(scene)
  assert.ok(previsDocumentSchema.safeParse(document).success)
  assert.equal(previsDocumentSchema.safeParse({ ...document, camera: [] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, camera: [{ ...document.camera[0], target: document.camera[0].position }] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, camera: [...document.camera, document.camera[0]] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, camera: [{ ...document.camera[0], time: 241 }] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, actors: [document.actors[0], document.actors[0]] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, actors: [{ ...document.actors[0], keyframes: [{ ...document.actors[0].keyframes[0], position: [Infinity, 0, 0] }] }] }).success, false)
})

test('preview persistence is scoped and reports corrupted or unavailable storage instead of replacing it', () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
  const document = createPrevisDocument(scene)
  savePrevisDraft(storage, 'owner:project:episode:scene', document)
  assert.deepEqual(loadPrevisDraft(storage, 'owner:project:episode:scene'), document)
  assert.equal(loadPrevisDraft(storage, 'other-owner:project:episode:scene'), null)
  assert.equal(loadPrevisDraft(storage, 'owner:project:other-episode:scene'), null)
  data.set(previsStorageKey('corrupt'), '{broken')
  assert.throws(() => loadPrevisDraft(storage, 'corrupt'))
  assert.equal(storage.getItem(previsStorageKey('corrupt')), '{broken')
  assert.throws(() => savePrevisDraft({ setItem: () => { throw new Error('Quota exceeded') } }, 'owner:scene', document), /Quota exceeded/)
})

test('host scenes carry cast, ordered dialogue, inherited lens, and aspect without modifying script data', () => {
  const preview = toPrevisScene({
    ...sourceScene, transitionOut: 'FADE OUT',
    actions: [{ afterCueId: 'cue-1', text: 'Alex walks to the table.' }],
    elements: [{ type: 'shot', text: 'Camera follows Alex.' }],
  }, project, [])
  assert.equal(preview.transitionOut, 'FADE OUT')
  assert.deepEqual(preview.actions, [{ afterCueId: 'cue-1', text: 'Alex walks to the table.' }])
  assert.deepEqual(preview.elements, [{ type: 'shot', text: 'Camera follows Alex.' }])
  assert.equal(preview.cameraLabel, 'Scene camera')
  assert.equal(preview.focalLength, 35)
  assert.equal(preview.aspect, 9 / 16)
  assert.deepEqual(preview.cast.map((character) => character.name), ['Sam', 'Alex'])
  assert.deepEqual(preview.dialogue.map((cue) => cue.id), ['cue-1', 'cue-2'])
  assert.equal(preview.dialogue[0].time, 0)
  assert.ok(preview.dialogue[1].time > 0)
  assert.equal(sourceScene.dialogueCues[0].id, 'cue-2')
  const timed = toPrevisScene({ ...sourceScene, dialogueCues: sourceScene.dialogueCues.map((cue) => ({ ...cue, seconds: cue.position === 1 ? 75 : 60 })) }, project, [])
  assert.equal(timed.dialogue[1].time, 15)
  const empty = toPrevisScene({ ...sourceScene, durationSeconds: 0, dialogueCues: [] }, project, [])
  assert.equal(empty.duration, 240)
  assert.deepEqual(empty.dialogue, [])
})

test('micro-frontend contract rejects unsupported messages and non-HTTPS production configuration', () => {
  const message = {
    type: 'previs:load', version: 1, sessionId: '11111111-1111-4111-8111-111111111111',
    storageScope: 'owner:project:scene', scene,
  }
  assert.ok(previsMessageSchema.safeParse(message).success)
  assert.ok(previsMessageSchema.safeParse({ ...message, initialDocument: createPrevisDocument(scene), notes: ['Approximate timing.'] }).success)
  assert.equal(previsMessageSchema.safeParse({ ...message, initialDocument: { version: 1, camera: [] } }).success, false)
  assert.equal(previsMessageSchema.safeParse({ ...message, version: 2 }).success, false)
  assert.equal(previsMessageSchema.safeParse({ ...message, type: 'execute-script' }).success, false)
  assert.equal(previsMessageSchema.safeParse({ ...message, scene: { ...scene, duration: -1 } }).success, false)
  assert.equal(resolvePrevisUrl(undefined, 'http://localhost:3000', true).origin, 'http://localhost:3001')
  assert.equal(resolvePrevisUrl(undefined, 'http://127.0.0.1:3000', true).origin, 'http://127.0.0.1:3001')
  assert.equal(resolvePrevisUrl('https://preview.example.test', 'https://studio.example.test', false).origin, 'https://preview.example.test')
  assert.throws(() => resolvePrevisUrl(undefined, 'https://studio.example.test', false), /VITE_SCENE_PREVIEW_URL/)
  assert.throws(() => resolvePrevisUrl('http://preview.example.test', 'https://studio.example.test', false), /HTTPS/)
  assert.throws(() => resolvePrevisUrl('https://user:password@preview.example.test', 'https://studio.example.test', false), /credentials/)
})

const aiConfig: AiConfig = { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'fixture-model', chatModel: 'fixture-model', source: 'user' }

test('AI translation sends the full scene and returns validated character and camera movement', async (t) => {
  const input: PrevisScene = {
    ...scene, action: 'Alex walks to the table.',
    actions: [{ afterCueId: 'cue', text: 'Sam sits down.' }],
    elements: [{ type: 'shot', text: 'Camera tracks Alex.' }],
    dialogue: [{ id: 'cue', speaker: 'Sam', line: 'Come in.', time: 5, delivery: 'quietly', extension: 'O.S.' }],
  }
  const document = createPrevisDocument(input)
  document.actors[0].keyframes.push({ time: 10, position: [3, 0, -2], rotation: 1, pose: 'walk' })
  document.camera.push({ time: 10, position: [2, 2, 6], target: [3, 1, -2], focalLength: 50 })
  const result = { document, notes: ['Blocking and dialogue timing are approximate.'] }
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[]; response_format: { type: string } }
    assert.deepEqual(JSON.parse(body.messages[1].content), input)
    assert.match(body.messages[0].content, /exact given IDs/)
    assert.equal(body.response_format.type, 'json_object')
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }))
  })
  assert.deepEqual(await generatePrevis(input, [aiConfig]), result)
  assert.equal(mocked.mock.callCount(), 1)
})

test('AI output rejects invalid JSON, invented or omitted cast, invalid timing and oversized tracks without defaulting', () => {
  const document = createPrevisDocument(scene)
  const parse = (value: unknown) => parsePrevisGeneration(JSON.stringify({ document: value, notes: [] }), scene)
  assert.throws(() => parsePrevisGeneration('not json', scene), /readable preview JSON/)
  assert.throws(() => parse({ ...document, actors: [] }), /omitted/)
  assert.throws(() => parse({ ...document, actors: [{ ...document.actors[0], id: 'invented' }, document.actors[1]] }), /cast/)
  assert.throws(() => parse({ ...document, duration: 100 }), /duration/)
  assert.throws(() => parse({ ...document, aspect: 1 }), /frame shape/)
  assert.throws(() => parse({ ...document, camera: [{ ...document.camera[0], time: 241 }] }), /invalid 3D plan/)
  assert.throws(() => parse({ ...document, camera: [{ ...document.camera[0], time: 5 }] }), /start at zero/)
  assert.throws(() => parse({ ...document, camera: Array.from({ length: 21 }, (_, time) => ({ ...document.camera[0], time })) }), /20 keyframes/)
})

test('translation surfaces missing AI configuration, provider failures, and excessive scene input', async (t) => {
  await assert.rejects(generatePrevis(scene, []), (error: unknown) => error instanceof AiError && error.status === 503)
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('insufficient quota', { status: 429 }))
  await assert.rejects(generatePrevis(scene, [aiConfig]), (error: unknown) => error instanceof AiError && error.status === 402)
  assert.equal(mocked.mock.callCount(), 1)
  await assert.rejects(generatePrevis({ ...scene, dialogue: Array.from({ length: 15 }, (_, index) => ({
    id: `cue-${index}`, speaker: 'Alex', line: 'x'.repeat(10000), time: index,
  })) }, [aiConfig]), (error: unknown) => error instanceof AiError && error.status === 413)
  assert.equal(mocked.mock.callCount(), 1)
})
