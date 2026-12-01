import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { AiError, chatCompletion, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { buildPreferenceContext } from './_lib/ai-preferences.js'
import { isAssistantRequestInScope } from './_lib/assistant-scope.js'
import { parseWorkflowResult, workflowActionSchema } from './_lib/ai-workflow-result.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { assistantScopeRefusal } from '../shared/assistant-scope.js'

const projectType = z.enum(['movie', 'reel', 'drama'])
const draftSchema = z.object({
  originalPrompt: z.string().max(4000).default(''),
  projectType,
  genre: z.string().max(120).default(''),
  tone: z.string().max(300).default(''),
  selectedLogline: z.string().max(10000).default(''),
  selectedTitle: z.string().max(200).default(''),
  protagonist: z.string().max(1000).default(''),
  goal: z.string().max(1000).default(''),
  opposition: z.string().max(1000).default(''),
  stakes: z.string().max(1000).default(''),
  themes: z.array(z.string().max(200)).max(20).default([]),
  acts: z.array(z.object({
    id: z.string().max(100),
    title: z.string().max(120),
    scenes: z.array(z.object({
      id: z.string().max(100),
      title: z.string().max(200),
      goal: z.string().max(1000),
      action: z.string().max(10000),
      durationSeconds: z.number().int().min(1).max(86400).optional(),
    })).max(50),
  })).max(12).default([]),
})

const sceneInputSchema = z.object({
  title: z.string().max(200),
  goal: z.string().max(1000),
  action: z.string().max(10000),
})

const requestSchema = z.object({
  action: workflowActionSchema,
  draft: draftSchema,
  note: z.string().trim().max(2000).optional(),
  scene: sceneInputSchema.optional(),
}).superRefine((value, context) => {
  if (value.action === 'expand-scene' && !value.scene) {
    context.addIssue({ code: 'custom', path: ['scene'], message: 'A scene is required to expand it.' })
  }
})

function storyContext(draft: z.infer<typeof draftSchema>) {
  return [
    `Original request: ${draft.originalPrompt || '(none)'}`,
    `Format: ${draft.projectType}`,
    `Title: ${draft.selectedTitle || '(not selected)'}`,
    `Logline: ${draft.selectedLogline || '(not selected)'}`,
    `Genre: ${draft.genre || '(open)'}`,
    `Tone: ${draft.tone || '(open)'}`,
    `Protagonist: ${draft.protagonist || '(to develop)'}`,
    `Goal: ${draft.goal || '(to develop)'}`,
    `Opposition: ${draft.opposition || '(to develop)'}`,
    `Stakes: ${draft.stakes || '(to develop)'}`,
    `Themes: ${draft.themes.join(', ') || '(open)'}`,
    `Outline: ${JSON.stringify(draft.acts)}`,
  ].join('\n')
}

function taskPrompt(action: z.infer<typeof requestSchema>['action'], scene?: z.infer<typeof sceneInputSchema>) {
  const shapes: Record<typeof action, string> = {
    'next-steps': '{"action":"next-steps","steps":[{"label":"Suggest a title","prompt":"Suggest five titles for this story"},{"label":"Build an outline","prompt":"Create a three-act scene outline"}]}. Suggest 2-4 concise next-step choices for the current draft. Each step must have a short button label and a concrete prompt. Do not suggest project creation; that is handled by the app.',
    titles: '{"action":"titles","options":["title"]}. Return 5 distinct, memorable titles. Do not rename the premise.',
    foundation: '{"action":"foundation","protagonist":"","goal":"","opposition":"","stakes":"","themes":[""],"questions":[""]}. Propose a useful foundation and 3 questions for the writer to decide.',
    outline: '{"action":"outline","acts":[{"title":"","purpose":"","scenes":[{"title":"","goal":"","durationSeconds":720}]}]}. Suggest a complete basic act/beat structure with concise scene purposes. Follow any explicit requested scene count and total duration exactly; distribute the total seconds across the scenes. If the writer requests a specific number of scenes or runtime, that request overrides the usual act format.',
    'scene-options': '{"action":"scene-options","scenes":[{"title":"","goal":"","action":""}]}. Suggest 4-5 distinct, concrete scene options based on the next gap in the outline.',
    'expand-scene': `{"action":"expand-scene","title":"","screenplayAction":"","dialogue":[{"speaker":"","line":""}]}. Expand this selected scene in present-tense screenplay prose. Selected scene: ${JSON.stringify(scene)}`,
    'logline-variants': '{"action":"logline-variants","options":[""]}. Return 5 concise variants with a protagonist, active goal, opposition, and stakes.',
  }
  return shapes[action]
}

function outlineContract(note = '') {
  const count = /(\d+)\s*scenes?/i.exec(note)
  const minutes = /(\d+)\s*(?:minutes?|mins?)\b/i.exec(note)
  const hours = /(\d+)\s*(?:hours?|hrs?)\b/i.exec(note)
  if (!count && !minutes && !hours) return ''
  const parts = ['Mandatory output contract:']
  if (count) parts.push(`The flattened acts array must contain exactly ${Number(count[1])} scenes total.`)
  if (minutes || hours) {
    const seconds = minutes ? Number(minutes[1]) * 60 : Number(hours![1]) * 3600
    parts.push(`The sum of every durationSeconds value must be exactly ${seconds} seconds.`)
  }
  parts.push('Distribute scenes across acts, but do not omit or add scenes. Keep each act and scene concise enough to fit the response.')
  return parts.join(' ')
}

function outlineMatchesRequest(result: unknown, note = '') {
  if (typeof result !== 'object' || result === null || (result as { action?: string }).action !== 'outline') return true
  const requestedCount = /(\d+)\s*scenes?/i.exec(note)
  const minutes = /(\d+)\s*(?:minutes?|mins?)\b/i.exec(note)
  const hours = /(\d+)\s*(?:hours?|hrs?)\b/i.exec(note)
  const requestedSeconds = minutes ? Number(minutes[1]) * 60 : hours ? Number(hours[1]) * 3600 : undefined
  const scenes = (result as {
    acts: { scenes: { durationSeconds: number }[] }[]
  }).acts.flatMap((act) => act.scenes)
  return (!requestedCount || scenes.length === Number(requestedCount[1]))
    && (!requestedSeconds || scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) === requestedSeconds)
}

