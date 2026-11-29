import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getOwnedAct, getOwnedScene } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { characters, sceneCharacters, sceneWardrobe, scripts } from './_lib/schema.js'
import { pruneSceneOutfits } from './_lib/outfits.js'
import { sceneCharactersSchema } from './_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const sceneId = getStringParam(req, 'sceneId')
  if (!sceneId) return res.status(400).json({ error: 'A scene ID is required.' })

  try {
    if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT'])
    const scene = await getOwnedScene(userId, sceneId)
    if (!scene) return res.status(404).json({ error: 'Scene not found.' })
    const act = await getOwnedAct(userId, scene.actId)
    if (!act) return res.status(404).json({ error: 'Act not found.' })
    const { characterIds } = sceneCharactersSchema.parse(req.body)
    const db = getDatabase()

    if (characterIds.length > 0) {
      const scope = act.episodeId
        ? or(isNull(characters.episodeId), eq(characters.episodeId, act.episodeId))
        : isNull(characters.episodeId)
      const visibleCharacters = await db.select({ id: characters.id }).from(characters)
        .where(and(
          eq(characters.scriptId, scene.scriptId),
          inArray(characters.id, characterIds),
          scope,
        ))
      if (visibleCharacters.length !== characterIds.length) {
        return res.status(400).json({ error: 'One or more characters are not available in this storyboard.' })
      }
    }

    await db.transaction(async (tx) => {
      const previous = await tx.select({ characterId: sceneCharacters.characterId }).from(sceneCharacters)
        .where(eq(sceneCharacters.sceneId, sceneId))
      const removedIds = previous.map((row) => row.characterId).filter((id) => !characterIds.includes(id))
      await tx.delete(sceneCharacters).where(eq(sceneCharacters.sceneId, sceneId))
      if (characterIds.length > 0) {
        await tx.insert(sceneCharacters).values(characterIds.map((characterId) => ({
          sceneId,
          characterId,
        })))
      }
      if (removedIds.length > 0) {
        await tx.delete(sceneWardrobe)
          .where(and(eq(sceneWardrobe.sceneId, sceneId), inArray(sceneWardrobe.characterId, removedIds)))
        await pruneSceneOutfits(tx, sceneId)
      }
      await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, scene.scriptId))
    })
    return res.status(200).json({ sceneId, characterIds })
  } catch (error) {
    return handleApiError(error, res)
  }
}
