import assert from 'node:assert/strict'
import test from 'node:test'
import { compileDirectionPrevis } from '../shared/direction-previs'
import { directionPlanSchema, directionSourceEntries, validateDirectionPlan, type DirectionPlan } from '../shared/scene-direction'
import { sampleActor, sampleCamera, type PrevisScene } from '../shared/previs'

const scene: PrevisScene = {
  id: 'hallway-scene',
  title: 'The Handoff',
  location: 'Abandoned station',
  action: 'Alex crosses the hallway and finds Bea waiting by the door.',
  locationDescription: 'A long concrete corridor with a red exit sign.',
  duration: 90,
  cameraLabel: 'A camera',
  lensLabel: '35mm',
  focalLength: 35,
  aspect: 16 / 9,
  cast: [
    { id: 'alex', name: 'Alex' },
    { id: 'bea', name: 'Bea' },
    { id: 'voice', name: 'Dispatcher' },
  ],
  props: ['Envelope'],
  dialogue: [
    { id: 'line-1', speaker: 'Dispatcher (V.O.)', characterId: 'voice', line: 'The platform is clear.', extension: 'V.O.', time: 12 },
  ],
  actions: [{ afterCueId: null, text: 'Alex pauses beneath the exit sign.' }],
  elements: [{ type: 'subheader', text: 'INT. STATION HALLWAY - NIGHT' }],
  visualBlueprint: { lighting: 'One flickering fluorescent strip.' },
}

function makePlan(): DirectionPlan {
  const sourceId = 'scene:action'
  return directionPlanSchema.parse({
    version: 1,
    tone: 'Tense but restrained',
    objective: 'Show Alex deciding whether to trust Bea.',
    viewpoint: 'Stay with Alex until the handoff.',
    rationale: 'The delayed reveal keeps the exchange uncertain.',
    notes: ['Keep the hallway sparse.'],
    beats: Array.from({ length: 7 }, (_, index) => ({
      id: `beat-${index + 1}`,
      sourceIds: [sourceId],
      description: `Hallway action beat ${index + 1}.`,
      essential: true,
      locked: index === 0,
    })),
    locations: [
      { id: 'hall', name: 'Station hallway', center: [0, 0, 0], inferred: false },
      { id: 'platform', name: 'Platform', center: [50, 0, 0], inferred: true },
    ],
    blocking: [
      { actorId: 'alex', locationId: 'hall', position: [0, 0, 0], waypoints: [[2, 0, 0], [4, 0, 0]] },
      { actorId: 'bea', locationId: 'hall', position: [5, 0, 0], waypoints: [] },
      { actorId: 'voice', locationId: 'platform', position: [50, 0, 0], waypoints: [] },
    ],
    props: [
      { id: 'envelope', name: 'Envelope', kind: 'box', locationId: 'hall', position: [4, 0, 1], scale: [0.4, 0.1, 0.3] },
    ],
    shots: [
      { id: 'shot-1', beatIds: ['beat-1'], subjectId: 'alex', description: 'Establish the corridor.', purpose: 'Orient the audience.', framing: 'wide', angle: 'eye', movement: 'static', duration: 8, lens: 35, locked: true },
      { id: 'shot-2', beatIds: ['beat-2'], subjectId: 'alex', description: 'Follow Alex.', purpose: 'Keep the choice with Alex.', framing: 'medium', angle: 'eye', movement: 'track', duration: 9, lens: 40, locked: false },
      { id: 'shot-3', beatIds: ['beat-3'], subjectId: 'bea', description: 'Reveal Bea.', purpose: 'Show her waiting.', framing: 'medium', angle: 'low', movement: 'push-in', duration: 10, lens: 50, locked: false },
      { id: 'shot-4', beatIds: ['beat-4'], subjectId: 'envelope', description: 'Hold on the envelope.', purpose: 'Make the object legible.', framing: 'insert', angle: 'high', movement: 'static', duration: 11, lens: 65, locked: false },
      { id: 'shot-5', beatIds: ['beat-5'], subjectId: 'alex', description: 'Move around Alex.', purpose: 'Shift the perspective.', framing: 'close-up', angle: 'eye', movement: 'orbit-right', duration: 12, lens: 70, locked: false },
      { id: 'shot-6', beatIds: ['beat-6'], subjectId: 'bea', description: 'Pan to Bea.', purpose: 'Track the look.', framing: 'close-up', angle: 'high', movement: 'pan', duration: 13, lens: 55, locked: false },
      { id: 'shot-7', beatIds: ['beat-7'], subjectId: 'alex', description: 'End with Alex.', purpose: 'Leave the decision unresolved.', framing: 'medium', angle: 'eye', movement: 'pull-out', duration: 14, lens: 35, locked: false },
    ],
  })
}

