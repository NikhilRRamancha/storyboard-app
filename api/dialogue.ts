import { asc, eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedScene } from './_lib/access.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { dialogueCues, scripts } from './_lib/schema.js'
import { dialogueCuesSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const sceneId = getStringParam(req, 'sceneId')
  if (!sceneId) return res.status(400).json({ error: 'A scene ID is required.' })

  try {
    const ownedScene = await getOwnedScene(userId, sceneId)
    if (!ownedScene) return res.status(404).json({ error: 'Scene not found.' })
    const db = getDatabase()

    if (req.method === 'GET') {
      const cues = await db.select().from(dialogueCues)
        .where(eq(dialogueCues.sceneId, sceneId))
        .orderBy(asc(dialogueCues.seconds), asc(dialogueCues.position))
      return res.status(200).json(cues)
    }

    if (req.method === 'PUT') {
      const cues = dialogueCuesSchema.parse(req.body)
      const saved = await db.transaction(async (tx) => {
        await tx.delete(dialogueCues).where(eq(dialogueCues.sceneId, sceneId))
        if (cues.length === 0) return []
        return tx.insert(dialogueCues).values(cues.map((cue) => ({
          sceneId,
          ...cue,
          delivery: cue.delivery ?? '',
        }))).returning()
      })
      await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, ownedScene.scriptId))
      return res.status(200).json(saved)
    }

    return methodNotAllowed(res, ['GET', 'PUT'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
