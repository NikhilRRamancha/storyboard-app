import assert from 'node:assert/strict'
import test from 'node:test'
import { isTitleRequest, splitAssistantMessage } from '../src/lib/assistant-suggestions'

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