function applyRequestedDurations(result: unknown, note = '') {
  if (typeof result !== 'object' || result === null || (result as { action?: string }).action !== 'outline') return result
  const minutes = /(\d+)\s*(?:minutes?|mins?)\b/i.exec(note)
  const hours = /(\d+)\s*(?:hours?|hrs?)\b/i.exec(note)
  const requestedSeconds = minutes ? Number(minutes[1]) * 60 : hours ? Number(hours[1]) * 3600 : undefined
  if (!requestedSeconds) return result
  const outline = result as { acts: { scenes: { durationSeconds: number }[] }[]; action: string }
  const scenes = outline.acts.flatMap((act) => act.scenes)
  if (scenes.length === 0) return result
  const base = Math.floor(requestedSeconds / scenes.length)
  const remainder = requestedSeconds % scenes.length
  scenes.forEach((scene, index) => { scene.durationSeconds = base + (index < remainder ? 1 : 0) })
  return result
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])

  try {
    const input = requestSchema.parse(req.body)
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })
    if (input.note && !await isAssistantRequestInScope(configs, input.note, input.draft.selectedLogline
      ? [{ role: 'assistant', content: `Selected story logline: ${input.draft.selectedLogline}` }]
      : [])) {
      return res.status(422).json({ error: assistantScopeRefusal })
    }
    const preferences = await buildPreferenceContext(userId)
    const contract = input.action === 'outline' ? outlineContract(input.note) : ''
    const prompt = `${storyContext(input.draft)}${preferences}\n\nTask: ${taskPrompt(input.action, input.scene)}${input.note ? `\nWriter's direction: ${input.note}` : ''}${contract ? `\n${contract}` : ''}`
    const send = (corrective?: string) => chatCompletion(configs, {
      purpose: 'parse',
      temperature: input.action === 'foundation' || input.action === 'expand-scene' ? 0.65 : 0.35,
      maxTokens: input.action === 'expand-scene' ? 3000 : input.action === 'outline' ? 4000 : 2200,
      json: true,
      timeoutMs: 120000,
      messages: [
        {
          role: 'system',
          content: 'You are a screenwriting development assistant. Return one JSON object only, matching the exact shape requested. Preserve the writer’s selected facts and never expose reasoning.',
        },
        { role: 'user', content: prompt },
        ...(corrective ? [{ role: 'user', content: corrective }] : []),
      ],
    })
    let parsed: unknown
    let lastValidation = ''
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const content = await send(attempt
        ? `The previous answer did not match the schema or the writer's exact count/runtime. Return only this exact shape now: ${taskPrompt(input.action, input.scene)} ${contract}`
        : undefined)
      try {
        parsed = applyRequestedDurations(parseWorkflowResult(input.action, content), input.note)
      } catch (validationError) {
        lastValidation = validationError instanceof Error ? validationError.message : 'Unknown validation error'
        parsed = undefined
      }
      if (parsed !== undefined && outlineMatchesRequest(parsed, input.note)) return res.status(200).json(parsed)
    }
    {
      throw new AiError(
        lastValidation.includes('duration') || lastValidation.includes('scenes')
          ? 'The AI could not satisfy the requested scene count or runtime. Please try a simpler wording or a larger model.'
          : 'The AI returned a workflow result that could not be read. Please try again.',
        422,
      )
    }
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
