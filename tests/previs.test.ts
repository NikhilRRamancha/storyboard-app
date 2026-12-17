import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request as httpRequest } from 'node:http'
import test from 'node:test'
import {
  cameraFrameSchema, cameraMovementFrames, cameraMovementInterval, cameraOptics, cameraRotation, createPrevisDocument, loadPrevisDraft, movePrevisCut, orientActorFrameAlongPath, previsDocumentSchema,
  previsAiEditRequestSchema, previsAiShapeEditRequestSchema, previsMessageSchema, previsStorageKey, previewBlurParameters, previewDepthOfField, previewFov, previewFrustum, programCameraAtTime, removePrevisShot, rotatePrevisCamera, sampleActor, sampleCamera, savePrevisDraft, shotAtTime, splitPrevisShot, translatePrevisCamera, upsertFrame,
  type ActorFrame, type CameraFrame, type PrevisScene, type Vector3,
} from '../shared/previs'
import { resolvePrevisUrl, toPrevisScene } from '../src/lib/previs'
import { generatePrevis, parsePrevisGeneration } from '../api/_lib/ai-previs'
import { editPrevis, parsePrevisEdit } from '../api/_lib/ai-previs-edit'
import { editPrevisShape, parsePrevisShapeEdit } from '../api/_lib/ai-previs-shape'
import { AiError, type AiConfig } from '../api/_lib/ai-config'
import { abortOnDisconnect } from '../api/_lib/http'
import { builtInPrevisShapes, previsShapeDefinitionSchema } from '../shared/previs-shapes'
import { keyboardShapePartTransform, keyboardTransform } from '../microfrontends/scene-preview/src/keyboard-transform'
import { actorAimNodes, nearestAimNode, type ProjectedAimNode } from '../microfrontends/scene-preview/src/aim-snapping'
import { requestHost } from '../microfrontends/scene-preview/src/host-request'
import { planStairTraversal, stairTraversalSchema } from '../api/_lib/previs-traversal'
import type { CharacterRecord, SceneView, ScriptRecord } from '../src/types/script'
import { assertPrevisEditScope, markDirectionDivergence } from '../shared/previs-edit-scope'

const scene: PrevisScene = {
  id: 'scene', title: 'Arrival', location: 'Studio', action: 'A door opens.', duration: 240,
  cameraLabel: '', lensLabel: '', focalLength: 35, aspect: 16 / 9,
  cast: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }], props: ['Bag'], dialogue: [],
}

test('interval AI edits preserve outer motion including interpolation and pinned shots', () => {
  const document = createPrevisDocument(scene)
  const next = structuredClone(document)
  const actor = next.actors[0]
  actor.keyframes = [
    { ...actor.keyframes[0], time: 0 }, { ...actor.keyframes[0], time: 10 },
    { ...actor.keyframes[0], time: 15, position: [3, 0, 0] },
    { ...actor.keyframes[0], time: 20 },
  ]
  assert.doesNotThrow(() => assertPrevisEditScope(document, next, { start: 10, end: 20 }))
  const leaking = structuredClone(next)
  leaking.actors[0].keyframes = leaking.actors[0].keyframes.filter((frame) => frame.time !== 10)
  assert.throws(() => assertPrevisEditScope(document, leaking, { start: 10, end: 20 }), /protected interval/)
  document.direction = {
    jobId: '00000000-0000-4000-8000-000000000001', revision: 1, sourceFingerprint: 'a'.repeat(64), diverged: false,
    lockedShotIds: [document.shots[0].id], shotLinks: [{ shotId: document.shots[0].id, beatIds: ['beat'] }],
  }
  assert.throws(() => assertPrevisEditScope(document, next), /protected interval/)
  const retimed = { ...document, duration: 250 }
  assert.throws(() => assertPrevisEditScope(document, retimed), /preserve duration/)
})

test('camera interval edits cannot alter earlier interpolated views or camera cuts', () => {
  const document = createPrevisDocument(scene)
  const next = structuredClone(document)
  const frame = next.cameras[0].keyframes[0]
  next.cameras[0].keyframes = [
    frame, { ...frame, time: 10 }, { ...frame, time: 15, target: [1, 1, 1] }, { ...frame, time: 20 },
  ]
  assert.doesNotThrow(() => assertPrevisEditScope(document, next, { start: 10, end: 20 }))
  next.cameras[0].keyframes.shift()
  next.cameras[0].keyframes[0].position = [1, 2, 8]
  assert.throws(() => assertPrevisEditScope(document, next, { start: 10, end: 20 }), /Camera/)
  assert.throws(() => assertPrevisEditScope(document, document, { start: 12, end: 11 }), /inside the preview/)
})

test('direction provenance survives edits and selecting a camera does not mark divergence', () => {
  const document = createPrevisDocument(scene)
  document.direction = {
    jobId: '00000000-0000-4000-8000-000000000001', revision: 1, sourceFingerprint: 'a'.repeat(64), diverged: false,
    lockedShotIds: [], shotLinks: [{ shotId: document.shots[0].id, beatIds: ['beat'] }],
  }
  assert.equal(markDirectionDivergence(document, { ...document, activeCameraId: 'another-selection' }).direction?.diverged, false)
  const edited = structuredClone(document)
  edited.actors[0].keyframes[0].position[0] += 1
  const result = markDirectionDivergence(document, edited)
  assert.equal(result.direction?.diverged, true)
  assert.equal(result.direction?.jobId, document.direction.jobId)
  assert.equal(document.direction.diverged, false)
  assert.equal(markDirectionDivergence(result, document).direction?.diverged, true)
})

test('scene edit integration preserves off-screen cast choices and rejects interval leaks with one bounded correction', async (t) => {
  const document = createPrevisDocument(scene)
  document.actors = document.actors.filter((actor) => actor.id !== 'sam')
  const response = { document, reply: 'Kept the current on-screen cast.' }
  assert.equal(parsePrevisEdit(JSON.stringify(response), document, scene).document.actors.some((actor) => actor.id === 'sam'), false)
  const leaking = structuredClone(document)
  leaking.actors[0].keyframes[0].position[0] += 1
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ document: leaking, reply: 'Moved actor.' }) } }],
  })))
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document, prompt: 'Change only this interval.', history: [], playheadTime: 10, interval: { start: 10, end: 20 },
  })
  await assert.rejects(editPrevis(scene, request, [aiConfig]), /protected interval/)
  assert.equal(mocked.mock.callCount(), 2)
  await assert.rejects(editPrevis(scene, { ...request, interval: { start: 10, end: 300 } }, [aiConfig]), /inside the preview/)
  assert.equal(mocked.mock.callCount(), 2)
})