test('direction source entries have stable IDs for scene, dialogue, actions, elements and blueprint fields', () => {
  const entries = directionSourceEntries(scene)
  assert.deepEqual(entries.map((entry) => entry.id), [
    'scene:action', 'scene:location-description',
    'cast:alex', 'cast:bea', 'cast:voice', 'prop:0', 'action:0', 'dialogue:line-1',
    'element:0', 'blueprint:lighting',
  ])
  assert.deepEqual(directionSourceEntries(scene), entries)
  assert.equal(entries.find((entry) => entry.id === 'dialogue:line-1')?.type, 'dialogue')
})

test('compiler creates deterministic shot boundaries, subject cameras, room proxies and preserves voice-over off-screen', () => {
  const plan = makePlan()
  const first = compileDirectionPrevis(plan, scene)
  const second = compileDirectionPrevis(plan, scene)
  assert.deepEqual(first, second)
  assert.equal(first.document.duration, 77)
  assert.deepEqual(first.document.shots.map(({ id, start, end }) => [id, start, end]), [
    ['shot-1', 0, 8], ['shot-2', 8, 17], ['shot-3', 17, 27], ['shot-4', 27, 38],
    ['shot-5', 38, 50], ['shot-6', 50, 63], ['shot-7', 63, 77],
  ])
  assert.deepEqual(first.document.shots.map((shot) => shot.id), plan.shots.map((shot) => shot.id))
  for (const camera of first.document.cameras) assert.equal(camera.keyframes[0].time, 0)
  for (const shot of first.document.shots) {
    const camera = first.document.cameras.find((item) => item.id === shot.cameraId)!
    assert.ok(camera.keyframes.some((frame) => frame.time === shot.start))
    assert.ok(camera.keyframes.some((frame) => frame.time === shot.end))
    if (shot.start > 0) {
      const { time: _time, ...firstPose } = camera.keyframes[0]
      const { time: _start, ...shotPose } = camera.keyframes.find((frame) => frame.time === shot.start)!
      assert.deepEqual(firstPose, shotPose)
    }
  }
  const secondShotCamera = first.document.cameras.find((camera) => camera.id === first.document.shots[1].cameraId)
  assert.ok(Math.abs((secondShotCamera?.keyframes[0].target[0] ?? 0) - 32 / 77) < 1e-8)
  assert.equal(first.document.actors.some((actor) => actor.id === 'voice'), true)
  assert.equal(first.document.shots.some((shot) => first.document.cameras.find((camera) => camera.id === shot.cameraId)?.name.includes('off-screen voice coverage')), false)
  assert.ok(first.document.cameras.some((camera) => camera.name.includes('off-screen voice coverage')))
  assert.ok(first.notes.some((note) => note.includes('remains off-screen')))
  assert.ok(first.notes.some((note) => note.includes('equal time intervals')))
  assert.ok(first.notes.some((note) => note.includes('approximate whole-object')))
})

