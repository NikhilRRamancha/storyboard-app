import assert from 'node:assert/strict'
import test from 'node:test'
import { generateDirectionStage, reviseDirectionBeat } from '../api/_lib/direction-generation'
import { type AiConfig } from '../api/_lib/ai-config'
import { directionCrewSchema } from '../shared/direction-workflow'
import { directingRoles, directionPlanSchema, directionSourceEntries, type DirectionPlan } from '../shared/scene-direction'
import { type PrevisScene } from '../shared/previs'

const source: PrevisScene = {
  id: 'fixture', title: 'The empty hall', location: 'Hall', action: 'The light goes out.',
  duration: 30, cameraLabel: '', lensLabel: '', focalLength: 35, aspect: 16 / 9,
  cast: [], props: ['Light'], dialogue: [],
}
const crew = directingRoles.map((role, index) => directionCrewSchema.parse({
  id: `00000000-0000-4000-8000-00000000000${index}`, name: `Selected ${role}`, role,
  instructions: `Keep the ${role} decisions restrained.`,
  preferences: { framing: 'Unhurried' },
  skills: [{ id: `10000000-0000-4000-8000-00000000000${index}`, name: `${role} skill`, instructions: `SKILL-${index}: favor suspense.` }],
}))
const config: AiConfig = { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'fixture', chatModel: 'fixture', source: 'user' }
const entries = directionSourceEntries(source)
function plan(): DirectionPlan {
  return directionPlanSchema.parse({
    version: 1, tone: 'Tense', objective: 'Anticipation', viewpoint: 'The empty room', rationale: 'Withhold the reveal.', notes: [],
    beats: [{ id: 'light', sourceIds: entries.map((entry) => entry.id), description: 'The light goes out.', essential: true, locked: false }],
    locations: [{ id: 'hall', name: 'Hall', center: [0, 0, 0], inferred: false }],
    blocking: [], props: [{ id: 'lamp', name: 'Light', kind: 'box', locationId: 'hall', position: [0, 0, 0], scale: [1, 1, 1] }],
    shots: [{ id: 'hold', beatIds: ['light'], subjectId: 'lamp', description: 'Hold on the light.', purpose: 'Build anticipation.', framing: 'medium', angle: 'eye', movement: 'static', duration: 8, lens: 35, locked: false }],
  })
}
function response(content: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }))
}

test('all four stages receive the selected role, resolved skills, preferences and validated earlier work', async (t) => {
  const expected = plan()
  let stage = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    const context = body.messages.map((message) => message.content).join('\n')
    assert.ok(context.includes(crew[stage].name))
    assert.ok(context.includes(`SKILL-${stage}`))
    assert.ok(context.includes('Unhurried'))
    assert.ok(context.includes('neighbor-summary'))
    if (stage > 0) assert.ok(context.includes('Withhold the reveal.'))
    const outputs = [
      { tone: expected.tone, objective: expected.objective, viewpoint: expected.viewpoint, rationale: expected.rationale, beats: expected.beats, notes: [] },
      { locations: expected.locations, blocking: expected.blocking, props: expected.props, notes: [] },
      { shots: expected.shots, notes: [] }, { shots: expected.shots, notes: ['Coverage reviewed.'] },
    ]
    return response(outputs[stage++])
  })
  let work: Partial<DirectionPlan> = {}
  for (let index = 0; index < 4; index++) work = await generateDirectionStage(index, crew, source, entries, ['neighbor-summary'], work, [config])
  assert.equal(stage, 4)
  assert.equal(directionPlanSchema.parse(work).notes.at(-1), 'Coverage reviewed.')
})

test('invalid Director coverage is corrected once and cannot bypass exact source references', async (t) => {
  const expected = plan()
  const mocked = t.mock.method(globalThis, 'fetch', async () => response({
    tone: expected.tone, objective: expected.objective, viewpoint: expected.viewpoint, rationale: expected.rationale,
    beats: [{ ...expected.beats[0], sourceIds: ['invented-source'] }], notes: [],
  }))
  await assert.rejects(generateDirectionStage(0, crew, source, entries, [], {}, [config]), /exact source IDs/)
  assert.equal(mocked.mock.callCount(), 2)
})

test('Editor may not delete coverage, change subjects or rewrite pinned shots', async (t) => {
  const expected = plan()
  expected.shots[0].locked = true
  const mocked = t.mock.method(globalThis, 'fetch', async () => response({
    shots: [{ ...expected.shots[0], duration: 10 }], notes: [],
  }))
  await assert.rejects(generateDirectionStage(3, crew, source, entries, [], expected, [config]), /retain all camera shot IDs/)
  assert.equal(mocked.mock.callCount(), 2)
})

test('beat revision preserves durations, unrelated beats, shots and locks', async (t) => {
  const expected = plan()
  expected.beats.push({ ...expected.beats[0], id: 'quiet', locked: true })
  expected.shots.push({ ...expected.shots[0], id: 'later', beatIds: ['quiet'], locked: true })
  t.mock.method(globalThis, 'fetch', async () => response({
    beat: { ...expected.beats[0], description: 'Hold longer emotionally, without retiming.' },
    shots: [{ ...expected.shots[0], movement: 'push-in' }], note: 'More suspense.',
  }))
  const before = structuredClone(expected)
  const revised = await reviseDirectionBeat(expected, 'light', 'Build suspense.', crew, source, entries.map((entry) => entry.id), [config])
  assert.deepEqual(expected, before)
  assert.deepEqual(revised.beats[1], before.beats[1])
  assert.deepEqual(revised.shots[1], before.shots[1])
  assert.deepEqual(revised.shots.map((shot) => shot.duration), before.shots.map((shot) => shot.duration))
  assert.equal(revised.shots[0].movement, 'push-in')
})

test('beat revision rejects protected timing changes and locked beats before any provider call', async (t) => {
  const expected = plan()
  const mocked = t.mock.method(globalThis, 'fetch', async () => response({
    beat: expected.beats[0], shots: [{ ...expected.shots[0], duration: 9 }], note: 'Changed timing.',
  }))
  await assert.rejects(reviseDirectionBeat(expected, 'light', 'Retiming', crew, source, entries.map((entry) => entry.id), [config]), /protected beat timing/)
  expected.beats[0].locked = true
  await assert.rejects(reviseDirectionBeat(expected, 'light', 'Retiming', crew, source, entries.map((entry) => entry.id), [config]), /unlocked beat/)
  assert.equal(mocked.mock.callCount(), 1)
})

test('provider cancellation stops a directing stage without correction calls', async (t) => {
  let started!: () => void
  const ready = new Promise<void>((resolve) => { started = resolve })
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, init) => new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal
    assert.ok(signal)
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    started()
  }))
  const controller = new AbortController()
  const pending = generateDirectionStage(0, crew, source, entries, [], {}, [config], controller.signal)
  await ready
  controller.abort()
  await assert.rejects(pending, (error: unknown) => error instanceof Error && error.name === 'AbortError')
  assert.equal(mocked.mock.callCount(), 1)
})