test('disconnecting an in-flight HTTP response aborts its AI signal, but a completed response does not', async () => {
  let ready!: () => void
  let disconnected!: () => void
  const started = new Promise<void>((resolve) => { ready = resolve })
  const aborted = new Promise<void>((resolve) => { disconnected = resolve })
  let normalSignal: AbortSignal | undefined
  const server = createServer((req, res) => {
    const connection = abortOnDisconnect(req, res)
    if (req.url === '/finished') {
      normalSignal = connection.signal
      res.end('done')
      res.once('close', connection.dispose)
    } else {
      connection.signal.addEventListener('abort', () => { connection.dispose(); disconnected() }, { once: true })
      ready()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  try {
    const normal = httpRequest({ hostname: '127.0.0.1', port: address.port, path: '/finished' }, (res) => res.resume())
    normal.end()
    await once(normal, 'close')
    assert.equal(normalSignal?.aborted, false)
    const pending = httpRequest({ hostname: '127.0.0.1', port: address.port, path: '/pending' })
    pending.on('error', () => {})
    pending.end()
    await started
    pending.destroy()
    await aborted
  } finally {
    server.close()
    await once(server, 'close')
  }
})

test('cancelling scene and shape AI calls aborts provider fetch without fallback or correction', async (t) => {
  const sceneEdit = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document: createPrevisDocument(scene), prompt: 'Move Alex.', history: [], playheadTime: 0,
  })
  const shapeEdit = previsAiShapeEditRequestSchema.parse({
    action: 'ai-shape-edit', draft: builtInPrevisShapes[0], prompt: 'Change shape.', history: [],
  })
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal
    assert.ok(signal)
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  const calls = [
    (signal: AbortSignal) => generatePrevis(scene, [aiConfig, aiConfig], signal),
    (signal: AbortSignal) => editPrevis(scene, sceneEdit, [aiConfig, aiConfig], signal),
    (signal: AbortSignal) => editPrevisShape(shapeEdit, [aiConfig, aiConfig], signal),
  ]
  for (const call of calls) {
    const controller = new AbortController()
    const result = call(controller.signal)
    controller.abort()
    await assert.rejects(result, (error: unknown) => error instanceof Error && error.name === 'AbortError')
  }
  assert.equal(mocked.mock.callCount(), calls.length)
})

test('cancelling an iframe AI request sends a correlated cancellation to its host', async (t) => {
  const sent: { message: unknown; origin: string }[] = []
  const fakeWindow = Object.assign(new EventTarget(), {
    parent: { postMessage: (message: unknown, origin: string) => sent.push({ message, origin }) },
  })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  const controller = new AbortController()
  const sessionId = crypto.randomUUID()
  const pending = requestHost({ origin: 'https://host.example', sessionId }, {
    action: 'ai-shape-edit', draft: builtInPrevisShapes[0], prompt: 'Change shape.', history: [],
  }, controller.signal)
  controller.abort()
  await assert.rejects(pending, (error: unknown) => error instanceof Error && error.name === 'AbortError')
  assert.equal(sent.length, 2)
  const first = previsMessageSchema.parse(sent[0].message)
  const second = previsMessageSchema.parse(sent[1].message)
  assert.equal(first.type, 'previs:request')
  assert.equal(second.type, 'previs:cancel-request')
  if (first.type !== 'previs:request' || second.type !== 'previs:cancel-request') throw new Error('Unexpected messages')
  assert.equal(second.requestId, first.requestId)
  assert.equal(second.sessionId, sessionId)
  assert.equal(sent[1].origin, 'https://host.example')
})

test('magnetic character anchors follow pose, scale and the sampled traversal', () => {
  const actor = createPrevisDocument(scene).actors[0]
  actor.scale = [2, 2, 2]
  actor.keyframes = [
    { time: 0, position: [1, 2, 3], rotation: 0, pose: 'sit' },
    { time: 10, position: [3, 2, 3], rotation: Math.PI, pose: 'stand' },
  ]
  const seated = actorAimNodes([actor], 5)
  const head = seated.find((node) => node.label.endsWith('Head'))
  assert.ok(head)
  assert.ok(Math.abs(head.position[1] - 4.54) < 1e-10)
  assert.equal(head.position[0], 2)
  assert.equal(head.position[2], 3)
  const standing = actorAimNodes([actor], 10).find((node) => node.id === head.id)
  assert.ok(standing)
  assert.ok(Math.abs(standing.position[1] - 5.44) < 1e-10)
  assert.equal(standing.position[0], 3)
  assert.deepEqual(actor.keyframes[0].position, [1, 2, 3])
  actor.scale = [2, 3, 4]
  actor.keyframes = [{ time: 0, position: [3, 2, 3], rotation: Math.PI / 2, pose: 'run' }]
  const running = actorAimNodes([actor], 0).find((node) => node.id === head.id)
  assert.ok(running)
  assert.ok(Math.abs(running.position[0] - (3 + 1.72 * Math.sin(0.12) * 4)) < 1e-10)
  assert.ok(Math.abs(running.position[1] - (2 + 1.72 * Math.cos(0.12) * 3)) < 1e-10)
  assert.equal(running.position[2], 3)
})

test('magnetic prop and custom-part anchors use rendered centers and world-space actor transforms', () => {
  const prop = createPrevisDocument(scene).actors[2]
  prop.scale = [2, 3, 4]
  prop.keyframes[0].position = [10, 20, 30]
  prop.keyframes[0].rotation = Math.PI / 2
  const center = actorAimNodes([prop], 0).find((node) => node.label.endsWith('Center'))
  assert.deepEqual(center?.position, [10, 21.2, 30])
  const custom = {
    ...prop, kind: 'custom' as const,
    customShape: {
      ...builtInPrevisShapes[0],
      parts: [{ ...builtInPrevisShapes[0].parts[0], position: [1, 2, 3] as [number, number, number], rotation: 1 }],
    },
  }
  const node = actorAimNodes([custom], 0)[0]
  assert.deepEqual(node.position, [22, 26, 28])
  prop.keyframes[0].position = [0, 100, 0]
  assert.ok(actorAimNodes([prop], 0).every((item) => item.position[1] <= 100))
})

test('magnetic aiming chooses the nearest visible screen-space node within twenty pixels', () => {
  const makeNode = (id: string, screen: [number, number], depth = 0): ProjectedAimNode => ({
    id, label: id, position: [1, 2, 3], screen, depth,
  })
  const far = makeNode('far', [21, 0])
  const near = makeNode('near', [10, 0])
  const hidden = makeNode('behind camera', [0, 0], 2)
  const clipped = makeNode('near clipped', [0, 0], -2)
  assert.equal(nearestAimNode([far, hidden, clipped], [0, 0]), null)
  assert.equal(nearestAimNode([far, near, hidden], [0, 0])?.id, 'near')
  assert.equal(nearestAimNode([makeNode('edge', [20, 0])], [0, 0])?.id, 'edge')
  assert.equal(nearestAimNode([makeNode('back', [0, 0], 0.8), makeNode('front', [0, 0], 0.1)], [0, 0])?.id, 'front')
})

test('camera framing guide matches the lens and aspect and retains legacy focus distances', () => {
  const frame: CameraFrame = { time: 0, position: [1, 2, 10], target: [1, 2, 0], focalLength: 50 }
  const wide = previewFrustum(frame, 16 / 9)
  assert.equal(wide.distance, 10)
  assert.ok(Math.abs(wide.width - 7.2) < 1e-10)
  assert.ok(Math.abs(wide.height - 4.05) < 1e-10)
  const portrait = previewFrustum(frame, 9 / 16)
  assert.ok(Math.abs(portrait.width - wide.width) < 1e-10)
  assert.ok(Math.abs(portrait.width / portrait.height - 9 / 16) < 1e-10)
  const telephoto = previewFrustum({ ...frame, focalLength: 100 }, 16 / 9)
  assert.ok(Math.abs(telephoto.width - wide.width / 2) < 1e-10)
  const vertical = previewFrustum({ ...frame, target: [1, 22, 10] }, 16 / 9)
  assert.equal(vertical.distance, 20)
  assert.ok(Math.abs(vertical.width - wide.width * 2) < 1e-10)
  const moving = sampleCamera([frame, { ...frame, time: 10, position: [1, 2, 30], focalLength: 150 }], 5)
  const midShot = previewFrustum(moving, 16 / 9)
  assert.equal(midShot.distance, 20)
  assert.ok(Math.abs(midShot.width - 7.2) < 1e-10)
})

test('camera optics persist independently from direction and legacy frames remain readable', () => {
  const legacy: CameraFrame = { time: 0, position: [0, 0, 10], target: [0, 0, 0], focalLength: 50 }
  assert.deepEqual(cameraFrameSchema.parse(legacy), legacy)
  assert.deepEqual(cameraOptics(legacy), { focusDistance: 10, aperture: 2.8 })
  const frame = { ...legacy, focusDistance: 5, aperture: 4, roll: 0.3 }
  assert.equal(previewFrustum(frame, 16 / 9).distance, 5)
  assert.equal(previewFrustum({ ...frame, target: [0, 0, -50], focalLength: 100 }, 16 / 9).distance, 5)
  const draft = createPrevisDocument(scene)
  draft.cameras[0].keyframes = [frame]
  let saved = ''
  savePrevisDraft({ setItem: (_key, value) => { saved = value } }, 'optics-test', draft)
  assert.deepEqual(loadPrevisDraft({ getItem: () => saved }, 'optics-test')?.cameras[0].keyframes, [frame])
  for (const patch of [{ focusDistance: 0 }, { focusDistance: 501 }, { aperture: 0.6 }, { aperture: 65 }, { roll: Infinity }]) {
    assert.equal(cameraFrameSchema.safeParse({ ...frame, ...patch }).success, false)
  }
})

test('depth-of-field limits depend on aperture, focus and focal length and handle infinity', () => {
  const frame: CameraFrame = { time: 0, position: [0, 0, 10], target: [0, 0, 0], focalLength: 50, focusDistance: 5, aperture: 2.8 }
  const depth = previewDepthOfField(frame)
  assert.ok(Math.abs(depth.hyperfocal - 29.8119047619) < 1e-8)
  assert.ok(depth.near > 4.28 && depth.near < 4.30)
  assert.ok(depth.far !== null && depth.far > 5.99 && depth.far < 6.01)
  const stoppedDown = previewDepthOfField({ ...frame, aperture: 8 })
  assert.ok(stoppedDown.near < depth.near)
  assert.ok(stoppedDown.far !== null && depth.far !== null && stoppedDown.far > depth.far)
  const longLens = previewDepthOfField({ ...frame, focalLength: 100 })
  assert.ok(longLens.near > depth.near)
  assert.ok(longLens.far !== null && depth.far !== null && longLens.far < depth.far)
  const hyperfocal = previewDepthOfField({ ...frame, focusDistance: depth.hyperfocal })
  assert.equal(hyperfocal.far, null)
  assert.ok(Math.abs(hyperfocal.near - depth.hyperfocal / 2) < 1e-8)
  assert.equal(previewDepthOfField({ ...frame, focusDistance: 100 }).far, null)
  const close = previewDepthOfField({ ...frame, focalLength: 200, focusDistance: 0.21, aperture: 64 })
  assert.ok(Number.isFinite(close.near) && close.near > 0 && close.near < 0.21)
  assert.ok(close.far !== null && Number.isFinite(close.far) && close.far > 0.21)
})

test('rendered lens blur matches the depth-of-field limits and scales with physical optics', () => {
  const frame: CameraFrame = { time: 0, position: [0, 0, 10], target: [0, 0, 0], focalLength: 85, focusDistance: 2, aperture: 2.8 }
  const { focusDistance, blurScale } = previewBlurParameters(frame)
  const radius = (distance: number) => blurScale * Math.abs(distance - focusDistance) / distance
  assert.equal(radius(focusDistance), 0)
  const depth = previewDepthOfField(frame)
  assert.ok(depth.far !== null)
  // Both guide limits correspond to a 0.03mm blur diameter on the 36mm sensor.
  for (const limit of [depth.near, depth.far]) {
    assert.ok(Math.abs(radius(limit) - 0.00003 / (2 * 0.036)) < 1e-12)
  }
  const stoppedDown = previewBlurParameters({ ...frame, aperture: 5.6 })
  assert.equal(stoppedDown.blurScale, blurScale / 2)
  assert.ok(previewBlurParameters({ ...frame, focalLength: 100 }).blurScale > blurScale)
  assert.ok(previewBlurParameters({ ...frame, focusDistance: 5 }).blurScale < blurScale)
  const { focusDistance: _focus, aperture: _aperture, ...legacy } = frame
  assert.deepEqual(previewBlurParameters(legacy), previewBlurParameters({ ...legacy, focusDistance: 10, aperture: 2.8 }))
  const closest = previewBlurParameters({ ...frame, focalLength: 200, focusDistance: 0.21, aperture: 0.7 })
  assert.ok(Number.isFinite(closest.blurScale) && closest.blurScale > 0)
})

test('camera translations and rotations preserve independent optics and presets retain them', () => {
  const frame: CameraFrame = { time: 0, position: [0, 0, 10], target: [0, 0, 0], focalLength: 50, focusDistance: 5, aperture: 4, roll: 0.2 }
  const moved = translatePrevisCamera(frame, [3, 2, 8])
  assert.deepEqual(moved.target, [3, 2, -2])
  assert.deepEqual(cameraRotation(moved), cameraRotation(frame))
  const rotation: Vector3 = [Math.PI / 6, Math.PI / 2, -Math.PI / 4]
  const rotated = rotatePrevisCamera(moved, rotation)
  cameraRotation(rotated).forEach((value, axis) => assert.ok(Math.abs(value - rotation[axis]) < 1e-10))
  assert.deepEqual(rotated.position, moved.position)
  assert.equal(rotated.focusDistance, 5)
  assert.equal(rotated.aperture, 4)
  for (const movement of ['static', 'dolly-in', 'dolly-out', 'pan-left', 'pan-right', 'track-left', 'track-right'] as const) {
    for (const keyframe of cameraMovementFrames(movement, frame, 0, 10)) {
      assert.equal(keyframe.focusDistance, 5)
      assert.equal(keyframe.aperture, 4)
      assert.equal(keyframe.roll, 0.2)
    }
  }
  const sampled = sampleCamera([frame, { ...frame, time: 10, focusDistance: 15, aperture: 8, roll: 0.6 }], 5)
  assert.equal(sampled.focusDistance, 10)
  assert.equal(sampled.aperture, 6)
  assert.ok(Math.abs((sampled.roll ?? 0) - 0.4) < 1e-10)
  const wrapped = sampleCamera([{ ...frame, roll: 170 * Math.PI / 180 }, { ...frame, time: 10, roll: -170 * Math.PI / 180 }], 5)
  assert.ok(Math.abs((wrapped.roll ?? 0) - Math.PI) < 1e-10)
  assert.deepEqual(frame.target, [0, 0, 0])
})

test('Select arrow shortcuts rotate in ten-degree increments without moving objects', () => {
  const frame: ActorFrame = { time: 5, position: [1, 2, 3], rotation: 0, pose: 'stand' }
  for (const [key, direction] of [['ArrowRight', 1], ['ArrowUp', 1], ['ArrowLeft', -1], ['ArrowDown', -1]] as const) {
    const next = keyboardTransform(frame, 'select', key)
    assert.ok(next)
    assert.ok(Math.abs(next.rotation - direction * Math.PI / 18) < 1e-10)
    assert.deepEqual(next.position, frame.position)
    assert.equal(next.time, 5)
  }
  assert.equal(keyboardTransform(frame, 'select', 'w'), null)
  const wrapped = keyboardTransform({ ...frame, rotation: Math.PI }, 'select', 'ArrowRight')
  assert.ok(wrapped && Math.abs(wrapped.rotation + 17 * Math.PI / 18) < 1e-10)
  assert.equal(frame.rotation, 0)
})

test('Drag shortcuts move on XY and WS move on Z while preserving rotation and bounds', () => {
  const frame: ActorFrame = { time: 5, position: [0, 0, 0], rotation: 1, pose: 'walk' }
  for (const [key, position] of [
    ['ArrowLeft', [-0.1, 0, 0]], ['ArrowRight', [0.1, 0, 0]],
    ['ArrowUp', [0, 0.1, 0]], ['ArrowDown', [0, -0.1, 0]],
    ['w', [0, 0, 0.1]], ['S', [0, 0, -0.1]],
  ] as const) {
    const next = keyboardTransform(frame, 'drag', key)
    assert.ok(next)
    assert.deepEqual(next.position, position)
    assert.equal(next.rotation, 1)
  }
  assert.equal(keyboardTransform({ ...frame, position: [100, 0, 0] }, 'drag', 'ArrowRight'), null)
  assert.equal(keyboardTransform({ ...frame, position: [0, 0, -100] }, 'drag', 's'), null)
  assert.deepEqual(keyboardTransform({ ...frame, position: [99.95, 0, 0] }, 'drag', 'ArrowRight')?.position, [100, 0, 0])
  assert.equal(keyboardTransform(frame, 'drag', 'Tab'), null)
  assert.deepEqual(frame.position, [0, 0, 0])
})

test('shape Select shortcuts turn around Y without changing legacy Z tilt or part placement', () => {
  const part = builtInPrevisShapes[0].parts[3]
  const rotated = keyboardShapePartTransform(part, 'select', 'ArrowRight')
  assert.ok(rotated)
  assert.ok(Math.abs((rotated.rotationY ?? 0) - Math.PI / 18) < 1e-10)
  assert.equal(rotated.rotation, part.rotation)
  assert.deepEqual(rotated.position, part.position)
  assert.deepEqual(rotated.scale, part.scale)
  assert.equal(part.rotationY, undefined)
  const restored = keyboardShapePartTransform(rotated, 'select', 'ArrowLeft')
  assert.ok(restored && Math.abs(restored.rotationY ?? 0) < 1e-10)
  assert.equal(keyboardShapePartTransform(part, 'select', 'w'), null)
})

test('shape Drag shortcuts reuse Previs movement while preserving both rotation axes', () => {
  const part = { ...builtInPrevisShapes[0].parts[3], rotationY: 0.7 }
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'S']) {
    const moved = keyboardShapePartTransform(part, 'drag', key)
    const expected = keyboardTransform({ position: part.position, rotation: part.rotationY }, 'drag', key)
    assert.ok(moved && expected)
    assert.deepEqual(moved.position, expected.position)
    assert.equal(moved.rotation, part.rotation)
    assert.equal(moved.rotationY, part.rotationY)
  }
  assert.equal(keyboardShapePartTransform({ ...part, position: [100, 0, 0] }, 'drag', 'ArrowRight'), null)
})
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
  assert.equal(previsDocumentSchema.safeParse({ ...document, cameras: [] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, cameras: [{ ...document.cameras[0], keyframes: [{ ...document.cameras[0].keyframes[0], target: document.cameras[0].keyframes[0].position }] }] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, cameras: [document.cameras[0], document.cameras[0]] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, cameras: [{ ...document.cameras[0], keyframes: [{ ...document.cameras[0].keyframes[0], time: 241 }] }] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, activeCameraId: 'missing' }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, actors: [document.actors[0], document.actors[0]] }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...document, actors: [{ ...document.actors[0], keyframes: [{ ...document.actors[0].keyframes[0], position: [Infinity, 0, 0] }] }] }).success, false)
})