test('compiler emits distinct named proxy rooms for multiple locations', () => {
  const { document } = compileDirectionPrevis(makePlan(), scene)
  const walls = document.actors.filter((actor) => actor.id.includes('-wall-'))
  assert.equal(walls.length, 8)
  assert.ok(walls.some((wall) => wall.name.startsWith('Station hallway')))
  assert.ok(walls.some((wall) => wall.name.startsWith('Platform')))
  assert.equal(walls[0].scale[0] * 0.8, 12)
  assert.notEqual(walls.find((wall) => wall.id.startsWith('room-1-'))?.keyframes[0].position[0],
    walls.find((wall) => wall.id.startsWith('room-2-'))?.keyframes[0].position[0])

  const plan = makePlan()
  const separated = directionPlanSchema.parse({
    ...plan,
    locations: plan.locations.map((location) => location.id === 'platform' ? { ...location, center: [16, 0, 0] } : location),
    blocking: plan.blocking.map((item) => item.actorId === 'voice' ? { ...item, position: [16, 0, 0] } : item),
  })
  assert.equal(compileDirectionPrevis(separated, scene).notes.some((note) => note.includes('may overlap')), false)
})

test('camera framing stays within the planned subject and emits actionable diagnostics when it does not', () => {
  const plan = makePlan()
  const normal = compileDirectionPrevis(plan, scene)
  assert.equal(normal.notes.some((note) => note.includes('may crop its subject')), false)

  const tight = directionPlanSchema.parse({
    ...plan,
    shots: plan.shots.map((shot, index) => index === 0
      ? { ...shot, framing: 'close-up', movement: 'static', lens: 35 }
      : shot),
  })
  const result = compileDirectionPrevis(tight, scene)
  const wideDistance = Math.hypot(
    normal.document.cameras[0].keyframes[0].position[0] - normal.document.cameras[0].keyframes[0].target[0],
    normal.document.cameras[0].keyframes[0].position[1] - normal.document.cameras[0].keyframes[0].target[1],
    normal.document.cameras[0].keyframes[0].position[2] - normal.document.cameras[0].keyframes[0].target[2],
  )
  const closeDistance = Math.hypot(
    result.document.cameras[0].keyframes[0].position[0] - result.document.cameras[0].keyframes[0].target[0],
    result.document.cameras[0].keyframes[0].position[1] - result.document.cameras[0].keyframes[0].target[1],
    result.document.cameras[0].keyframes[0].position[2] - result.document.cameras[0].keyframes[0].target[2],
  )
  assert.ok(wideDistance > closeDistance)

  const movingSubject = directionPlanSchema.parse({
    ...plan,
    blocking: plan.blocking.map((item) => item.actorId === 'alex' ? { ...item, waypoints: [[0.01, 0, 0], [0.01, 0, 5]] } : item),
    shots: plan.shots.map((shot, index) => index === 0 ? { ...shot, duration: 120, framing: 'close-up', lens: 200 } : { ...shot, duration: 1 }),
  })
  const cropped = compileDirectionPrevis(movingSubject, scene)
  assert.ok(cropped.notes.some((note) => note.includes('may crop its subject')), JSON.stringify(cropped.notes))
})

test('tracking and orbit follow a bent path with synchronized keys and segmented arcs', () => {
  const base = makePlan()
  for (const movement of ['track', 'pan', 'push-in', 'pull-out', 'orbit-right', 'orbit-left'] as const) {
    const plan = directionPlanSchema.parse({
      ...base,
      blocking: base.blocking.map((item) => item.actorId === 'alex'
        ? { ...item, position: [0, 0, 0], waypoints: [[3, 0, 0], [3, 0, 3]] }
        : item),
      shots: [{
        ...base.shots[0], beatIds: base.beats.map((beat) => beat.id),
        duration: 12, framing: 'medium', movement,
      }],
    })
    const { document } = compileDirectionPrevis(plan, scene)
    const actor = document.actors.find((item) => item.id === 'alex')!
    const camera = document.cameras[0]
    assert.ok(camera.keyframes.some((frame) => frame.time === 6), `${movement} preserves the waypoint`)
    for (const time of [0, 2, 6, 9, 12]) {
      const actorFrame = sampleActor(actor.keyframes, time)
      const cameraFrame = sampleCamera(camera.keyframes, time)
      assert.ok(Math.abs(cameraFrame.target[0] - actorFrame.position[0]) < 1e-8, `${movement} follows x at ${time}`)
      assert.ok(Math.abs(cameraFrame.target[2] - actorFrame.position[2]) < 1e-8, `${movement} follows z at ${time}`)
    }
    if (movement.startsWith('orbit')) {
      assert.ok(camera.keyframes.length >= 9)
      const radii = camera.keyframes.map((frame) => {
        const actorFrame = sampleActor(actor.keyframes, frame.time)
        return Math.hypot(frame.position[0] - actorFrame.position[0], frame.position[2] - actorFrame.position[2])
      })
      assert.ok(Math.max(...radii) - Math.min(...radii) < 1e-8)
      const start = camera.keyframes[0]
      const middle = camera.keyframes.find((frame) => frame.time === 6)!
      const end = camera.keyframes[camera.keyframes.length - 1]
      assert.ok(Math.abs(middle.position[2] - middle.target[2] -
        ((start.position[2] - start.target[2]) + (end.position[2] - end.target[2])) / 2) > 0.01)
    }
  }
})

