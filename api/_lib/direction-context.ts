import { createHash } from 'node:crypto'
import { and, asc, eq, isNull, or } from 'drizzle-orm'
import { previsSceneSchema } from '../../shared/previs.js'
import { directionSourceEntries } from '../../shared/scene-direction.js'
import { AiError } from './ai-config.js'
import { getDatabase } from './db.js'
import { acts, characters, dialogueCues, sceneActions, sceneCharacters, sceneElements, scenes, scripts } from './schema.js'

type Reader = Pick<ReturnType<typeof getDatabase>, 'select'>

export async function loadDirectionContext(scriptId: string, sceneId: string, episodeId?: string, db: Reader = getDatabase()) {
  const [project] = await db.select().from(scripts).where(eq(scripts.id, scriptId)).limit(1)
  const [selected] = await db.select({ scene: scenes, episodeId: acts.episodeId })
    .from(scenes).innerJoin(acts, eq(scenes.actId, acts.id))
    .where(and(eq(scenes.id, sceneId), eq(acts.scriptId, scriptId))).limit(1)
  if (!project?.aiVideo) throw new AiError('Direct scene is available only in AI Movie, AI Reel and AI Drama projects.', 403)
  if (!selected || selected.episodeId !== (episodeId ?? null)) throw new AiError('Scene not found in this project or episode.', 404)
  const scene = selected.scene
  const [cues, actions, elements, castLinks, projectCharacters, neighbors] = await Promise.all([
    db.select().from(dialogueCues).where(eq(dialogueCues.sceneId, sceneId)).orderBy(asc(dialogueCues.position)),
    db.select().from(sceneActions).where(eq(sceneActions.sceneId, sceneId)).orderBy(asc(sceneActions.position)),
    db.select().from(sceneElements).where(eq(sceneElements.sceneId, sceneId)).orderBy(asc(sceneElements.position)),
    db.select().from(sceneCharacters).where(eq(sceneCharacters.sceneId, sceneId)),
    db.select().from(characters).where(and(eq(characters.scriptId, scriptId), episodeId
      ? or(isNull(characters.episodeId), eq(characters.episodeId, episodeId))
      : isNull(characters.episodeId))).orderBy(asc(characters.position)),
    db.select({ id: scenes.id, title: scenes.title, action: scenes.action, location: scenes.location })
      .from(scenes).where(eq(scenes.actId, scene.actId)).orderBy(asc(scenes.position)),
  ])
  const matchesCue = (character: typeof projectCharacters[number], cue: typeof cues[number]) => cue.characterId
    ? cue.characterId === character.id
    : [character.name, ...character.aliases].some((name) => name.trim().toLowerCase() === cue.speaker.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase())
  const cast = projectCharacters.filter((character) => castLinks.some((link) => link.characterId === character.id)
    || cues.some((cue) => matchesCue(character, cue)))
  const focalLength = Number(project.lens.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1] ?? 35)
  const ratio = project.pictureFormat.match(/\((\d+(?:\.\d+)?):(\d+(?:\.\d+)?)\)/)
  const duration = Math.max(1, Math.min(7200, scene.durationSeconds || 240))
  const totalWeight = cues.reduce((total, cue) => total + cue.line.length + 20, 0)
  const hasTiming = cues.some((cue) => cue.seconds > scene.startSeconds)
  let weight = 0
  const source = previsSceneSchema.parse({
    ...scene, duration, cameraLabel: scene.camera || project.camera, lensLabel: project.lens,
    focalLength, aspect: ratio ? Number(ratio[1]) / Number(ratio[2]) : 16 / 9,
    cast: cast.map((character) => ({
      id: character.id, name: character.name, description: character.description,
      appearance: [character.gender, character.age, character.height, character.build, character.mannerisms].filter(Boolean).join(', '),
    })),
    dialogue: cues.map((cue) => {
      const matches = cast.filter((character) => matchesCue(character, cue))
      if (matches.length !== 1) throw new AiError(`Link dialogue for "${cue.speaker}" to one character before directing this scene.`, 422)
      const time = hasTiming ? Math.max(0, Math.min(duration, cue.seconds - scene.startSeconds)) : duration * weight / totalWeight
      weight += cue.line.length + 20
      return { ...cue, time, characterId: matches[0].id }
    }),
    actions, elements,
  })
  const index = neighbors.findIndex((neighbor) => neighbor.id === sceneId)
  const surrounding = neighbors.slice(Math.max(0, index - 1), index + 2).filter((neighbor) => neighbor.id !== sceneId)
    .map((neighbor) => ({ ...neighbor, action: neighbor.action.slice(0, 4000) }))
  const fingerprint = createHash('sha256').update(JSON.stringify({ source, surrounding })).digest('hex')
  const sourceIds = directionSourceEntries(source)
  if (!sourceIds.length) throw new AiError('Add scene action or dialogue before directing this scene.', 422)
  return { source, surrounding, fingerprint, sourceIds }
}