test('starter shapes validate as unique bounded primitive compositions', () => {
  for (const shape of builtInPrevisShapes) assert.ok(previsShapeDefinitionSchema.safeParse(shape).success)
  const shape = builtInPrevisShapes[0]
  assert.equal(previsShapeDefinitionSchema.safeParse({
    ...shape, parts: [...shape.parts, { ...shape.parts[0], id: shape.parts[1].id }],
  }).success, false)
  assert.equal(previsShapeDefinitionSchema.safeParse({
    ...shape, parts: [{ ...shape.parts[0], kind: 'unknown' }],
  }).success, false)
})

test('shape serialization preserves optional Y rotation without reinterpreting legacy Z rotation', () => {
  const legacy = builtInPrevisShapes[0]
  assert.deepEqual(previsShapeDefinitionSchema.parse(JSON.parse(JSON.stringify(legacy))), legacy)
  const shape = { ...legacy, parts: legacy.parts.map((part) => ({ ...part, rotationY: 2 * Math.PI / 3 })) }
  const document = createPrevisDocument(scene)
  document.actors[2] = { ...document.actors[2], kind: 'custom', customShape: shape }
  const restored = previsDocumentSchema.parse(JSON.parse(JSON.stringify(document)))
  assert.deepEqual(restored.actors[2].customShape, shape)
  for (const rotationY of [NaN, Infinity, 101 * Math.PI]) {
    assert.equal(previsShapeDefinitionSchema.safeParse({
      ...shape, parts: [{ ...shape.parts[0], rotationY }],
    }).success, false)
  }
})

test('legacy single-camera documents migrate to a named active camera', () => {
  const document = createPrevisDocument(scene)
  const legacy = {
    version: 1, duration: document.duration, aspect: document.aspect,
    actors: document.actors.map(({ scale: _scale, ...actor }) => actor),
    camera: document.cameras[0].keyframes,
  }
  const parsed = previsDocumentSchema.parse(legacy)
  assert.equal(parsed.version, 3)
  assert.equal(parsed.activeCameraId, 'camera-1')
  assert.deepEqual(parsed.cameras, [{ id: 'camera-1', name: 'Camera 1', keyframes: legacy.camera }])
  assert.deepEqual(parsed.actors.map((actor) => actor.scale), [[1, 1, 1], [1, 1, 1], [1, 1, 1]])
  assert.deepEqual(parsed.shots, [{ id: 'shot-1', cameraId: 'camera-1', start: 0, end: 240, description: '' }])
})

