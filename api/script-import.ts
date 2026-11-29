import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getFullScript, getOwnedEpisode, getOwnedScript } from './_lib/access.js'
import { requireUserId } from './_lib/auth.js'
import { getDatabase } from './_lib/db.js'
import { handleApiError, methodNotAllowed } from './_lib/http.js'
import { acts, characters, dialogueCues, sceneActions, sceneCharacters, sceneElements, scenes, scripts } from './_lib/schema.js'
import { scriptImportSchema } from './_lib/validation.js'

const defaultSceneSeconds = 120
const cueSpacingSeconds = 8

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUserId(req, res)
  if (!userId) return

  try {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
    const input = scriptImportSchema.parse(req.body)
    const script = await getOwnedScript(userId, input.scriptId)
    if (!script) return res.status(404).json({ error: 'Script not found.' })

    let episodeId: string | null = null
    if (script.projectType === 'drama') {
      if (!input.episodeId) return res.status(400).json({ error: 'An episode ID is required for drama imports.' })
      const episode = await getOwnedEpisode(userId, input.episodeId)
      if (!episode || episode.scriptId !== script.id) return res.status(404).json({ error: 'Episode not found.' })
      episodeId = episode.id
    } else if (input.episodeId) {
      return res.status(400).json({ error: 'Episodes can only be used with drama projects.' })
    }

    const db = getDatabase()
    await db.transaction(async (tx) => {
      const actScope = episodeId
        ? and(eq(acts.scriptId, script.id), eq(acts.episodeId, episodeId))
        : eq(acts.scriptId, script.id)
      const [{ actPosition }] = await tx.select({ actPosition: sql<number>`coalesce(max(${acts.position}), -1) + 1` })
        .from(acts).where(actScope)
      const [act] = await tx.insert(acts)
        .values({ scriptId: script.id, episodeId, title: `Act ${actPosition + 1}`, position: actPosition })
        .returning()
      const [{ startSeconds }] = await tx.select({
        startSeconds: sql<number>`coalesce(max(${scenes.startSeconds} + ${scenes.durationSeconds}), 0)`,
      }).from(scenes).innerJoin(acts, eq(scenes.actId, acts.id)).where(actScope)

      const visible = await tx.select().from(characters)
        .where(and(
          eq(characters.scriptId, script.id),
          episodeId ? or(isNull(characters.episodeId), eq(characters.episodeId, episodeId)) : isNull(characters.episodeId),
        ))
        .orderBy(asc(characters.position))
      const byName = new Map<string, string>()
      for (const character of visible) {
        for (const name of [character.name, ...character.aliases]) byName.set(name.toLocaleLowerCase(), character.id)
      }
      let nextCharacterPosition = Math.max(-1, ...visible.map((character) => character.position)) + 1

      const resolveCharacter = async (name: string) => {
        const key = name.toLocaleLowerCase()
        const existing = byName.get(key)
        if (existing) return existing
        const [created] = await tx.insert(characters).values({
          scriptId: script.id,
          episodeId,
          position: nextCharacterPosition,
          name,
          category: 'supporting',
        }).returning()
        nextCharacterPosition += 1
        byName.set(key, created.id)
        return created.id
      }

      let cursor = startSeconds
      for (const [position, scene] of input.scenes.entries()) {
        const [created] = await tx.insert(scenes).values({
          actId: act.id,
          position,
          startSeconds: cursor,
          durationSeconds: defaultSceneSeconds,
          title: scene.title,
          location: scene.location,
          action: scene.action,
          sceneNumber: scene.sceneNumber,
          emotion: scene.emotion ?? '',
          shot: scene.shot ?? '',
          props: scene.props ?? [],
          setting: scene.setting,
          timeOfDay: scene.timeOfDay,
          transitionIn: scene.transitionIn,
          transitionOut: scene.transitionOut,
        }).returning()

        if (scene.elements.length > 0) {
          await tx.insert(sceneElements).values(scene.elements.map((element, index) => ({
            sceneId: created.id, position: index, type: element.type, text: element.text,
          })))
        }

        const linked = new Set<string>()
        const cueRows = []
        for (const [index, cue] of scene.cues.entries()) {
          const characterId = await resolveCharacter(cue.speaker)
          linked.add(characterId)
          const offset = Math.min(index * cueSpacingSeconds, defaultSceneSeconds - 1)
          cueRows.push({
            sceneId: created.id,
            characterId,
            position: index,
            timecode: formatTime(offset),
            seconds: cursor + offset,
            speaker: cue.speaker,
            line: cue.line,
            delivery: cue.delivery,
            extension: cue.extension,
          })
        }
        if (cueRows.length > 0) {
          const insertedCues = await tx.insert(dialogueCues).values(cueRows).returning({ id: dialogueCues.id, position: dialogueCues.position })
          const cueIdAt = new Map(insertedCues.map((cue) => [cue.position, cue.id]))
          const noteRows = scene.notes
            .filter((note) => cueIdAt.has(note.afterCue))
            .map((note, noteIndex) => ({ sceneId: created.id, position: noteIndex, afterCueId: cueIdAt.get(note.afterCue) ?? null, text: note.text }))
          if (noteRows.length > 0) await tx.insert(sceneActions).values(noteRows)
        }
        if (linked.size > 0) {
          await tx.insert(sceneCharacters).values([...linked].map((characterId) => ({ sceneId: created.id, characterId })))
        }
        cursor += defaultSceneSeconds
      }
      await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, script.id))
    })

    return res.status(201).json(await getFullScript(userId, script.id, episodeId ?? undefined))
  } catch (error) {
    return handleApiError(error, res)
  }
}
