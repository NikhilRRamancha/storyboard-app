import { and, eq, inArray } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { getWardrobeScene } from './_lib/production-access.js'
import { characters, sceneWardrobe, scripts, wardrobeItems } from './_lib/schema.js'
import { pruneSceneOutfits } from './_lib/outfits.js'
import { sceneWardrobeSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const sceneId = getStringParam(req, 'sceneId')
  const characterId = getStringParam(req, 'characterId')
  if (!sceneId || !characterId) return res.status(400).json({ error: 'A scene ID and character ID are required.' })

  try {
    if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT'])
    const scene = await getWardrobeScene(userId, sceneId)
    if (!scene) return res.status(404).json({ error: 'Scene not found.' })
    const { wardrobeIds } = sceneWardrobeSchema.parse(req.body)
    const db = getDatabase()

    const [character] = await db.select({ id: characters.id }).from(characters)
      .where(and(eq(characters.id, characterId), eq(characters.scriptId, scene.scriptId)))
      .limit(1)
    if (!character) return res.status(400).json({ error: 'Character is not available in this storyboard.' })

    if (wardrobeIds.length > 0) {
      const items = await db.select({ id: wardrobeItems.id }).from(wardrobeItems)
        .where(and(eq(wardrobeItems.scriptId, scene.scriptId), inArray(wardrobeItems.id, wardrobeIds)))
      if (items.length !== wardrobeIds.length) {
        return res.status(400).json({ error: 'One or more wardrobe items are not available in this project.' })
      }
    }

    await db.transaction(async (tx) => {
      await tx.delete(sceneWardrobe)
        .where(and(eq(sceneWardrobe.sceneId, sceneId), eq(sceneWardrobe.characterId, characterId)))
      if (wardrobeIds.length > 0) {
        await tx.insert(sceneWardrobe).values(wardrobeIds.map((wardrobeId) => ({ sceneId, characterId, wardrobeId })))
      }
      await pruneSceneOutfits(tx, sceneId)
      await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, scene.scriptId))
    })
    return res.status(200).json({ sceneId, characterId, wardrobeIds })
  } catch (error) {
    return handleApiError(error, res)
  }
}
