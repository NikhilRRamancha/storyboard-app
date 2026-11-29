import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getOwnedScene } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { sceneElements, scripts } from './_lib/schema.js'
import { sceneElementsSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const sceneId = getStringParam(req, 'sceneId')
  if (!sceneId) return res.status(400).json({ error: 'A scene ID is required.' })

  try {
    if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT'])
    const scene = await getOwnedScene(userId, sceneId)
    if (!scene) return res.status(404).json({ error: 'Scene not found.' })
    const elements = sceneElementsSchema.parse(req.body)
    const db = getDatabase()

    const saved = await db.transaction(async (tx) => {
      await tx.delete(sceneElements).where(eq(sceneElements.sceneId, sceneId))
      const rows = elements.length === 0 ? [] : await tx.insert(sceneElements)
        .values(elements.map((element, position) => ({ sceneId, position, type: element.type, text: element.text })))
        .returning()
      await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, scene.scriptId))
      return rows
    })
    return res.status(200).json(saved.map((row) => ({ id: row.id, type: row.type, text: row.text })))
  } catch (error) {
    return handleApiError(error, res)
  }
}
