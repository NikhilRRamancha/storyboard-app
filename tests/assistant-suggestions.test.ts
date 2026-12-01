import assert from 'node:assert/strict'
import test from 'node:test'
import { isTitleRequest, removeTitleSuggestions, splitAssistantMessage } from '../src/lib/assistant-suggestions'
import { parseDialogueBlock, parseListBlock, parseSceneBlock } from '../src/lib/assistant-blocks'
import { buildStorySummary } from '../shared/story-summary'

test('title generation and refinement requests use the title workflow', () => {
  for (const message of ['generate title', 'suggest 5 alternative titles', 'make the title one worded', 'refine the movie name']) {
    assert.equal(isTitleRequest(message), true, message)
  }
  assert.equal(isTitleRequest('generate a logline and title'), false)
  assert.equal(isTitleRequest('generate a character name'), false)
})

test('title requests correct old mislabeled title suggestions without changing logline requests', () => {
  const content = 'Options:\n```logline\nScream\n```'
  assert.deepEqual(splitAssistantMessage(content, 'make the title one worded'), [
    { type: 'text', text: 'Options:\n' },
    { type: 'suggestion', kind: 'title', text: 'Scream' },
  ])
  assert.deepEqual(splitAssistantMessage(content, 'generate a logline')[1], {
    type: 'suggestion', kind: 'logline', text: 'Scream',
  })

  assert.deepEqual(splitAssistantMessage('```title\nHarvest\n```'), [
    { type: 'suggestion', kind: 'title', text: 'Harvest' },
  ])
})

test('selecting a title removes title options while retaining loglines and other conversation', () => {
  const messages = [
    { role: 'user', content: 'generate a logline' },
    { role: 'assistant', content: '```logline\nAn idea\n```' },
    { role: 'assistant', content: 'Selected idea:\n\n“An idea”' },
    { role: 'user', content: 'suggest titles' },
    { role: 'assistant', content: 'Options:\n```title\nFirst\n```\n```logline\nSecond\n```\n```action\nAn action\n```' },
    { role: 'assistant', content: '```title\nThird\n```' },
  ]
  assert.deepEqual(removeTitleSuggestions(messages), [
    ...messages.slice(0, 4),
    { role: 'assistant', content: 'Options:\n\n\n```action\nAn action\n```' },
  ])
  assert.match(messages[4].content, /First/)
})

test('assistant scene blocks parse into scenes, dialogue and lists', () => {
  const segments = splitAssistantMessage('Here:\n```scene\n{"title":"The Vault"}\n```\n```dialogue\nMAYA (whispering): Almost there.\nit is close\nBOB: Hurry.\n```\n```props\n- rope\n- lamp, rope\n```')
  assert.deepEqual(segments.filter((s) => s.type === 'suggestion').map((s) => s.type === 'suggestion' && s.kind), ['scene', 'dialogue', 'props'])
  assert.equal(parseSceneBlock('{"title":"The Vault",'), null)
  const scene = parseSceneBlock('{"title":" The Vault ","setting":"INT","props":["a","a"],"dialogue":[{"speaker":"MAYA","line":"Hi"},{"speaker":"","line":"x"}]}')
  assert.equal(scene?.title, 'The Vault')
  assert.deepEqual(scene?.props, ['a'])
  assert.deepEqual(scene?.dialogue, [{ speaker: 'MAYA', line: 'Hi', delivery: '' }])
  assert.deepEqual(parseDialogueBlock('MAYA (whispering): Almost there.\nit is close\nBOB: Hurry.'), [
    { speaker: 'MAYA', delivery: 'whispering', line: 'Almost there. it is close' },
    { speaker: 'BOB', delivery: '', line: 'Hurry.' },
  ])
  assert.deepEqual(parseListBlock('- rope\n- lamp, rope'), ['rope', 'lamp'])
})

test('story summary keeps detail near the focus scene and stays within budget', () => {
  const scenes = Array.from({ length: 40 }, (_, index) => ({
    id: `s${index}`, act: 'ACT I', title: `Scene ${index}`, location: 'Hall', setting: 'INT', timeOfDay: 'DAY',
    action: 'x'.repeat(500), emotion: 'Tense', shot: 'Wide', voices: ['MAYA'],
    dialogue: Array.from({ length: 10 }, (_, line) => ({ speaker: 'MAYA', line: `Line ${line} ${'y'.repeat(150)}` })),
  }))
  const summary = buildStorySummary(scenes, { focusSceneId: 's20', lastCreatedSceneId: 's39', budget: 6000 })
  assert.ok(summary.length <= 6500, String(summary.length))
  assert.match(summary, /Scene 20.*<- selected scene/)
  assert.match(summary, /Scene 39/)
  assert.match(summary, /Emotion: Tense/)
  assert.equal(summary.split('\n').filter((line) => /^\d+\. /.test(line)).length, 40)
})
