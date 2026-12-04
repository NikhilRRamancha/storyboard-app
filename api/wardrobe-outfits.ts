import { and, eq, inArray } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getProjectAccess, getWardrobeScene } from './_lib/production-access.js'
import { acts, scenes, scripts, wardrobeItems, wardrobeOutfitItems, wardrobeOutfits } from './_lib/schema.js'
import { createOutfitSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    const db = getDatabase()

    if (req.method === 'POST') {
      const input = createOutfitSchema.parse(req.body)
      const scene = await getWardrobeScene(userId, input.sceneId)
      if (!scene) return res.status(404).json({ error: 'Scene not found.' })
      const items = await db.select({ id: wardrobeItems.id }).from(wardrobeItems)
        .where(and(eq(wardrobeItems.scriptId, scene.scriptId), inArray(wardrobeItems.id, input.wardrobeIds)))
      if (items.length !== input.wardrobeIds.length) {
        return res.status(400).json({ error: 'One or more wardrobe items are not available in this project.' })
      }
      const outfit = await db.transaction(async (tx) => {
        const [created] = await tx.insert(wardrobeOutfits)
          .values({ sceneId: input.sceneId, name: input.name })
          .returning()
        await tx.insert(wardrobeOutfitItems)
          .values(input.wardrobeIds.map((wardrobeId) => ({ outfitId: created.id, wardrobeId })))
        await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, scene.scriptId))
        return created
      })
      return res.status(201).json({
        id: outfit.id,
        sceneId: outfit.sceneId,
        name: outfit.name,
        wardrobeIds: input.wardrobeIds,
      })
    }

    if (req.method === 'DELETE') {
      const id = getStringParam(req, 'id')
      if (!id) return res.status(400).json({ error: 'An outfit ID is required.' })
      const [outfit] = await db.select({ id: wardrobeOutfits.id, scriptId: acts.scriptId }).from(wardrobeOutfits)
        .innerJoin(scenes, eq(wardrobeOutfits.sceneId, scenes.id))
        .innerJoin(acts, eq(scenes.actId, acts.id))
        .where(eq(wardrobeOutfits.id, id))
        .limit(1)
      if (!outfit || !(await getProjectAccess(userId, outfit.scriptId))?.permissions.editWardrobe) {
        return res.status(404).json({ error: 'Outfit not found.' })
      }
      await db.delete(wardrobeOutfits).where(eq(wardrobeOutfits.id, id))
      return res.status(204).end()
    }

    return methodNotAllowed(res, ['POST', 'DELETE'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
