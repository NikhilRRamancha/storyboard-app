import assert from 'node:assert/strict'
import test from 'node:test'
import { parseWorkflowResult } from '../api/_lib/ai-workflow-result'

test('normalizes title arrays returned by local models', () => {
  const result = parseWorkflowResult('titles', '["The Last Signal", "Ghost Protocol", "After the Light"]')
  assert.deepEqual(result, {
    action: 'titles',
    options: ['The Last Signal', 'Ghost Protocol', 'After the Light'],
  })
})

test('accepts an omitted action when the requested schema identifies the step', () => {
  const result = parseWorkflowResult('foundation', JSON.stringify({
    protagonist: 'Mara',
    goal: 'Expose the system',
    opposition: 'The governing AI',
    stakes: 'The city loses free will',
    themes: ['Agency', 'Memory'],
    questions: ['What does Mara refuse to sacrifice?'],
  }))
  assert.equal(result.action, 'foundation')
})

test('rejects structurally invalid workflow output', () => {
  assert.throws(() => parseWorkflowResult('titles', '{"action":"titles","options":[]}'))
})

test('extracts JSON while discarding a model reasoning prefix', () => {
  const result = parseWorkflowResult(
    'logline-variants',
    'Thinking about constraints...</think>\n{"action":"logline-variants","options":["One","Two","Three"]}',
  )
  assert.equal(result.action, 'logline-variants')
  assert.equal(result.options.length, 3)
})

test('validates AI-generated next-step buttons', () => {
  const result = parseWorkflowResult('next-steps', JSON.stringify({
    action: 'next-steps',
    steps: [
      { label: 'Suggest titles', prompt: 'Suggest five titles for this selected logline.' },
      { label: 'Outline 10 scenes', prompt: 'Create 10 scenes totaling 120 minutes.' },
    ],
  }))
  assert.equal(result.action, 'next-steps')
  assert.equal(result.steps[0].label, 'Suggest titles')
})

test('rejects unusable follow-up suggestions from the model', () => {
  assert.throws(() => parseWorkflowResult('next-steps', JSON.stringify({
    action: 'next-steps',
    steps: [{ label: 'Only one', prompt: 'What next?' }],
  })))
  assert.throws(() => parseWorkflowResult('next-steps', JSON.stringify({
    action: 'next-steps',
    steps: [{ label: '', prompt: 'What next?' }, { label: 'More', prompt: 'Why?' }],
  })))
})

test('rejects more than five generated creative options', () => {
  assert.throws(() => parseWorkflowResult('titles', JSON.stringify({
    action: 'titles', options: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'],
  })))
})
