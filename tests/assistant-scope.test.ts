import assert from 'node:assert/strict'
import test from 'node:test'
import { AiError, type AiConfig } from '../api/_lib/ai-config'
import { isAssistantRequestInScope, scopedAssistantReply } from '../api/_lib/assistant-scope'
import { assistantScopeRefusal } from '../shared/assistant-scope'

const configs: AiConfig[] = [{
  baseUrl: 'https://example.test/v1',
  apiKey: '',
  model: 'test',
  chatModel: 'test',
  source: 'server',
}]

test('scope classification controls generation and fails closed on invalid responses', async () => {
  const originalFetch = globalThis.fetch
  let classifierAnswer = '{"inScope":false}'
  let classifierAnswers: string[] = []
  let generated = 0
  const requests: { messages: { role: string; content: string }[] }[] = []
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ choices: [{ message: { content: classifierAnswers.shift() ?? classifierAnswer } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const generate = async () => {
    generated += 1
    return 'A scene suggestion'
  }

  try {
    const history = [{ role: 'assistant', content: 'Here is a scene idea.' }]
    assert.equal(await scopedAssistantReply(configs, 'What is the weather?', history, generate), assistantScopeRefusal)
    assert.equal(generated, 0)
    assert.deepEqual(JSON.parse(requests[0].messages[1].content), {
      recentConversation: history,
      latestRequest: 'What is the weather?',
    })
    assert.equal(requests.length, 2)

    classifierAnswer = '{"inScope":true}'
    assert.equal(await scopedAssistantReply(configs, 'Make the scene darker', history, generate), 'A scene suggestion')
    assert.equal(generated, 1)

    classifierAnswers = ['{"inScope":false}', '{"inScope":true}']
    const request = 'not the log line i want you to go through the script plot line. let me know where i can make the scenes /play more engaging to viewer'
    assert.equal(await scopedAssistantReply(configs, request, history, generate), 'A scene suggestion')
    assert.equal(generated, 2)
    assert.match(requests.at(-1)?.messages[0].content ?? '', /Distinguish "plot line" from "logline"/)

    for (const invalid of ['not json', '{"inScope":"true"}', '{"inScope":true,"extra":1}']) {
      classifierAnswer = invalid
      await assert.rejects(() => scopedAssistantReply(configs, 'Tell me something', [], generate), AiError)
      assert.equal(generated, 2)
    }

    classifierAnswer = '{"inScope":false}'
    assert.equal(await isAssistantRequestInScope(configs, 'Generate titles and explain JavaScript', history), false)
    classifierAnswers = ['{"inScope":false}', 'not json']
    await assert.rejects(() => scopedAssistantReply(configs, request, history, generate), AiError)
    assert.equal(generated, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})