test('version-2 migration retains all cameras and uses the formerly active camera for the whole scene', () => {
  const document = createPrevisDocument(scene)
  const { shots: _shots, ...withoutShots } = document
  const camera = { ...document.cameras[0], id: 'camera-2', name: 'Reverse' }
  const old = { ...withoutShots, version: 2, cameras: [...document.cameras, camera], activeCameraId: camera.id }
  const migrated = previsDocumentSchema.parse(old)
  assert.deepEqual(migrated.cameras, old.cameras)
  assert.deepEqual(migrated.shots, [{ id: 'shot-1', cameraId: camera.id, start: 0, end: scene.duration, description: '' }])
  assert.equal(previsDocumentSchema.safeParse({ ...old, activeCameraId: 'missing' }).success, false)
  assert.equal(previsDocumentSchema.safeParse({ ...withoutShots, version: 3 }).success, false)
})

test('shot cuts choose the program camera at exact boundaries, independent of the editing selection', () => {
  const document = createPrevisDocument(scene)
  const camera = { ...document.cameras[0], id: 'reverse', name: 'Reverse' }
  document.cameras.push(camera)
  document.activeCameraId = camera.id
  const cut = splitPrevisShot(document, 10, 'shot-2')
  assert.equal(programCameraAtTime(cut, 9.999).id, 'camera-1')
  assert.equal(programCameraAtTime(cut, 10).id, 'reverse')
  assert.equal(programCameraAtTime(cut, 240).id, 'reverse')
  assert.equal(shotAtTime(cut, 0).id, 'shot-1')
  assert.equal(programCameraAtTime({ ...cut, activeCameraId: 'camera-1' }, 15).id, 'reverse')
  assert.equal(document.shots.length, 1)
  assert.throws(() => splitPrevisShot(cut, 10, 'duplicate-cut'), /inside a shot/)
  assert.throws(() => splitPrevisShot(cut, 240, 'after-end'), /inside a shot/)
  assert.deepEqual(previsDocumentSchema.parse(JSON.parse(JSON.stringify(cut))), cut)
})

test('moving and removing cuts preserves continuous coverage without mutating saved shots', () => {
  const document = splitPrevisShot(splitPrevisShot(createPrevisDocument(scene), 10, 'middle'), 20, 'last')
  const moved = movePrevisCut(document, 'middle', 12)
  assert.deepEqual(moved.shots.map(({ start, end }) => [start, end]), [[0, 12], [12, 20], [20, 240]])
  assert.deepEqual(document.shots.map(({ start, end }) => [start, end]), [[0, 10], [10, 20], [20, 240]])
  assert.throws(() => movePrevisCut(document, 'middle', 20))
  assert.throws(() => movePrevisCut(document, 'shot-1', 5), /Only cuts/)
  assert.deepEqual(removePrevisShot(document, 'middle').shots.map(({ start, end }) => [start, end]), [[0, 20], [20, 240]])
  assert.deepEqual(removePrevisShot(document, 'shot-1').shots.map(({ start, end }) => [start, end]), [[0, 20], [20, 240]])
  assert.deepEqual(removePrevisShot(document, 'last').shots.map(({ start, end }) => [start, end]), [[0, 10], [10, 240]])
  assert.throws(() => removePrevisShot(createPrevisDocument(scene), 'shot-1'), /at least one shot/)
})

test('shot tracks reject gaps, overlaps, missing cameras, duplicate IDs and invalid durations', () => {
  const document = splitPrevisShot(createPrevisDocument(scene), 10, 'shot-2')
  const invalid = [
    [],
    [{ ...document.shots[0], start: 1 }, document.shots[1]],
    [document.shots[0], { ...document.shots[1], start: 11 }],
    [document.shots[0], { ...document.shots[1], start: 9 }],
    [document.shots[0], { ...document.shots[1], end: 241 }],
    [document.shots[0], { ...document.shots[1], end: 10 }],
    [document.shots[0], { ...document.shots[1], cameraId: 'missing' }],
    [document.shots[0], { ...document.shots[1], id: document.shots[0].id }],
    [document.shots[1], document.shots[0]],
  ]
  for (const shots of invalid) assert.equal(previsDocumentSchema.safeParse({ ...document, shots }).success, false)
})

test('camera movement intervals retain earlier and later keyframes and hold after the final movement', () => {
  const document = createPrevisDocument(scene)
  const camera = document.cameras[0]
  const later = { ...camera.keyframes[0], time: 30, focalLength: 85 }
  const track = { ...camera, keyframes: [...camera.keyframes, later] }
  const moved = cameraMovementInterval(track, 'dolly-in', 5, 10)
  assert.deepEqual(moved.keyframes.map((frame) => frame.time), [0, 5, 10, 30])
  assert.deepEqual(moved.keyframes[0], camera.keyframes[0])
  assert.deepEqual(moved.keyframes[3], later)
  assert.deepEqual(sampleCamera(moved.keyframes, 5), sampleCamera(track.keyframes, 5))
  assert.deepEqual(track.keyframes.map((frame) => frame.time), [0, 30])
  const lastMovement = cameraMovementInterval(camera, 'track-left', 5, 10)
  assert.deepEqual(sampleCamera(lastMovement.keyframes, 15).position, sampleCamera(lastMovement.keyframes, 10).position)
  assert.throws(() => cameraMovementInterval(camera, 'static', 10, 5), /end after/)
})

test('camera movement presets create bounded camera tracks with non-degenerate framing', () => {
  const frame: CameraFrame = { time: 5, position: [0, 2, 8], target: [0, 1, 0], focalLength: 35 }
  for (const movement of ['dolly-in', 'dolly-out', 'pan-left', 'pan-right', 'track-left', 'track-right'] as const) {
    const result = cameraMovementFrames(movement, frame, 5, 20)
    assert.deepEqual(result.map((keyframe) => keyframe.time), [5, 20])
    assert.ok(result[1].position.some((value, index) => Math.abs(value - result[1].target[index]) > 0.0001))
  }
  assert.deepEqual(cameraMovementFrames('static', frame, 5, 20).map((keyframe) => keyframe.time), [5, 20])
  assert.deepEqual(cameraMovementFrames('dolly-in', frame, 20, 20).map((keyframe) => keyframe.time), [20])
})

