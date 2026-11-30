import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { assistantScreenDetails, assistantScreens } from '../shared/assistant-context.js'
import { requireUserId } from './_lib/auth.js'
import { AiError, chatCompletion, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { parseWorkflowResult } from './_lib/ai-workflow-result.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'

const requestSchema = z.object({
  screen: z.enum(assistantScreens),
  message: z.string().trim().min(1).max(4000),
  answer: z.string().trim().min(1).max(16000),
})

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])

  try {
    const input = requestSchema.parse(req.body)
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })
    const shape = '{"action":"next-steps","steps":[{"label":"Short button label","prompt":"A specific follow-up question"}]}'
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const content = await chatCompletion(configs, {
        purpose: 'chat',
        temperature: 0.5,
        maxTokens: 700,
        json: true,
        timeoutMs: 55000,
        messages: [
          { role: 'system', content: `Suggest 2-4 distinct, concrete follow-up questions based on the writer's question and the assistant's answer. Make them relevant to the current screen and do not invent facts. Return only JSON in this shape: ${shape}` },
          { role: 'user', content: `Screen: ${assistantScreenDetails[input.screen].instruction}\n\nWriter's question:\n${input.message}\n\nAssistant's answer:\n${input.answer}` },
          ...(attempt ? [{ role: 'user', content: `Return only valid JSON with 2-4 steps, matching this shape: ${shape}` }] : []),
        ],
      })
      try {
        const result = parseWorkflowResult('next-steps', content)
        if (result.action === 'next-steps') return res.status(200).json(result)
      } catch (error) {
        if (!(error instanceof z.ZodError) && !(error instanceof SyntaxError) && !(error instanceof Error && error.message === 'The model did not return JSON.')) throw error
      }
    }
    throw new AiError('The AI could not generate readable follow-up suggestions. Please try again.', 422)
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
