import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { AiError, chatCompletion, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'

const requestSchema = z.object({
  logline: z.string().trim().min(1).max(10000),
  projectType: z.enum(['movie', 'reel', 'drama']),
})

const planSchema = z.object({
  acts: z.array(z.object({
    title: z.string().trim().min(1).max(120),
    scenes: z.array(z.object({
      title: z.string().trim().min(1).max(200),
      action: z.string().trim().min(1).max(10000),
    })).min(1).max(3),
  })).min(1).max(4),
})

function extractJson(content: string) {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.')
  return JSON.parse(content.slice(start, end + 1)) as unknown
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])

  try {
    const { logline, projectType } = requestSchema.parse(req.body)
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })

    const actCount = projectType === 'reel' ? 1 : 3
    const content = await chatCompletion(configs, {
      purpose: 'parse',
      temperature: 0.6,
      maxTokens: 2400,
      json: true,
      timeoutMs: 120000,
      messages: [
        {
          role: 'system',
          content: `Create a basic screenplay starter plan as one JSON object only. Use exactly:
{"acts":[{"title":string,"scenes":[{"title":string,"action":string}]}]}
Create exactly ${actCount} act${actCount === 1 ? '' : 's'} for a ${projectType}. Give each act 1-2 scenes. The first scene must be a concrete opening that immediately establishes the protagonist, conflict, or world. Later scenes should advance the premise without writing a full script. Use concise present-tense screenplay action and do not invent dialogue. Do not include markdown, commentary, reasoning, or extra keys.`,
        },
        { role: 'user', content: `Logline: ${logline}` },
      ],
    })

    let plan: z.infer<typeof planSchema>
    try {
      plan = planSchema.parse(extractJson(content))
    } catch {
      throw new AiError('The AI could not create a usable starter plan. Try again or choose a different model.', 422)
    }
    return res.status(200).json(plan)
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