test('actor waypoints face the direction of their traversal', () => {
  const first: ActorFrame = { time: 0, position: [0, 0, 0], rotation: 0, pose: 'walk' }
  const next: ActorFrame = { time: 5, position: [4, 0, 0], rotation: 0, pose: 'walk' }
  assert.equal(orientActorFrameAlongPath([first], next).rotation, Math.PI / 2)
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

test('preview context includes scene visual plans and resolves voice-over aliases to the existing cast member', () => {
  const lena: CharacterRecord = {
    id: 'lena', scriptId: 'project', episodeId: null, position: 0, name: 'LENA', aliases: ['Operator'],
    category: 'main', gender: '', age: '', description: 'An analyst', height: '', build: '', mannerisms: '',
    photoUrl: null, voiceUrl: null,
  }
  const input: SceneView = {
    ...sourceScene, visualBlueprint: { environment: 'Flickering corridor', shotBreakdown: 'Cut to the control room' },
    dialogueCues: [{ ...sourceScene.dialogueCues[0], speaker: 'Operator', extension: 'V.O.' }],
  }
  const result = toPrevisScene(input, project, [lena])
  assert.deepEqual(result.cast.map((item) => item.id), ['lena'])
  assert.equal(result.cast[0].description, 'An analyst')
  assert.equal(result.dialogue[0].characterId, 'lena')
  assert.equal(result.dialogue[0].extension, 'V.O.')
  assert.equal(result.visualBlueprint?.shotBreakdown, 'Cut to the control room')
  assert.throws(() => toPrevisScene(input, project, [lena, { ...lena, id: 'other' }]), /More than one character/)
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

function stairTraversalFixture() {
  const document = createPrevisDocument(scene)
  const camera = document.cameras[0]
  camera.keyframes.push({ ...camera.keyframes[0], time: 20, position: [3, 4, 8] })
  document.cameras.push({ ...camera, id: 'reverse', name: 'Reverse' })
  document.shots = [
    { ...document.shots[0], end: 10 },
    { id: 'reverse-shot', cameraId: 'reverse', start: 10, end: document.duration, description: 'Existing reverse.' },
  ]
  document.actors[0].keyframes.push({ ...document.actors[0].keyframes[0], time: 20, position: [4, 0, 0] })
  document.actors.push({
    id: 'stairs', name: 'Spiral Staircase', kind: 'custom', color: '#765432', scale: [2, 3, 4],
    keyframes: [{ time: 0, position: [10, 2, 20], rotation: Math.PI / 2, pose: 'stand' }],
    customShape: {
      ...builtInPrevisShapes[0], name: 'Staircase',
      parts: ([[1, 0.1, 0], [0, 0.3, -1], [-1, 0.5, 0]] satisfies Vector3[]).map((position, index) => ({
        ...builtInPrevisShapes[0].parts[0], id: `step-${index}`, name: `Step ${index + 1}`,
        kind: 'box', position, rotation: 0,
        scale: [1.5, 0.25, 1], color: '#765432',
      })),
    },
  })
  const motion = stairTraversalSchema.parse({
    actorId: document.actors[0].id, stairsId: 'stairs', cameraId: camera.id,
    start: 5, end: 11, gait: 'run', direction: 'up', cameraStyle: 'low-rear-follow',
  })
  return { document, motion }
}

test('stair choreography follows transformed tread tops with a synchronized low rear camera and scoped shots', () => {
  const { document, motion } = stairTraversalFixture()
  const original = structuredClone(document)
  const next = planStairTraversal(document, motion)
  const frames = next.actors[0].keyframes.filter((frame) => frame.time >= 5 && frame.time <= 11)
  const expected = [[10, 2.6, 18], [6, 3.2, 20], [10, 3.8, 22]]
  assert.equal(frames.length, 4)
  frames.slice(1).forEach((frame, index) => {
    frame.position.forEach((value, axis) => assert.ok(Math.abs(value - expected[index][axis]) < 1e-9))
  })
  assert.ok(frames.slice(0, -1).every((frame) => frame.pose === 'run'))
  assert.equal(sampleActor(next.actors[0].keyframes, 11).pose, 'stand')
  for (const frame of frames) {
    const camera = sampleCamera(next.cameras[0].keyframes, frame.time)
    const offset = camera.position.map((value, axis) => value - frame.position[axis])
    assert.ok(offset[0] * Math.sin(frame.rotation) + offset[2] * Math.cos(frame.rotation) < -1)
    assert.ok(camera.position[1] < camera.target[1])
    assert.equal(camera.target[0], frame.position[0])
    assert.equal(camera.target[2], frame.position[2])
    assert.ok(Math.abs(camera.target[1] - frame.position[1] - 1.15) < 1e-9)
    const distance = Math.hypot(offset[0], offset[2])
    const pitch = Math.atan2(camera.target[1] - camera.position[1], distance)
    const halfFov = previewFov(camera.focalLength, next.aspect) * Math.PI / 360
    for (const height of [0, 1.9]) {
      assert.ok(Math.abs(Math.atan2(frame.position[1] + height - camera.position[1], distance) - pitch) < halfFov,
        'The follow camera must include the character feet and head, not just a cropped torso.')
    }
  }
  assert.equal(shotAtTime(next, 5).cameraId, motion.cameraId)
  assert.equal(shotAtTime(next, 10.5).cameraId, motion.cameraId)
  assert.equal(shotAtTime(next, 11).cameraId, 'reverse')
  assert.equal(shotAtTime(next, 11).description, 'Existing reverse.')
  assert.deepEqual(next.actors[0].keyframes.filter((frame) => frame.time < 5 || frame.time > 11), original.actors[0].keyframes)
  assert.deepEqual(next.cameras[0].keyframes.filter((frame) => frame.time < 5 || frame.time > 11), original.cameras[0].keyframes)
  assert.deepEqual(next.actors.slice(1), original.actors.slice(1))
  assert.deepEqual(next.cameras[1], original.cameras[1])
  assert.deepEqual(document, original)
  assert.deepEqual(previsDocumentSchema.parse(JSON.parse(JSON.stringify(next))), next)
})

test('stair choreography supports a full 48-part staircase without truncating the climb', () => {
  const { document, motion } = stairTraversalFixture()
  const shape = document.actors.at(-1)!.customShape!
  const base = shape.parts[0]
  shape.parts = Array.from({ length: 48 }, (_, index) => ({
    ...base, id: `step-${index}`,
    position: [0.7 * Math.cos(index * Math.PI / 24), 0.08 + index * 0.18, -0.7 * Math.sin(index * Math.PI / 24)] satisfies Vector3,
    rotationY: index * Math.PI / 24,
  }))
  const result = parsePrevisEdit(JSON.stringify({ traversal: motion, reply: 'Climb all the steps.' }), document, scene)
  const frames = result.document.actors[0].keyframes.filter((frame) => frame.time >= 5 && frame.time <= 11)
  assert.equal(frames.length, 49)
  assert.equal(frames.at(-1)?.time, 11)
  assert.equal(frames.at(-1)?.pose, 'stand')
  assert.equal(result.document.actors.at(-1)?.customShape?.parts.length, 48)
})

test('stair choreography rejects missing objects, moving or invalid treads, invalid intervals and camera bounds', () => {
  const { document, motion } = stairTraversalFixture()
  assert.throws(() => planStairTraversal(document, { ...motion, actorId: 'missing' }), /existing character/)
  assert.throws(() => planStairTraversal(document, { ...motion, stairsId: 'missing' }), /existing character/)
  assert.throws(() => planStairTraversal(document, { ...motion, cameraId: 'missing' }), /existing character/)
  assert.throws(() => planStairTraversal(document, { ...motion, end: motion.start }), /end after/)
  assert.throws(() => planStairTraversal(document, { ...motion, end: 241 }), /within the scene/)
  assert.throws(() => planStairTraversal(document, { ...motion, end: motion.start + 0.002 }), /Allow more time/)
  const moving = structuredClone(document)
  moving.actors.at(-1)!.keyframes.push({ ...moving.actors.at(-1)!.keyframes[0], time: 11, position: [11, 2, 20] })
  assert.throws(() => planStairTraversal(moving, motion), /stationary/)
  const invalid = structuredClone(document)
  invalid.actors.at(-1)!.customShape!.parts[0].rotation = Math.PI / 4
  assert.throws(() => planStairTraversal(invalid, motion), /horizontal box treads/)
  const outside = structuredClone(document)
  outside.actors.at(-1)!.keyframes[0].position = [100, 2, 20]
  assert.throws(() => planStairTraversal(outside, motion), /scene bounds/)
  const full = structuredClone(document)
  full.shots = Array.from({ length: 500 }, (_, index) => ({
    ...document.shots[0], id: `shot-${index}`, start: index * full.duration / 500, end: (index + 1) * full.duration / 500,
  }))
  assert.throws(() => planStairTraversal(full, motion), /scene shot limit/)
  assert.throws(() => parsePrevisEdit(JSON.stringify({ error: 'Place a staircase first.' }), document, scene), /Place a staircase first/)
})

test('scene AI uses a concise stair action instead of regenerating the saved shape or inventing a route', async (t) => {
  const { document, motion } = stairTraversalFixture()
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document, prompt: 'Run up the stairs with a low camera following my back.', history: [], playheadTime: 5,
  })
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    assert.match(body.messages[0].content, /"traversal"/)
    assert.ok(body.messages.at(-1)?.content.includes('"stairs"'))
    return new Response(JSON.stringify({ choices: [{ message: {
      content: JSON.stringify({ traversal: motion, reply: 'Running up the stairs from 5 to 11 seconds, filmed from low behind.' }),
    } }] }))
  })
  const result = await editPrevis(scene, request, [aiConfig])
  assert.equal(result.kind, 'ai-edit')
  assert.ok(result.document.actors[0].keyframes.some((frame) => frame.pose === 'run'))
  assert.deepEqual(result.document.actors.at(-1)?.customShape, document.actors.at(-1)?.customShape)
  assert.equal(shotAtTime(result.document, 10.5).cameraId, motion.cameraId)
})

test('multi-shot hallway requests use general scene editing despite earlier stair chat and accept a retimed plan', async (t) => {
  const input = { ...scene, cast: [{ id: 'soldier', name: 'SOLDIER' }] }
  const current = createPrevisDocument(input)
  const document = structuredClone(current)
  document.duration = 48
  const descriptions = [
    'Feet close-up tracking up to waist and pulling out during brisk hallway walk.',
    'Front view: stop at door; breathing approximated by a held pose.',
    'Hand and badge insert at security reader; gripping and scanning are proxy blocking.',
    'Rear view: enter and close door.',
    'Front view: pause against door; leaning and breathing are approximated.',
    'Lateral tracking while sprinting to neural device on table.',
    'Rear view orbiting around the right to front at table; chip placement is approximate.',
  ]
  document.cameras = descriptions.map((description, index) => ({
    id: index === 0 ? current.cameras[0].id : `coverage-${index}`,
    name: description.slice(0, 60),
    keyframes: [
      { time: 0, position: [index, 0.3 + index * 0.2, 4], target: [0, 0.2 + index * 0.2, 0], focalLength: 50 },
      { time: 48, position: [index + 1, 1.5, 6], target: [0, 1.1, 2], focalLength: 35 },
    ],
  }))
  const cuts = [0, 9, 14, 18, 24, 29, 37, 48]
  document.shots = descriptions.map((description, index) => ({
    id: `beat-${index}`, cameraId: document.cameras[index].id, start: cuts[index], end: cuts[index + 1], description,
  }))
  document.actors[0].keyframes = [
    { time: 0, position: [0, 0, -4], rotation: 0, pose: 'walk' },
    { time: 9, position: [0, 0, 0], rotation: 0, pose: 'stand' },
    { time: 18, position: [0, 0, 0], rotation: 0, pose: 'walk' },
    { time: 24, position: [0, 0, 2], rotation: Math.PI, pose: 'stand' },
    { time: 29, position: [0, 0, 2], rotation: 0, pose: 'run' },
    { time: 37, position: [0, 0, 6], rotation: 0, pose: 'stand' },
  ]
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document: current, playheadTime: 200,
    prompt: 'The scene starts with the soldier brisk walking in the hallway. Close up on feet, tracking up to his waist as the camera pans out. He stops at a door; cut to front view breathing, then hand catching and scanning security badge. Cut to back as he opens and closes the door, then front as he leans against it. Pan sideways tracking his sprint to the neural device on a table. Cut to back and slowly orbit on his right to front as he fixes a sensory chip on his temple. Adjust the duration of this scene. Add cameras if needed.',
    history: [
      { role: 'user', content: 'Run up the spiral staircase with the camera following.' },
      { role: 'assistant', content: 'Place a staircase first.' },
    ],
  })
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    const system = body.messages[0].content
    assert.doesNotMatch(system, /staircase|"traversal"/i)
    assert.match(system, /LATEST writer request determines the task/)
    assert.match(system, /When asked, choose a practical duration/)
    assert.match(system, /implement every requested beat in order/)
    assert.equal(body.messages.at(-1)?.content.includes(request.prompt), true)
    return new Response(JSON.stringify({ choices: [{ message: {
      content: JSON.stringify({ document, reply: 'Retimed to 48 seconds with seven shots. Hand actions and breathing are approximate.' }),
    } }] }))
  })
  const result = await editPrevis(input, request, [aiConfig])
  assert.equal(mocked.mock.callCount(), 1)
  assert.equal(result.document.duration, 48)
  assert.equal(current.duration, 240)
  assert.equal(result.document.shots.length, 7)
  cuts.slice(0, -1).forEach((time, index) => {
    assert.equal(programCameraAtTime(result.document, time).id, document.cameras[index].id)
  })
  assert.equal(sampleActor(result.document.actors[0].keyframes, 32).pose, 'run')
  assert.equal(result.document.shots.at(-1)?.end, 48)
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...document, cameras: [{ ...document.cameras[0], keyframes: [
      ...document.cameras[0].keyframes, { ...document.cameras[0].keyframes[1], time: 60 },
    ] }, ...document.cameras.slice(1)] }, reply: 'Invalid timing.',
  }), current, input), /Keyframes cannot exceed/)
})

