import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../_lib/auth.js'
import { getOwnedScene, getOwnedScript } from '../_lib/access.js'
import { getDatabase } from '../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../_lib/http.js'
import { scenes, scripts } from '../_lib/schema.js'
import { updateSceneSchema } from '../_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const sceneId = getStringParam(req, 'sceneId')
  if (!sceneId) return res.status(400).json({ error: 'A scene ID is required.' })

  try {
    const ownedScene = await getOwnedScene(userId, sceneId)
    if (!ownedScene) return res.status(404).json({ error: 'Scene not found.' })
    const db = getDatabase()

    if (req.method === 'PATCH') {
      const input = updateSceneSchema.parse(req.body)
      if (input.visualBlueprint) {
        const script = await getOwnedScript(userId, ownedScene.scriptId)
        if (!script?.aiVideo) return res.status(400).json({ error: 'Visual blueprints are available only for AI video projects.' })
      }
      const [updated] = await db.update(scenes)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(scenes.id, sceneId))
        .returning()
      await db.update(scripts)
        .set({ updatedAt: new Date() })
        .where(eq(scripts.id, ownedScene.scriptId))
      return res.status(200).json(updated)
    }

    if (req.method === 'DELETE') {
      await db.delete(scenes).where(eq(scenes.id, sceneId))
      await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, ownedScene.scriptId))
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['PATCH', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
