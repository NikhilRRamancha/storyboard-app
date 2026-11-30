import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { AiError, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { parseChunk } from './_lib/ai-script-parse.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { splitScreenplayScenes } from '../shared/screenplay-split.js'

const maxScenes = 60
const requestSchema = z.object({ text: z.string().min(1).max(400000) })

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })
    const { text: source } = requestSchema.parse(req.body)
    const chunks = splitScreenplayScenes(source)
    if (chunks.length === 0) return res.status(422).json({ error: 'No scene headings (INT./EXT.) were found.' })
    if (chunks.length > maxScenes) return res.status(422).json({ error: `AI parsing supports up to ${maxScenes} scenes at a time.` })

    const scenes = []
    for (const chunk of chunks) {
      const scene = await parseChunk(chunk, configs)
      if (scene.title) scenes.push(scene)
    }
    return res.status(200).json({ scenes })
  } catch (error) {
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