test('unrelated scene requests cannot apply a stale stair traversal returned by the AI', async (t) => {
  const { document, motion } = stairTraversalFixture()
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: {
    content: JSON.stringify({ traversal: motion, reply: 'Climbing again.' }),
  } }] })))
  await assert.rejects(editPrevis(scene, previsAiEditRequestSchema.parse({
    action: 'ai-edit', document, prompt: 'Track the walk through the hallway and cut to the door.',
    history: [], playheadTime: 0,
  }), [aiConfig]), /stair action instead of the requested scene edit/)
})

test('scene AI corrects gaps, overlaps and a stale duration boundary once without changing the original draft', async (t) => {
  const current = createPrevisDocument(scene)
  const original = structuredClone(current)
  const corrected = {
    ...current, duration: 48,
    cameras: [...current.cameras, { ...current.cameras[0], id: 'reverse', name: 'Reverse' }],
    shots: [
      { id: 'walk', cameraId: current.cameras[0].id, start: 0, end: 12, description: 'Walking feet to waist.' },
      { id: 'door', cameraId: 'reverse', start: 12, end: 24, description: 'Door entry.' },
      { id: 'device', cameraId: current.cameras[0].id, start: 24, end: 48, description: 'Sprint to device.' },
    ],
  }
  const invalid = {
    ...corrected,
    shots: corrected.shots.map((shot, index) => ({
      ...shot, start: index === 1 ? 13 : index === 2 ? 23 : 0, end: index === 2 ? 240 : shot.end,
    })),
  }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    calls++
    if (calls === 2) {
      const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
      const correction = body.messages.at(-1)?.content ?? ''
      assert.match(correction, /Shot 2 starts at 13s but shot 1 ends at 12s/)
      assert.match(correction, /Shot 3 starts at 23s but shot 2 ends at 24s/)
      assert.match(correction, /final shot ends at 240s.*document.duration=48s/)
      assert.match(correction, /Preserve all requested beats/)
      assert.equal(JSON.parse(body.messages.at(-2)!.content).document.duration, 48)
    }
    return new Response(JSON.stringify({ choices: [{ message: {
      content: JSON.stringify({ document: calls === 1 ? invalid : corrected, reply: 'Three timed shots over 48 seconds.' }),
    } }] }))
  })
  const result = await editPrevis(scene, previsAiEditRequestSchema.parse({
    action: 'ai-edit', document: current, prompt: 'Walk to the door then sprint to the device. Adjust duration and add cuts.',
    history: [], playheadTime: 0,
  }), [aiConfig])
  assert.equal(calls, 2)
  assert.deepEqual(result.document.shots, corrected.shots)
  assert.equal(result.document.duration, 48)
  assert.equal(programCameraAtTime(result.document, 12).id, 'reverse')
  assert.deepEqual(current, original)
})

test('scene AI extends only an otherwise valid uncovered tail and reports the adjustment without another provider call', async (t) => {
  const current = createPrevisDocument(scene)
  const document = {
    ...current, duration: 72,
    shots: [
      { ...current.shots[0], end: 30 },
      { ...current.shots[0], id: 'ending', start: 30, end: 60 },
    ],
  }
  const original = structuredClone(document)
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: {
    content: JSON.stringify({ document, reply: 'Created the requested sequence.' }),
  } }] })))
  const result = await editPrevis(scene, previsAiEditRequestSchema.parse({
    action: 'ai-edit', document: current, prompt: 'Create a 72-second sequence.', history: [], playheadTime: 0,
  }), [aiConfig])
  assert.equal(mocked.mock.callCount(), 1)
  assert.equal(result.document.duration, 72)
  assert.deepEqual(result.document.shots, [document.shots[0], { ...document.shots[1], end: 72 }])
  assert.deepEqual(result.document.actors, current.actors)
  assert.deepEqual(result.document.cameras, current.cameras)
  assert.match(result.reply, /extended the final camera shot from 60s to 72s/)
  assert.equal(programCameraAtTime(result.document, 71).id, current.cameras[0].id)
  assert.deepEqual(document, original)
  const parse = (value: unknown) => parsePrevisEdit(JSON.stringify({ document: value, reply: 'Sequence.' }), current, scene)
  assert.throws(() => parse({ ...document, shots: [document.shots[0], { ...document.shots[1], start: 31 }] }), /boundaries must match/)
  assert.throws(() => parse({ ...document, shots: [document.shots[0], { ...document.shots[1], start: 29 }] }), /boundaries must match/)
  assert.throws(() => parse({ ...document, shots: [document.shots[0], { ...document.shots[1], end: 80 }] }), /final shot ends at 80s/)
  assert.throws(() => parse({ ...document, cameras: [{ ...document.cameras[0], keyframes: [
    document.cameras[0].keyframes[0], { ...document.cameras[0].keyframes[0], time: 73 },
  ] }] }), /invalid scene edit/)
  assert.throws(() => parse({ ...document, actors: [] }), /changed the scene cast/)
})

test('scene AI stops after one invalid correction and does not retry explicit modeling refusals', async (t) => {
  const document = createPrevisDocument(scene)
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document, prompt: 'Add camera cuts.', history: [], playheadTime: 0,
  })
  let refusal = false
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: {
    content: JSON.stringify(refusal ? { error: 'Select the intended character first.' } : {
      document: { ...document, shots: [{ ...document.shots[0], start: 1 }] }, reply: 'Invalid start.',
    }),
  } }] })))
  await assert.rejects(editPrevis(scene, request, [aiConfig]), /Shot 1 starts at 1s/)
  assert.equal(mocked.mock.callCount(), 2)
  refusal = true
  await assert.rejects(editPrevis(scene, request, [aiConfig]), /Select the intended character first/)
  assert.equal(mocked.mock.callCount(), 3)
})

test('AI shape building sends the current draft and follow-up history and returns editable primitives', async (t) => {
  const draft = { name: '', category: 'prop' as const, parts: [builtInPrevisShapes[0].parts[0]] }
  const shape = {
    name: 'Coconut tree', category: 'prop',
    parts: [
      { ...draft.parts[0], id: 'trunk', name: 'Trunk', kind: 'cylinder', position: [0, 1.5, 0], scale: [0.3, 3, 0.3], color: '#765432' },
      { ...draft.parts[0], id: 'leaf', name: 'Frond', kind: 'cone', position: [0, 3.2, 0.8], scale: [0.3, 2, 0.1], rotation: Math.PI / 2, rotationY: Math.PI / 2, color: '#228844' },
    ],
  }
  const request = previsAiShapeEditRequestSchema.parse({
    action: 'ai-shape-edit', draft, prompt: 'Make me a coconut tree.',
    history: [{ role: 'user', content: 'Use brown and green parts.' }],
  })
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { role: string; content: string }[] }
    assert.match(body.messages[0].content, /1 to 48 parts/)
    assert.match(body.messages[0].content, /geometry CENTERS/)
    assert.match(body.messages[0].content, /rotationY is yaw/)
    assert.deepEqual(body.messages[1], request.history[0])
    assert.match(body.messages[2].content, /Make me a coconut tree/)
    assert.ok(body.messages[2].content.includes(JSON.stringify(draft)))
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ shape, reply: 'Built an editable tree.' }) } }] }))
  })
  assert.deepEqual(await editPrevisShape(request, [aiConfig]), {
    kind: 'ai-shape-edit', shape, reply: 'Built an editable tree.',
  })
  assert.equal(mocked.mock.callCount(), 1)
  assert.equal(draft.name, '')
  assert.equal(draft.parts.length, 1)
})

test('AI shape output rejects malformed, duplicate, unsupported, or oversized parts without replacing the draft', () => {
  const shape = { name: 'Tree', category: 'prop', parts: builtInPrevisShapes[0].parts }
  const parse = (value: unknown) => parsePrevisShapeEdit(JSON.stringify({ shape: value, reply: 'Updated.' }))
  assert.throws(() => parsePrevisShapeEdit('not JSON'), /readable shape/)
  assert.throws(() => parse({ code: 'createMesh()' }), /invalid shape/)
  assert.throws(() => parse({ ...shape, parts: [] }), /invalid shape/)
  assert.throws(() => parse({ ...shape, parts: [shape.parts[0], shape.parts[0]] }), /unique/)
  assert.throws(() => parse({ ...shape, parts: [{ ...shape.parts[0], kind: 'mesh' }] }), /invalid shape/)
  assert.throws(() => parse({ ...shape, parts: [{ ...shape.parts[0], position: [101, 0, 0] }] }), /invalid shape/)
  const parts = Array.from({ length: 48 }, (_, index) => ({ ...shape.parts[0], id: `part-${index}` }))
  assert.equal(parse({ ...shape, parts }).shape.parts.length, 48)
  assert.throws(() => parse({ ...shape, parts: [...parts, { ...parts[0], id: 'part-49' }] }), /invalid shape/)
  assert.equal(previsAiShapeEditRequestSchema.safeParse({
    action: 'ai-shape-edit', draft: shape, prompt: ' ', history: [],
  }).success, false)
})

