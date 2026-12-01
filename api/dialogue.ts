import { and, asc, eq, inArray } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireUserId } from './_lib/auth.js'
import { getOwnedScene } from './_lib/access.js'
import { toDialogueRecord } from './_lib/character-storage.js'
import { getDatabase } from './_lib/db.js'
import { getStringParam, handleApiError, methodNotAllowed } from './_lib/http.js'
import { characters, dialogueCues, sceneCharacters, scripts } from './_lib/schema.js'
import { dialogueCuesSchema } from './_lib/validation.js'
import { dialogueCharacterIds } from '../shared/dialogue-characters.js'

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
        .orderBy(asc(dialogueCues.position))
      return res.status(200).json(await Promise.all(cues.map(toDialogueRecord)))
    }

    if (req.method === 'PUT') {
      const cues = dialogueCuesSchema.parse(req.body)
      const characterIds = [...new Set(cues.flatMap((cue) => cue.characterId ? [cue.characterId] : []))]
      if (characterIds.length > 0) {
        const selectedCharacters = await db.select({
          id: characters.id,
          episodeId: characters.episodeId,
        }).from(characters)
          .where(and(eq(characters.scriptId, ownedScene.scriptId), inArray(characters.id, characterIds)))
        const validCharacterIds = new Set(selectedCharacters
          .filter((character) => !character.episodeId || character.episodeId === ownedScene.episodeId)
          .map((character) => character.id))
        if (validCharacterIds.size !== characterIds.length) {
          return res.status(400).json({ error: 'Select characters from this project or episode.' })
        }
      }

      const cueIds = cues.flatMap((cue) => cue.id ? [cue.id] : [])
      if (cueIds.length > 0) {
        const cuesWithMatchingIds = await db.select({
          id: dialogueCues.id,
          sceneId: dialogueCues.sceneId,
        }).from(dialogueCues).where(inArray(dialogueCues.id, cueIds))
        if (cuesWithMatchingIds.some((cue) => cue.sceneId !== sceneId)) {
          return res.status(400).json({ error: 'Dialogue cues must belong to this scene.' })
        }
      }

      const saved = await db.transaction(async (tx) => {
        const previousCues = await tx.select({
          id: dialogueCues.id,
          audioKey: dialogueCues.audioKey,
          characterId: dialogueCues.characterId,
        }).from(dialogueCues).where(eq(dialogueCues.sceneId, sceneId))
        const audioKeys = new Map(previousCues.map((cue) => [cue.id, cue.audioKey]))
        await tx.delete(dialogueCues).where(eq(dialogueCues.sceneId, sceneId))
        const sceneCharacterIds = dialogueCharacterIds([], cues, previousCues)
        if (sceneCharacterIds.length > 0) {
          await tx.insert(sceneCharacters).values(sceneCharacterIds.map((characterId) => ({ sceneId, characterId })))
            .onConflictDoNothing()
        }
        if (cues.length === 0) return []
        return tx.insert(dialogueCues).values(cues.map((cue, position) => ({
          ...(cue.id ? { id: cue.id } : {}),
          sceneId,
          characterId: cue.characterId ?? null,
          position,
          timecode: cue.timecode,
          seconds: cue.seconds,
          speaker: cue.speaker,
          line: cue.line,
          delivery: cue.delivery ?? '',
          extension: cue.extension ?? '',
          overlapGroupId: cue.overlapGroupId ?? null,
          overlapStart: cue.overlapStart ?? null,
          audioKey: cue.id ? audioKeys.get(cue.id) ?? '' : '',
        }))).returning()
      })
      await db.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, ownedScene.scriptId))
      return res.status(200).json(await Promise.all(saved.map(toDialogueRecord)))
    }

    return methodNotAllowed(res, ['GET', 'PUT'])
  } catch (error) {
    return handleApiError(error, res)
  }
}