test('rejects ungrounded or out-of-room objects and duplicate cast, prop and wall IDs', () => {
  const base = makePlan()
  const compile = (overrides: Partial<DirectionPlan>, inputScene = scene) =>
    compileDirectionPrevis(directionPlanSchema.parse({ ...base, ...overrides }), inputScene)
  assert.throws(() => compile({ blocking: base.blocking.map((item) =>
    item.actorId === 'alex' ? { ...item, waypoints: [[0, 1, 0]] } : item) }), /grounded/)
  assert.throws(() => compile({ blocking: base.blocking.map((item) =>
    item.actorId === 'alex' ? { ...item, waypoints: [[7, 0, 0]] } : item) }), /defined room/)
  assert.throws(() => compile({ props: [{ ...base.props[0], position: [50, 0, 0] }] }), /assigned room/)
  assert.throws(() => compile({ props: [{ ...base.props[0], position: [0, 1, 0] }] }), /grounded/)
  assert.throws(() => compile({ props: [{ ...base.props[0], scale: [20, 1, 1] }] }), /assigned room/)
  assert.throws(() => compile({ props: [{ ...base.props[0], id: 'alex' }] }), /duplicates/)
  assert.throws(() => compile({ props: [{ ...base.props[0], id: 'room-1-wall-north' }] }), /generated room wall/)
  assert.throws(() => compile({ locations: base.locations.map((location, index) => index === 0 ? { ...location, id: 'alex' } : location) }), /duplicates/)
  assert.throws(() => compile({ locations: base.locations.map((location, index) => index === 0 ? { ...location, id: 'room-1-wall-north' } : location) }), /generated room wall/)
  assert.throws(() => compile({}, { ...scene, cast: [...scene.cast, scene.cast[0]] }), /Cast IDs must be unique/)
  assert.throws(() => compile({}, { ...scene, cast: scene.cast.map((item) =>
    item.id === 'voice' ? { ...item, id: 'room-1-wall-north' } : item) }), /generated room wall/)
})

test('location subjects compile empty-cast scenes as environment coverage without invented actors', () => {
  const base = makePlan()
  const emptyScene: PrevisScene = { ...scene, cast: [], props: [], dialogue: [] }
  const plan = directionPlanSchema.parse({
    ...base,
    blocking: [],
    props: [],
    locations: [base.locations[0]],
    shots: [{
      ...base.shots[0], subjectId: 'hall', beatIds: base.beats.map((beat) => beat.id), lens: 12,
    }],
  })
  const { document, notes } = compileDirectionPrevis(plan, emptyScene)
  assert.equal(document.actors.length, 4)
  assert.ok(document.actors.every((actor) => actor.id.startsWith('room-1-wall-')))
  assert.deepEqual(document.cameras[0].keyframes[0].target, [0, 2, 0])
  assert.equal(document.cameras[0].keyframes[0].time, 0)
  assert.ok(notes.some((note) => note.includes('Location coverage')))
})