test('AI shape building surfaces missing configuration and provider failures', async (t) => {
  const request = previsAiShapeEditRequestSchema.parse({
    action: 'ai-shape-edit', draft: builtInPrevisShapes[0], prompt: 'Make the trunk taller.', history: [],
  })
  await assert.rejects(editPrevisShape(request, []), (error: unknown) => error instanceof AiError && error.status === 503)
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('insufficient quota', { status: 429 }))
  await assert.rejects(editPrevisShape(request, [aiConfig]), (error: unknown) => error instanceof AiError && error.status === 402)
  assert.equal(mocked.mock.callCount(), 1)
})

test('AI shape building repairs invalid geometry once without silently clamping it', async (t) => {
  const shape = { name: 'Tree', category: 'prop', parts: [builtInPrevisShapes[0].parts[0]] }
  const invalid = { ...shape, parts: [{ ...shape.parts[0], scale: [0.05, 2, 0.1] }] }
  const request = previsAiShapeEditRequestSchema.parse({
    action: 'ai-shape-edit', draft: shape, prompt: 'Make a coconut tree.', history: [],
  })
  let attempts = 0
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { role: string; content: string }[] }
    attempts += 1
    if (attempts === 2) {
      assert.equal(body.messages.at(-2)?.role, 'assistant')
      assert.ok(body.messages.at(-2)?.content.includes('"scale":[0.05,2,0.1]'))
      assert.match(body.messages.at(-1)?.content ?? '', /shape.parts.0.scale.0/)
    }
    return new Response(JSON.stringify({ choices: [{ message: {
      content: JSON.stringify({ shape: attempts === 1 ? invalid : shape, reply: 'Built the tree.' }),
    } }] }))
  })
  assert.deepEqual((await editPrevisShape(request, [aiConfig])).shape, shape)
  assert.equal(mocked.mock.callCount(), 2)
})

test('AI shape building rejects a second invalid result instead of retrying indefinitely', async (t) => {
  const shape = { name: 'Tree', category: 'prop', parts: [builtInPrevisShapes[0].parts[0]] }
  const request = previsAiShapeEditRequestSchema.parse({
    action: 'ai-shape-edit', draft: shape, prompt: 'Make a coconut tree.', history: [],
  })
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ shape: { ...shape, parts: [] }, reply: 'Invalid.' }) } }],
  })))
  await assert.rejects(editPrevisShape(request, [aiConfig]), (error: unknown) => error instanceof AiError && error.status === 422)
  assert.equal(mocked.mock.callCount(), 2)
})

test('AI translation sends the full scene and returns validated character and camera movement', async (t) => {
  const input: PrevisScene = {
    ...scene, action: 'Alex walks to the table.',
    actions: [{ afterCueId: 'cue', text: 'Sam sits down.' }],
    elements: [{ type: 'shot', text: 'Camera tracks Alex.' }],
    dialogue: [{ id: 'cue', speaker: 'Sam', line: 'Come in.', time: 5, delivery: 'quietly', extension: 'O.S.' }],
  }
  const document = createPrevisDocument(input)
  document.actors[0].keyframes.push({ time: 10, position: [3, 0, -2], rotation: 1, pose: 'walk' })
  document.cameras[0].keyframes.push({ time: 10, position: [2, 2, 6], target: [3, 1, -2], focalLength: 50 })
  document.cameras.push({ ...document.cameras[0], id: 'reverse', name: 'Reverse' })
  document.shots = [
    { ...document.shots[0], end: 5 },
    { id: 'reply-shot', cameraId: 'reverse', start: 5, end: document.duration, description: 'Close-up on Sam replying.' },
  ]
  const result = { document, notes: ['Blocking and dialogue timing are approximate.'] }
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[]; response_format: { type: string } }
    assert.deepEqual(JSON.parse(body.messages[1].content), input)
    assert.match(body.messages[0].content, /exact given IDs/)
    assert.match(body.messages[0].content, /version=3/)
    assert.match(body.messages[0].content, /shots array is the hard-cut track/)
    assert.equal(body.response_format.type, 'json_object')
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }))
  })
  assert.deepEqual(await generatePrevis(input, [aiConfig]), result)
  assert.equal(mocked.mock.callCount(), 1)
})

test('voice-over generation requires an editable separate set and an unused optional character camera', () => {
  const input: PrevisScene = {
    ...scene,
    dialogue: [{ id: 'cue', speaker: 'SAM', characterId: 'sam', extension: 'V.O.', line: 'Go.', time: 0 }],
    elements: [{ type: 'intercut', text: 'Cut between the corridor and control room.' }],
  }
  const document = createPrevisDocument(input)
  document.actors[1].keyframes[0].position = [15, 0, 0]
  document.actors.push({
    id: 'control-wall', name: 'Control room wall', kind: 'box', color: '#222222', scale: [5, 3, 0.2],
    keyframes: [{ time: 0, position: [15, 0, -3], rotation: 0, pose: 'stand' }],
  })
  document.cameras.push({
    id: 'sam-option', name: 'Sam - optional V.O. camera',
    keyframes: [{ time: 0, position: [15, 2, 4], target: [15, 1, 0], focalLength: 35 }],
  })
  const voiceoverRooms = [{ actorId: 'sam', cameraId: 'sam-option', roomObjectIds: ['control-wall'], visibleInScript: false }]
  const result = { document, notes: ['Sam has an optional control-room camera.'], voiceoverRooms }
  assert.equal(parsePrevisGeneration(JSON.stringify(result), input).document.cameras[1].name, 'Sam - optional V.O. camera')
  assert.throws(() => parsePrevisGeneration(JSON.stringify({ document, notes: [] }), input), /separate room/)
  assert.throws(() => parsePrevisGeneration(JSON.stringify({
    ...result, voiceoverRooms: [{ ...voiceoverRooms[0], cameraId: document.shots[0].cameraId }],
  }), input), /unused camera/)
  assert.throws(() => parsePrevisGeneration(JSON.stringify({
    ...result, voiceoverRooms: [{ ...voiceoverRooms[0], roomObjectIds: ['missing'] }],
  }), input), /set pieces/)
  assert.throws(() => parsePrevisGeneration(JSON.stringify({
    ...result, document: { ...document, cameras: [document.cameras[0], {
      ...document.cameras[1], keyframes: [{ ...document.cameras[1].keyframes[0], target: [-10, 1, 0] }],
    }] },
  }), input), /placed near/)
  const inFrame = structuredClone(document)
  inFrame.actors[1].keyframes[0].position = [0, 0, 0]
  inFrame.actors.at(-1)!.keyframes[0].position = [0, 0, -3]
  inFrame.cameras[1].keyframes[0].target = [0, 1, 0]
  assert.throws(() => parsePrevisGeneration(JSON.stringify({ ...result, document: inFrame }), input), /program shot/)
  assert.throws(() => parsePrevisGeneration(JSON.stringify({
    ...result, document: inFrame, voiceoverRooms: [{ ...voiceoverRooms[0], visibleInScript: true }],
  }), input), /cite scene action/)
  assert.doesNotThrow(() => parsePrevisGeneration(JSON.stringify({
    ...result, document: inFrame, voiceoverRooms: [{ ...voiceoverRooms[0], visibleInScript: true, visualEvidence: 'Sam appears in the corridor' }],
  }), { ...input, action: 'Sam appears in the corridor.' }))
  const mixed = { ...input, dialogue: [...input.dialogue, { ...input.dialogue[0], id: 'next', extension: '' }] }
  assert.doesNotThrow(() => parsePrevisGeneration(JSON.stringify({ document, notes: [] }), mixed))
})

