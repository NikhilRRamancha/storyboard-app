import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from '../_lib/auth.js'
import { getOwnedCharacter, getOwnedEpisode, getOwnedScript } from '../_lib/access.js'
import { toCharacterRecord } from '../_lib/character-storage.js'
import { getDatabase } from '../_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from '../_lib/http.js'
import { acts, characters, dialogueCues, sceneCharacters, scenes, scripts } from '../_lib/schema.js'
import { updateCharacterSchema } from '../_lib/validation.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return
  const characterId = getStringParam(req, 'characterId')
  if (!characterId) return res.status(400).json({ error: 'A character ID is required.' })

  try {
    const character = await getOwnedCharacter(userId, characterId)
    if (!character) return res.status(404).json({ error: 'Character not found.' })
    const db = getDatabase()
    if (req.method === 'DELETE') {
      const cues = await db.select({
        id: dialogueCues.id,
        characterId: dialogueCues.characterId,
        speaker: dialogueCues.speaker,
      }).from(dialogueCues)
        .innerJoin(scenes, eq(dialogueCues.sceneId, scenes.id))
        .innerJoin(acts, eq(scenes.actId, acts.id))
        .where(eq(acts.scriptId, character.scriptId))
      const normalize = (value: string) => value.replace(/\(.*?\)/g, '').trim().toLowerCase()
      const names = new Set([character.name, ...(character.aliases ?? [])].map(normalize))
      const cueIds = cues
        .filter((cue) => cue.characterId === characterId || (!cue.characterId && names.has(normalize(cue.speaker))))
        .map((cue) => cue.id)
      if (cueIds.length > 0) await db.delete(dialogueCues).where(inArray(dialogueCues.id, cueIds))
      await db.delete(characters).where(eq(characters.id, characterId))
      await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, character.scriptId))
      return res.status(204).end()
    }
    if (req.method !== 'PATCH') return methodNotAllowed(res, ['PATCH', 'DELETE'])

    const input = updateCharacterSchema.parse(req.body)
    let nextEpisodeId = character.episodeId
    let nextPosition = character.position

    if (input.episodeId !== undefined && input.episodeId !== character.episodeId) {
      const script = await getOwnedScript(userId, character.scriptId)
      if (!script || script.projectType !== 'drama') {
        return res.status(400).json({ error: 'Only drama characters can be linked to an episode.' })
      }
      if (input.episodeId !== null) {
        const episode = await getOwnedEpisode(userId, input.episodeId)
        if (!episode || episode.scriptId !== character.scriptId) {
          return res.status(400).json({ error: 'Episode characters must belong to an episode in this drama.' })
        }

        const otherEpisodeScope = or(isNull(acts.episodeId), ne(acts.episodeId, input.episodeId))
        const [usedInScene] = await db.select({ sceneId: sceneCharacters.sceneId })
          .from(sceneCharacters)
          .innerJoin(scenes, eq(sceneCharacters.sceneId, scenes.id))
          .innerJoin(acts, eq(scenes.actId, acts.id))
          .where(and(eq(sceneCharacters.characterId, characterId), otherEpisodeScope))
          .limit(1)
        const [usedInDialogue] = await db.select({ cueId: dialogueCues.id })
          .from(dialogueCues)
          .innerJoin(scenes, eq(dialogueCues.sceneId, scenes.id))
          .innerJoin(acts, eq(scenes.actId, acts.id))
          .where(and(eq(dialogueCues.characterId, characterId), otherEpisodeScope))
          .limit(1)
        if (usedInScene || usedInDialogue) {
          return res.status(400).json({
            error: 'Remove this character from scenes and dialogue in other episodes before linking them to this episode.',
          })
        }
      }

      nextEpisodeId = input.episodeId
      const targetScope = nextEpisodeId
        ? eq(characters.episodeId, nextEpisodeId)
        : isNull(characters.episodeId)
      const [{ position }] = await db.select({
        position: sql<number>`coalesce(max(${characters.position}), -1) + 1`,
      }).from(characters)
        .where(and(eq(characters.scriptId, character.scriptId), targetScope))
      nextPosition = position
    }

    const [updated] = await db.update(characters)
      .set({
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.episodeId !== undefined ? { episodeId: nextEpisodeId, position: nextPosition } : {}),
        updatedAt: new Date(),
      })
      .where(eq(characters.id, characterId))
      .returning()
    await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, character.scriptId))
    return res.status(200).json(await toCharacterRecord(updated))
  } catch (error) {
    return handleApiError(error, res)
  }
}