test('location subjects keep voice-only cast off-screen and provide an optional camera', () => {
  const base = makePlan()
  const voice = scene.cast[2]
  const voiceScene: PrevisScene = { ...scene, cast: [voice], props: [] }
  const plan = directionPlanSchema.parse({
    ...base,
    blocking: [base.blocking[2]],
    props: [],
    shots: [{
      ...base.shots[0], subjectId: 'hall', beatIds: base.beats.map((beat) => beat.id),
    }],
  })
  const { document, notes } = compileDirectionPrevis(plan, voiceScene)
  assert.ok(document.actors.some((actor) => actor.id === voice.id && actor.kind === 'cast'))
  assert.deepEqual(document.actors.find((actor) => actor.id === voice.id)?.keyframes[0].position, [50, 0, 0])
  assert.ok(document.cameras.some((camera) => camera.name.includes('off-screen voice coverage')))
  assert.ok(document.cameras.every((camera) => camera.keyframes[0].time === 0))
  assert.ok(notes.some((note) => note.includes('remains off-screen')))
  assert.throws(() => compileDirectionPrevis({
    ...plan, shots: plan.shots.map((shot) => ({ ...shot, subjectId: 'platform' })),
  }, voiceScene), /separate off-program room/)
})

test('reference validation rejects unknown IDs, missing cast blocking and uncovered essential beats', () => {
  const plan = makePlan()
  const sourceIds = directionSourceEntries(scene).map((entry) => entry.id)
  const unknownSource = directionPlanSchema.parse({
    ...plan,
    beats: plan.beats.map((beat, index) => index === 0 ? { ...beat, sourceIds: ['missing-source'] } : beat),
  })
  assert.throws(() => validateDirectionPlan(unknownSource, scene, sourceIds), /unknown source/)

  const missingCast = directionPlanSchema.parse({ ...plan, blocking: plan.blocking.slice(1) })
  assert.throws(() => validateDirectionPlan(missingCast, scene, sourceIds), /has no blocking entry/)

  const uncovered = directionPlanSchema.parse({
    ...plan,
    shots: plan.shots.map((shot, index) => index === 0 ? { ...shot, beatIds: ['beat-2'] } : shot),
  })
  assert.throws(() => validateDirectionPlan(uncovered, scene, sourceIds), /unknown beat|not covered/)

  const unknownSubject = directionPlanSchema.parse({
    ...plan,
    shots: plan.shots.map((shot, index) => index === 0 ? { ...shot, subjectId: 'stranger' } : shot),
  })
  assert.throws(() => validateDirectionPlan(unknownSubject, scene, sourceIds), /unknown subject/)
})

