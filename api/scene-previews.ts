import { z } from 'zod'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { previsOperationSchema } from '../shared/previs.js'
import { getOwnedScene, getOwnedScript } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getPreviewStore, previewObjectPrefix, PreviewStorageError } from './_lib/previs-storage.js'

const scopeSchema = z.object({ scriptId: z.string().uuid(), sceneId: z.string().uuid(), episodeId: z.string().uuid().optional() })
const requestSchema = scopeSchema.extend({ operation: previsOperationSchema })

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, ['GET', 'POST'])
  try {
    const post = req.method === 'POST' ? requestSchema.parse(req.body) : null
    const input = post ?? scopeSchema.parse({
      scriptId: getStringParam(req, 'scriptId'), sceneId: getStringParam(req, 'sceneId'), episodeId: getStringParam(req, 'episodeId'),
    })
    const project = await getOwnedScript(userId, input.scriptId)
    if (!project) return res.status(404).json({ error: 'Project not found.' })
    if (!project.aiVideo) return res.status(403).json({ error: '3D previews are only available for AI Movie, AI Reel, and AI Drama projects.' })
    const scene = await getOwnedScene(userId, input.sceneId)
    if (!scene || scene.scriptId !== input.scriptId || scene.episodeId !== (input.episodeId ?? null)) {
      return res.status(404).json({ error: 'Scene not found in this project or episode.' })
    }
    res.setHeader('Cache-Control', 'private, no-store')
    const store = getPreviewStore()
    const prefix = previewObjectPrefix(userId, input.scriptId, input.sceneId, input.episodeId)
    if (post) return res.status(200).json(await store.operate(prefix, post.operation))
    const saved = await store.read(prefix)
    return saved ? res.status(200).json(saved) : res.status(404).json({ error: 'No saved 3D preview yet. Generate an AI draft, then save it to R2.' })
  } catch (error) {
    if (error instanceof PreviewStorageError) return res.status(error.status).json({ error: error.message })
    return handleApiError(error, res)
  }
}
