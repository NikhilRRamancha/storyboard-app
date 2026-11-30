import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAiScript } from '../src/lib/ai-script-parse'
import { parseScreenplay } from '../src/lib/screenplay'
import { parseChunk } from '../api/_lib/ai-script-parse'
import { scriptImportSchema } from '../api/_lib/validation'
import { resolveSceneCast } from '../api/_lib/script-import-cast'
import type { ParsedScene } from '../src/lib/screenplay'

const screenplay = (count: number) =>
  Array.from({ length: count }, (_, index) => `INT. ROOM ${index + 1} - DAY\n\nALICE\nHello ${index + 1}.`).join('\n\n')

function scene(title: string): ParsedScene {
  return {
    title, sceneNumber: '', setting: 'INT.', location: '', timeOfDay: '', transitionIn: '',
    transitionOut: '', action: '', notes: [], elements: [], cues: [], characters: [],
  }
}

test('parses 200 scenes sequentially, preserving order and progress', async () => {
  const received: string[] = []
  const progress: number[] = []
  const result = await parseAiScript(
    `FADE IN:\n\n${screenplay(200)}`,
    async (text) => {
      received.push(text)
      return [scene(`Scene ${received.length}`)]
    },
    new AbortController().signal,
    (completed, total) => {
      assert.equal(total, 200)
      progress.push(completed)
    },
  )
  assert.equal(received.length, 200)
  assert.match(received[0], /^FADE IN:\n\nINT\. ROOM 1/)
  assert.match(received[199], /^INT\. ROOM 200/)
  assert.deepEqual(result.map((item) => item.title), Array.from({ length: 200 }, (_, index) => `Scene ${index + 1}`))
  assert.equal(progress[0], 0)
  assert.equal(progress.at(-1), 200)
})

test('rejects scripts with 201 scenes before sending any AI requests', async () => {
  let requests = 0
  await assert.rejects(parseAiScript(
    screenplay(201),
    async () => { requests += 1; return [scene('Scene')] },
    new AbortController().signal,
    () => {},
  ), /up to 200 scenes/)
  assert.equal(requests, 0)
})

test('reports the failed scene instead of returning partial results', async () => {
  let requests = 0
  await assert.rejects(parseAiScript(
    screenplay(3),
    async () => {
      requests += 1
      if (requests === 2) throw new Error('Provider unavailable')
      return [scene('Scene')]
    },
    new AbortController().signal,
    () => {},
  ), /scene 2 of 3: Provider unavailable/)
  assert.equal(requests, 2)
})

test('rejects a missing scene instead of silently omitting it', async () => {
  await assert.rejects(parseAiScript(
    screenplay(1),
    async () => [],
    new AbortController().signal,
    () => {},
  ), /did not return scene 1 of 1/)
})

test('stops sending requests when parsing is cancelled', async () => {
  const controller = new AbortController()
  let requests = 0
  await assert.rejects(parseAiScript(
    screenplay(3),
    async () => { requests += 1; controller.abort(); return [scene('Scene')] },
    controller.signal,
    () => {},
  ), { name: 'AbortError' })
  assert.equal(requests, 1)
})

test('rejects a response without character appearances instead of silently importing it', async () => {
  const missingCharacters = scene('Scene')
  delete missingCharacters.characters
  await assert.rejects(parseAiScript(
    screenplay(1),
    async () => [missingCharacters],
    new AbortController().signal,
    () => {},
  ), /did not return character appearances/)
})

test('uses the AI for a silent scene and preserves its character appearances for import', async (t) => {
  const parsed = { ...scene('INT. LAB - DAY'), action: 'Mara waits quietly.', characters: ['Mara'] }
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    assert.match(body.messages[0].content, /non-speaking characters/)
    assert.match(body.messages[1].content, /Mara waits quietly/)
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(parsed) } }] }), { status: 200 })
  })
  const result = await parseChunk('INT. LAB - DAY\n\nMara waits quietly.', [{
    baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'test', chatModel: 'test', source: 'user',
  }])
  assert.equal(fetchMock.mock.callCount(), 1)
  const input = scriptImportSchema.parse({ scriptId: '00000000-0000-4000-8000-000000000001', scenes: [result] })
  assert.deepEqual(input.scenes[0].characters, ['Mara'])
  assert.deepEqual(input.scenes[0].cues, [])
})

test('rejects AI responses missing the appearances field', async (t) => {
  const parsed = scene('INT. LAB - DAY')
  delete parsed.characters
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(parsed) } }] }), { status: 200 }))
  await assert.rejects(parseChunk('INT. LAB - DAY\n\nMara waits quietly.', [{
    baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'test', chatModel: 'test', source: 'user',
  }]), /could not be read/)
})

test('links silent appearances to their scenes without duplicating dialogue speakers', async () => {
  const ids = new Map([['alice', 'alice-id'], ['mara', 'mara-id'], ['m', 'mara-id']])
  const resolve = async (name: string) => {
    const id = ids.get(name.toLowerCase())
    assert.ok(id)
    return id
  }
  const first = await resolveSceneCast({
    cues: [{ speaker: 'Alice' }, { speaker: 'ALICE' }],
    characters: ['alice', 'Mara', 'M'],
  }, resolve)
  const second = await resolveSceneCast({ cues: [], characters: ['Mara'] }, resolve)
  assert.deepEqual(first.cueCharacterIds, ['alice-id', 'alice-id'])
  assert.deepEqual(first.characterIds, ['alice-id', 'mara-id'])
  assert.deepEqual(second, { cueCharacterIds: [], characterIds: ['mara-id'] })
})

test('splits and parses headings with multi-letter scene numbers', async () => {
  const text = '12AA INT. LAB - DAY 12AA\n\nMara waits quietly.\n\n13 EXT. STREET - NIGHT 13\n\nA car passes.'
  const local = parseScreenplay(text)
  assert.deepEqual(local.map((item) => item.sceneNumber), ['12AA', '13'])
  const result = await parseAiScript(text, async () => [scene('Scene')], new AbortController().signal, () => {})
  assert.equal(result.length, 2)
})