test('hallway direction compiles all seven requested beats with timed pauses, detail focus and rear-to-front coverage', () => {
  const descriptions = [
    'Brisk walk: reveal feet to waist while pulling out.',
    'Stop at the door; front view, breathing is a performance note.',
    'Badge scanning insert is approximate proxy coverage.',
    'Rear view as the soldier enters and closes the door.',
    'Front view as the soldier leans back; leaning is a performance note.',
    'Lateral coverage as the soldier sprints to the neural device.',
    'Start at the back and orbit right to the front for the temple chip.',
  ]
  const input: PrevisScene = {
    ...scene, cast: [{ id: 'soldier', name: 'SOLDIER' }], dialogue: [], actions: [], elements: [],
    visualBlueprint: undefined, action: descriptions.join('\n'), props: ['Door', 'Badge', 'Neural device'],
  }
  const ids = descriptions.map((_, index) => `beat-${index + 1}`)
  const durations = [8, 4, 3, 4, 4, 2, 6]
  const plan = directionPlanSchema.parse({
    version: 1, tone: 'Urgent and tense', objective: 'Reach the neural device undetected.',
    viewpoint: 'Stay with the soldier.', rationale: 'Reveal details before urgency escalates.', notes: [],
    beats: descriptions.map((description, index) => ({ id: ids[index], sourceIds: ['scene:action'], description, essential: true, locked: false })),
    locations: [
      { id: 'hall', name: 'Hallway', center: [0, 0, 0], inferred: false },
      { id: 'lab', name: 'Neural lab', center: [20, 0, 0], inferred: true },
    ],
    blocking: [{
      actorId: 'soldier', locationId: 'hall', position: [0, 0, -3],
      waypoints: [[0, 0, 3], [0, 0, 3], [0, 0, 3], [20, 0, -3], [20, 0, -3], [22, 0, 1], [22, 0, 1]],
      waypointBeatIds: ids,
    }],
    props: [
      { id: 'door', name: 'Door proxy', kind: 'box', locationId: 'hall', position: [1, 0, 3], scale: [1, 2, 0.1] },
      { id: 'badge', name: 'Security badge proxy', kind: 'box', locationId: 'hall', position: [1, 0, 2], scale: [0.2, 0.1, 0.1] },
      { id: 'device', name: 'Neural device proxy', kind: 'table', locationId: 'lab', position: [22, 0, 2], scale: [1, 1, 1] },
    ],
    shots: descriptions.map((description, index) => ({
      id: `shot-${index + 1}`, beatIds: [ids[index]], subjectId: index === 2 ? 'badge' : 'soldier',
      description, purpose: description, duration: durations[index], lens: 35, locked: false,
      framing: index === 2 ? 'insert' : index === 0 || index === 6 ? 'close-up' : 'medium',
      angle: index === 0 || index === 3 ? 'low' : 'eye',
      movement: index === 0 ? 'pull-out' : index === 3 || index === 5 ? 'track' : index === 6 ? 'orbit-right' : 'static',
      view: index === 3 || index === 6 ? 'rear' : index === 5 ? 'left' : 'front',
      ...(index === 0 ? { focus: 'feet', endFocus: 'waist' } : {}),
      ...(index === 6 ? { focus: 'head', orbitDegrees: 180 } : {}),
    })),
  })
  const before = structuredClone(input)
  const { document, notes } = compileDirectionPrevis(plan, input)
  assert.deepEqual(input, before)
  assert.equal(document.duration, 31)
  assert.equal(document.shots.length, 7)
  assert.deepEqual(document.shots.map((shot) => shot.end), [8, 12, 15, 19, 23, 25, 31])
  const actor = document.actors.find((item) => item.id === 'soldier')!
  assert.deepEqual(actor.keyframes.map((frame) => frame.time), [0, 8, 12, 15, 19, 23, 25, 31])
  assert.equal(sampleActor(actor.keyframes, 9).pose, 'stand')
  assert.equal(sampleActor(actor.keyframes, 24).pose, 'run')
  assert.deepEqual(sampleActor(actor.keyframes, 20).position, [20, 0, -3])
  const reveal = document.cameras[0]
  assert.equal(sampleCamera(reveal.keyframes, 0).target[1], 0.2)
  assert.equal(sampleCamera(reveal.keyframes, 8).target[1], 1)
  const orbit = document.cameras[6]
  const start = sampleCamera(orbit.keyframes, 25)
  const end = sampleCamera(orbit.keyframes, 31)
  assert.ok(Math.abs((start.position[0] - start.target[0]) + (end.position[0] - end.target[0])) < 1e-7)
  assert.ok(Math.abs((start.position[2] - start.target[2]) + (end.position[2] - end.target[2])) < 1e-7)
  assert.ok(notes.some((note) => note.includes('not articulated')))
  assert.throws(() => compileDirectionPrevis({
    ...plan, blocking: plan.blocking.map((item) => ({ ...item, waypointBeatIds: ids.toReversed() })),
  }, input), /strictly increasing/)
})

test('schema rejects unsupported scene geometry and plans over the shot duration limit', () => {
  const plan = makePlan()
  assert.ok(directionPlanSchema.shape.beats.element)
  const unsupported = structuredClone(plan) as DirectionPlan
  ;(unsupported.props[0] as unknown as { kind: string }).kind = 'stairs'
  assert.equal(directionPlanSchema.safeParse(unsupported).success, false)

  const overlong = directionPlanSchema.safeParse({
    ...plan,
    shots: plan.shots.map((shot, index) => index === 0 ? { ...shot, duration: 121 } : shot),
  })
  assert.equal(overlong.success, false)
  assert.equal(directionPlanSchema.safeParse({ ...plan, notes: Array.from({ length: 31 }, () => 'note') }).success, false)
  assert.equal(directionPlanSchema.safeParse({ ...plan, notes: ['x'.repeat(1001)] }).success, false)
})