test('AI scene generation retries an invalid voice-over room once with the validation error', async (t) => {
  const input: PrevisScene = {
    ...scene, dialogue: [{ id: 'cue', speaker: 'Sam', characterId: 'sam', extension: 'VO', line: 'Go.', time: 0 }],
    visualBlueprint: { environment: 'A corridor', shotBreakdown: 'Cut to a control room' },
  }
  const document = createPrevisDocument(input)
  document.actors[0].keyframes.push({ time: 5, position: [-8, 0, 0], rotation: 0, pose: 'stand' })
  document.actors[1].keyframes[0].position = [15, 0, 0]
  document.actors.push({ id: 'wall', name: 'Room wall', kind: 'box', color: '#222222', scale: [5, 3, 0.2],
    keyframes: [{ time: 0, position: [15, 0, -3], rotation: 0, pose: 'stand' }] })
  document.actors.push({ id: 'second-wall', name: 'Second location wall', kind: 'box', color: '#333333', scale: [5, 3, 0.2],
    keyframes: [{ time: 0, position: [-8, 0, -3], rotation: 0, pose: 'stand' }] })
  document.cameras.push({ id: 'voice', name: 'Sam optional',
    keyframes: [{ time: 0, position: [15, 2, 4], target: [15, 1, 0], focalLength: 35 }] })
  document.cameras.push({ id: 'second-room', name: 'Second location',
    keyframes: [{ time: 0, position: [-8, 2, 4], target: [-8, 1, 0], focalLength: 35 }] })
  document.shots = [{ ...document.shots[0], end: 5 },
    { id: 'second-shot', start: 5, end: document.duration, cameraId: 'second-room', description: 'Second location.' }]
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    calls += 1
    assert.match(body.messages[0].content, /spatially separated proxy room/)
    assert.match(body.messages[1].content, /Cut to a control room/)
    if (calls === 2) assert.match(body.messages.at(-1)!.content, /separate room/)
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      document, notes: ['Sam has an optional camera.'],
      ...(calls === 2 ? { voiceoverRooms: [{ actorId: 'sam', cameraId: 'voice', roomObjectIds: ['wall'], visibleInScript: false }] } : {}),
    }) } }] }))
  })
  const generated = await generatePrevis(input, [aiConfig])
  assert.equal(calls, 2)
  assert.equal(generated.document.cameras[1].id, 'voice')
  assert.ok(generated.document.shots.every((shot) => shot.cameraId !== 'voice'))
  assert.equal(programCameraAtTime(generated.document, 0).id, 'camera-1')
  assert.equal(programCameraAtTime(generated.document, 5).id, 'second-room')
  const cut = splitPrevisShot({ ...generated.document, activeCameraId: 'voice' }, 6, 'voice-shot')
  assert.equal(shotAtTime(cut, 6).cameraId, 'voice')
})

test('AI scene edits preserve timed shots and reject old document versions that could discard cuts', () => {
  const current = splitPrevisShot(createPrevisDocument(scene), 10, 'reply-shot')
  const edited = { ...current, actors: current.actors.map((actor) => ({ ...actor, color: '#ffffff' })) }
  const result = parsePrevisEdit(JSON.stringify({ document: edited, reply: 'Updated colors.' }), current, scene)
  assert.deepEqual(result.document.shots, current.shots)
  const { shots: _shots, ...withoutShots } = edited
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...withoutShots, version: 2 }, reply: 'Updated colors.',
  }), current, scene), /invalid scene edit/)
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...edited, shots: [{ ...current.shots[0], cameraId: 'missing' }, current.shots[1]] }, reply: 'Changed camera.',
  }), current, scene), /existing camera/)
})

test('AI output rejects invalid JSON, invented or omitted cast, invalid timing and oversized tracks without defaulting', () => {
  const document = createPrevisDocument(scene)
  const parse = (value: unknown) => parsePrevisGeneration(JSON.stringify({ document: value, notes: [] }), scene)
  assert.throws(() => parsePrevisGeneration('not json', scene), /readable preview JSON/)
  assert.throws(() => parse({ ...document, actors: [] }), /omitted/)
  assert.throws(() => parse({ ...document, actors: [{ ...document.actors[0], id: 'invented' }, document.actors[1]] }), /cast/)
  assert.throws(() => parse({ ...document, duration: 100, shots: [{ ...document.shots[0], end: 100 }] }), /duration/)
  assert.throws(() => parse({ ...document, aspect: 1 }), /frame shape/)
  assert.throws(() => parse({ ...document, cameras: [{ ...document.cameras[0], keyframes: [{ ...document.cameras[0].keyframes[0], time: 241 }] }] }), /invalid 3D plan/)
  assert.throws(() => parse({ ...document, cameras: [{ ...document.cameras[0], keyframes: [{ ...document.cameras[0].keyframes[0], time: 5 }] }] }), /start at zero/)
  assert.throws(() => parse({ ...document, cameras: [{ ...document.cameras[0], keyframes: Array.from({ length: 21 }, (_, time) => ({ ...document.cameras[0].keyframes[0], time })) }] }), /20 keyframes/)
})

test('AI scene edits add scaled proxy shapes, preserve the reference image, and reject destructive or invalid edits', () => {
  const current = createPrevisDocument(scene)
  const referenceImage = 'data:image/jpeg;base64,Zm9v'
  const barCounter = {
    id: 'bar-counter', name: 'Bar counter', kind: 'box' as const, color: '#765432', scale: [8, 1.2, 1] as const,
    keyframes: [{ time: 0, position: [0, 0, -3] as const, rotation: 0, pose: 'stand' as const }],
  }
  const edited = { ...current, actors: [...current.actors, barCounter] }
  const result = parsePrevisEdit(JSON.stringify({ document: edited, reply: 'Added a bar counter.' }), current, scene, referenceImage)
  assert.equal(result.kind, 'ai-edit')
  assert.equal(result.document.actors.at(-1)?.scale[0], 8)
  assert.equal(result.document.environmentReference, referenceImage)
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...current, actors: current.actors.filter((actor) => actor.kind !== 'cast') }, reply: 'Removed cast.',
  }), current, scene), /changed the scene cast/)
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...current, actors: current.actors.filter((actor) => actor.id !== 'prop-0') }, reply: 'Removed an object.',
  }), current, scene), /removed an existing scene object/)
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...edited, aspect: 1 }, reply: 'Changed frame shape.',
  }), current, scene), /frame shape/)
  assert.equal(previsDocumentSchema.safeParse({
    ...current, actors: [{ ...current.actors[0], kind: 'sphere', scale: [0, 1, 1] }],
  }).success, false)
  assert.equal(previsAiEditRequestSchema.safeParse({
    action: 'ai-edit', document: current, prompt: 'Add a bar', history: [], playheadTime: 0, referenceImage,
  }).success, true)
  assert.equal(previsAiEditRequestSchema.safeParse({
    action: 'ai-edit', document: current, prompt: 'Add a bar', history: [], playheadTime: 0, referenceImage: 'https://example.test/image.jpg',
  }).success, false)
})

test('AI scene edits preserve saved custom shape definitions', () => {
  const document = createPrevisDocument(scene)
  const customShape = {
    ...builtInPrevisShapes[0], parts: builtInPrevisShapes[0].parts.map((part) => ({ ...part, rotationY: 0.4 })),
  }
  const actors = [...document.actors]
  const propIndex = actors.findIndex((actor) => actor.kind !== 'cast')
  const prop = actors[propIndex]
  assert.ok(prop)
  actors[propIndex] = { ...prop, kind: 'custom', customShape }
  const current = { ...document, actors }
  const preserved = parsePrevisEdit(JSON.stringify({ document: current, reply: 'Kept the saved shape.' }), current, scene)
  assert.deepEqual(preserved.document.actors.find((actor) => actor.id === prop.id)?.customShape, customShape)

  const alteredActors = current.actors.map((actor) => actor.kind === 'custom' && actor.customShape
    ? { ...actor, customShape: { ...actor.customShape, name: 'Altered shape' } }
    : actor)
  assert.throws(() => parsePrevisEdit(JSON.stringify({
    document: { ...current, actors: alteredActors }, reply: 'Changed the shape.',
  }), current, scene), /changed a saved shape definition/)
})

test('AI scene edits send chat history and an uploaded image to the configured vision model', async (t) => {
  const current = createPrevisDocument(scene)
  const referenceImage = 'data:image/jpeg;base64,Zm9v'
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document: current, prompt: 'Build a bar around the actors.',
    history: [{ role: 'user', content: 'Make it cozy.' }, { role: 'assistant', content: 'I can do that.' }],
    playheadTime: 5, referenceImage,
  })
  const result = { document: current, reply: 'Added an approximate bar environment.' }
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { role: string; content: string | { type: string; image_url?: { url: string } }[] }[] }
    assert.equal(body.messages[1].content, 'Make it cozy.')
    assert.equal(body.messages[2].content, 'I can do that.')
    const parts = body.messages[3].content as { type: string; text?: string; image_url?: { url: string } }[]
    assert.equal(parts[0].type, 'text')
    assert.match(parts[0].text ?? '', /Build a bar around the actors/)
    assert.deepEqual(parts[1], { type: 'image_url', image_url: { url: referenceImage } })
    assert.match(body.messages[0].content as string, /editable 3D set/)
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }))
  })
  const edited = await editPrevis(scene, request, [aiConfig])
  assert.equal(edited.reply, result.reply)
  assert.equal(edited.document.environmentReference, referenceImage)
  assert.equal(mocked.mock.callCount(), 1)
})

test('AI scene edits explain when the configured model cannot accept images', async (t) => {
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit', document: createPrevisDocument(scene), prompt: 'Build from this reference.',
    history: [], playheadTime: 0, referenceImage: 'data:image/jpeg;base64,Zm9v',
  })
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('image input not supported', { status: 400 }))
  await assert.rejects(editPrevis(scene, request, [aiConfig]), (error: unknown) =>
    error instanceof AiError && error.status === 422 && /vision-capable model/.test(error.message))
  assert.equal(mocked.mock.callCount(), 1)
})

test('AI scene edits include chat history when enforcing the request size limit', async (t) => {
  const request = previsAiEditRequestSchema.parse({
    action: 'ai-edit',
    document: createPrevisDocument(scene),
    prompt: 'Add a bar.',
    history: Array.from({ length: 12 }, (_, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant', content: 'x'.repeat(3000),
    })),
    playheadTime: 0,
  })
  const oversizedScene = {
    ...scene,
    dialogue: Array.from({ length: 10 }, (_, index) => ({
      id: `cue-${index}`, speaker: 'Alex', line: 'x'.repeat(9000), time: index,
    })),
  }
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('unexpected request'))
  await assert.rejects(editPrevis(oversizedScene, request, [aiConfig]), (error: unknown) =>
    error instanceof AiError && error.status === 413)
  assert.equal(mocked.mock.callCount(), 0)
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
