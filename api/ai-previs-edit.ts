import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { previsAiEditRequestSchema, previsAiShapeEditRequestSchema, previsSceneSchema } from '../shared/previs.js'
import { getOwnedScene, getOwnedScript } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { AiError, getAiConfigs, notConfiguredMessage } from './_lib/ai-config.js'
import { editPrevis } from './_lib/ai-previs-edit.js'
import { editPrevisShape } from './_lib/ai-previs-shape.js'
import { abortOnDisconnect, handleApiError, methodNotAllowed } from './_lib/http.js'

const requestSchema = z.object({
  scriptId: z.string().uuid(),
  sceneId: z.string().uuid(),
  episodeId: z.string().uuid().optional(),
  scene: previsSceneSchema,
  operation: z.union([previsAiEditRequestSchema, previsAiShapeEditRequestSchema]),
})

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const connection = abortOnDisconnect(req, res)
  try {
    const userId = await requireUserId(req, res)
    if (!userId) return
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const input = requestSchema.parse(req.body)
    const project = await getOwnedScript(userId, input.scriptId)
    if (!project) return res.status(404).json({ error: 'Project not found.' })
    if (!project.aiVideo) return res.status(403).json({ error: '3D previews are only available for AI Movie, AI Reel, and AI Drama projects.' })
    const owned = await getOwnedScene(userId, input.sceneId)
    if (!owned || owned.scriptId !== input.scriptId || owned.episodeId !== (input.episodeId ?? null) || input.scene.id !== input.sceneId) {
      return res.status(404).json({ error: 'Scene not found in this project or episode.' })
    }
    const configs = await getAiConfigs(userId)
    if (configs.length === 0) return res.status(503).json({ error: notConfiguredMessage })
    const result = input.operation.action === 'ai-shape-edit'
      ? await editPrevisShape(input.operation, configs, connection.signal)
      : await editPrevis(input.scene, input.operation, configs, connection.signal)
    return res.status(200).json(result)
  } catch (error) {
    if (connection.signal.aborted) return
    if (error instanceof AiError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  } finally {
    connection.dispose()
  }
}
