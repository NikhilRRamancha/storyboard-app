import { eq } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../_lib/auth.js'
import { getOwnedCharacter } from '../_lib/access.js'
import { toCharacterRecord } from '../_lib/character-storage.js'
import { getDatabase } from '../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../_lib/http.js'
import { characters, scripts } from '../_lib/schema.js'
import { updateCharacterCategorySchema } from '../_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const characterId = getStringParam(req, 'characterId')
  if (!characterId) return res.status(400).json({ error: 'A character ID is required.' })

  try {
    const character = await getOwnedCharacter(userId, characterId)
    if (!character) return res.status(404).json({ error: 'Character not found.' })
    if (req.method !== 'PATCH') return methodNotAllowed(res, ['PATCH'])

    const input = updateCharacterCategorySchema.parse(req.body)
    const db = getDatabase()
    const [updated] = await db.update(characters)
      .set({ category: input.category, updatedAt: new Date() })
      .where(eq(characters.id, characterId))
      .returning()
    await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, character.scriptId))
    return res.status(200).json(await toCharacterRecord(updated))
  } catch (error) {
    return handleApiError(error, res)
  }
}
