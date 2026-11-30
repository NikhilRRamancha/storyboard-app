import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'
import type { z } from 'zod'
import { getDatabase } from './db.js'
import { acts, characters, dialogueCues, sceneActions, sceneCharacters, sceneElements, scenes, scripts } from './schema.js'
import { resolveSceneCast } from './script-import-cast.js'
import { scriptImportSchema } from './validation.js'

const defaultSceneSeconds = 120
const cueSpacingSeconds = 8

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

type Transaction = Parameters<Parameters<ReturnType<typeof getDatabase>['transaction']>[0]>[0]
type ImportScenes = z.infer<typeof scriptImportSchema>['scenes']

export async function insertImportedScenes(tx: Transaction, scriptId: string, episodeId: string | null, importedScenes: ImportScenes) {
  const actScope = episodeId
    ? and(eq(acts.scriptId, scriptId), eq(acts.episodeId, episodeId))
    : eq(acts.scriptId, scriptId)
  const [{ actPosition }] = await tx.select({ actPosition: sql<number>`coalesce(max(${acts.position}), -1) + 1` })
    .from(acts).where(actScope)
  const [act] = await tx.insert(acts)
    .values({ scriptId, episodeId, title: `Act ${actPosition + 1}`, position: actPosition })
    .returning()
  const [{ startSeconds }] = await tx.select({
    startSeconds: sql<number>`coalesce(max(${scenes.startSeconds} + ${scenes.durationSeconds}), 0)`,
  }).from(scenes).innerJoin(acts, eq(scenes.actId, acts.id)).where(actScope)

  const visible = await tx.select().from(characters)
    .where(and(
      eq(characters.scriptId, scriptId),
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
      scriptId,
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
  for (const [position, scene] of importedScenes.entries()) {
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

    const { cueCharacterIds, characterIds } = await resolveSceneCast(scene, resolveCharacter)
    const cueRows = []
    for (const [index, cue] of scene.cues.entries()) {
      const offset = Math.min(index * cueSpacingSeconds, defaultSceneSeconds - 1)
      cueRows.push({
        sceneId: created.id,
        characterId: cueCharacterIds[index],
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
    if (characterIds.length > 0) {
      await tx.insert(sceneCharacters).values(characterIds.map((characterId) => ({ sceneId: created.id, characterId })))
    }
    cursor += defaultSceneSeconds
  }
  await tx.update(scripts).set({ updatedAt: new Date() }).where(eq(scripts.id, scriptId))
}
