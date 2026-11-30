import { z } from 'zod'

export const workflowActionSchema = z.enum([
  'next-steps',
  'titles',
  'foundation',
  'outline',
  'scene-options',
  'expand-scene',
  'logline-variants',
])

const resultSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('next-steps'),
    steps: z.array(z.object({
      label: z.string().min(1).max(60),
      prompt: z.string().min(1).max(500),
    })).min(2).max(4),
  }),
  z.object({ action: z.literal('titles'), options: z.array(z.string().min(1).max(200)).min(3).max(8) }),
  z.object({
    action: z.literal('foundation'),
    protagonist: z.string().max(1000),
    goal: z.string().max(1000),
    opposition: z.string().max(1000),
    stakes: z.string().max(1000),
    themes: z.array(z.string().max(200)).min(1).max(5),
    questions: z.array(z.string().max(500)).min(1).max(5),
  }),
  z.object({
    action: z.literal('outline'),
    acts: z.array(z.object({
      title: z.string().min(1).max(120),
      purpose: z.string().min(1).max(1000),
      scenes: z.array(z.object({
        title: z.string().min(1).max(200),
        goal: z.string().min(1).max(1000),
        durationSeconds: z.number().int().min(1).max(86400).default(120),
      })).min(1).max(50),
    })).min(1).max(6),
  }),
  z.object({
    action: z.literal('scene-options'),
    scenes: z.array(z.object({
      title: z.string().min(1).max(200),
      goal: z.string().min(1).max(1000),
      action: z.string().max(10000),
    })).min(3).max(8),
  }),
  z.object({
    action: z.literal('expand-scene'),
    title: z.string().min(1).max(200),
    screenplayAction: z.string().min(1).max(10000),
    dialogue: z.array(z.object({
      speaker: z.string().min(1).max(120),
      line: z.string().min(1).max(10000),
    })).max(20),
  }),
  z.object({ action: z.literal('logline-variants'), options: z.array(z.string().min(1).max(10000)).min(3).max(8) }),
])

function extractJson(content: string) {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start < 0 || end <= start) {
    const arrayStart = content.indexOf('[')
    const arrayEnd = content.lastIndexOf(']')
    if (arrayStart >= 0 && arrayEnd > arrayStart) return JSON.parse(content.slice(arrayStart, arrayEnd + 1)) as unknown
    throw new Error('The model did not return JSON.')
  }
  return JSON.parse(content.slice(start, end + 1)) as unknown
}

function normalizeResult(action: z.infer<typeof workflowActionSchema>, value: unknown) {
  if (Array.isArray(value)) {
    if (action === 'titles' || action === 'logline-variants') return { action, options: value }
    if (action === 'scene-options') return { action, scenes: value }
    if (action === 'outline') return { action, acts: value }
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>
    return { ...record, action: record.action ?? action }
  }
  return value
}

export function parseWorkflowResult(action: z.infer<typeof workflowActionSchema>, content: string) {
  return resultSchema.parse(normalizeResult(action, extractJson(content)))
}
